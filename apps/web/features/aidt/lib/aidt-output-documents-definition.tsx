import { defaultAidtSheetTemplate } from "@repo/contracts/aidt-sheet-templates";
import { parseTemplateText } from "@repo/fabric-markdown/templates";
import { readStoredAidtPersonaCanvas } from "@repo/contracts/aidt-persona-canvas";
import { readAidtGuideMaterials } from "@repo/contracts/aidt-workshop/guide";
import { AidtResearchMaterialPreview } from "../components/aidt-research-material";
import { AIDT_PRIMARY_SURPRISE_ID, readAidtDefinition } from "./aidt-definition";
import { AIDT_DEFINITION_SYNTHETIC_NOTICE, aidtSavedDefinitionSyntheticCardIds } from "./aidt-definition-current-evidence";
import { confirmedAidtDefinitionEvidence } from "./aidt-guide-artifact";
import { OutputNotes } from "./aidt-output-documents-media";
import { outputDocument, type AidtOutputDocumentInput } from "./aidt-output-documents-model";
import { parseAidtResearchMaterial, researchMaterialKey } from "./aidt-research-material-reference";
import { parseAidtSurpriseReflection } from "./aidt-surprise-reflection";

export async function definitionDocuments({ stage, entityId, currentOrgId, interviewStage, sessionToken, signal }: AidtOutputDocumentInput) {
  const evidence = await confirmedAidtDefinitionEvidence(stage, entityId, interviewStage, sessionToken, signal);
  if (!evidence) return [];
  const { projectId, content: { draft } } = stage;
  const { personas, hmws, surprises } = readAidtDefinition(draft.fields);
  const persona = personas.find(item => item.id === entityId);
  const hmw = hmws.find(item => item.id === entityId);
  const primary = entityId === AIDT_PRIMARY_SURPRISE_ID ? parseAidtSurpriseReflection(draft, evidence.cards, evidence.revision) : null;
  const surprise = surprises.find(item => item.id === entityId);
  const selected = persona?.cardIds ?? hmw?.cardIds ?? primary?.cardIds ?? surprise?.cardIds ?? [];
  const synthetic = evidence.syntheticCardIds.some(id => selected.includes(id)) || aidtSavedDefinitionSyntheticCardIds(draft.fields, entityId, selected).length > 0;
  const footnote = [`来源第 2 步 V${evidence.revision}`, synthetic && AIDT_DEFINITION_SYNTHETIC_NOTICE].filter(Boolean).join(" · ");
  const sources = selected.length > 0 && <div>{evidence.cards.filter(card => selected.includes(card.id)).map(card => {
    const original = parseAidtResearchMaterial(evidence.sourceFields[researchMaterialKey("source", card.id)]);
    return <details key={card.id}><summary>{card.participantCode} · {card.headline}</summary>
      <p>{card.context}</p><p>{card.sourceRef}</p>
      <a className="underline" href={`/aidt/${encodeURIComponent(projectId)}?${new URLSearchParams({step:"2",entity:card.id,entityRevision:String(evidence.revision)})}`}>查看访谈 V{evidence.revision}</a>
      {original?.projectId === projectId && <AidtResearchMaterialPreview projectId={projectId} reference={original} quote={card.quote} />}
    </details>;
  })}</div>;
  const guide = readAidtGuideMaterials(stage, 3, entityId);
  if (persona) {
    const stored = readStoredAidtPersonaCanvas(draft.fields, entityId);
    const canvas = stored && stored.source.orgId === currentOrgId && stored.source.projectId === projectId
      && stored.source.revision === evidence.revision && stored.source.cardIds.every(id => selected.includes(id)) ? stored : null;
    const parsed = canvas ? parseTemplateText(canvas.code) : null;
    const fallbacks: Record<string, string | undefined> = { name: persona.name, description: persona.situation,
      goals: persona.need, behaviors: persona.behavior, pains: guide.obstacle, influences: persona.limits ? "待核实：" + persona.limits : "" };
    const fields = Object.fromEntries(defaultAidtSheetTemplate("3-1").sections.map(({ key, sectionId, name: label }) => [key ?? sectionId, parsed?.fields.get(label)
      || parsed?.sections.get(label)?.join("\n") || fallbacks[key ?? sectionId]]));
    return [outputDocument("3-1", "用户画像卡", fields, { footnote, details: <OutputNotes title="画像依据与引用材料" rows={[
      ["画像侧重点",guide.personaFocus],["目标用户",guide.targetUser],["期望结果",guide.outcome], ["仍待核实",persona.limits],
    ]}>{sources}{canvas && <a className="underline" href={"/chat/" + encodeURIComponent(canvas.source.threadId)}>查看生成对话</a>}</OutputNotes> })];
  }
  if (hmw) {
    const fields = { user: guide.targetUser, scene: guide.scene, pain: guide.obstacle, outcome: guide.outcome };
    const legacy = !Object.values(fields).some(text => text?.trim());
    return [outputDocument("3-2", "HMW 问题定义卡", { ...fields, ...(legacy && { question: hmw.text }) },
      { footnote: legacy ? footnote : [hmw.text, footnote].join("\n"),
        ...(legacy && { additionalKeys: ["question"], labels: { question: "已确认的 HMW" } }),
        details: <OutputNotes title="研究方向与引用材料" rows={[["说明", hmw.rationale],
          ["关联画像", hmw.personaIds.map(id => personas.find(item => item.id === id)?.name).filter(Boolean).join("、")]]}>{sources}</OutputNotes> })];
  }
  return [outputDocument("3-3", "意外发现记录", { prior: primary?.priorBelief ?? surprise?.priorBelief,
    observed: primary?.status === "none" ? "本轮记录：暂无" : primary?.surprisingFinding ?? surprise?.observation,
    interpretation: primary?.interpretation ?? surprise?.interpretation, unknowns: surprise?.unknowns },
    { footnote, labels: { prior: "原先想法", observed: "观察到的差异", interpretation: "学生解释", unknowns: "仍待核实" },
      details: sources && <OutputNotes title="引用材料" rows={[]}>{sources}</OutputNotes> })];
}
