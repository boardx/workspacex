"use client";

import { isAidtProblemControlText } from "@repo/contracts/aidt-stages";
import { readAidtBrainstorm, readAidtBrainstorms } from "@repo/contracts/aidt-brainstorm";
import { readAidtConfirmedBrainstormRounds } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { isAidtStoryboardType, readAidtGuideMaterials } from "@repo/contracts/aidt-workshop/guide";
import { AidtPrototypeImagePreview } from "../components/aidt-prototype-image";
import { hasAidtGuideArtifact } from "./aidt-guide-artifact";
import { aidtIdeaClassificationFor } from "./aidt-idea-classification";
import { ideaChatEntity } from "./aidt-idea-chat";
import { readAidtIdeaHmwSource } from "./aidt-idea-handoff";
import { readAidtProblemEntityDraft } from "./aidt-problem-entities";
import { readAidtProblemDirections } from "./aidt-problem-directions";
import { PROBLEM_SOURCE_OPTIONS, readProblemSources } from "./aidt-problem-reflection";
import { listAidtConfirmedPrototypeEntities, readAidtPrototypeEntityDraft } from "./aidt-prototype-handoff";
import { aidtPrototypeVersionLabel } from "./aidt-prototype-label";
import { loadAidtBoundPrototypeTextSources } from "./aidt-prototype-confirmed-text";
import { isAidtImagePrototypeVersion, loadAidtPrototypeSnapshot } from "./aidt-prototype-versions";
import { readAidtPrototypeReference } from "./aidt-prototype-reference";
import { readAidtPrototypeTextOutputBinding } from "./aidt-prototype-text-state";
import { parseAidtResearchMaterial, isAidtResearchImage, researchMaterialKey } from "./aidt-research-material-reference";
import { readAidtStage } from "./live-aidt-stages";
import { reportInStage } from "./aidt-report-versions";
import { definitionDocuments } from "./aidt-output-documents-definition";
import { interviewDocuments } from "./aidt-output-documents-interview";
import { OutputImage, OutputNotes } from "./aidt-output-documents-media";
import { outputDocument, type AidtOutputDocument, type AidtOutputDocumentInput } from "./aidt-output-documents-model";
import { testDocuments } from "./aidt-output-documents-test";
export type { AidtOutputDocument, AidtOutputDocumentInput } from "./aidt-output-documents-model";

function problemDocuments({ stage, entityId }: AidtOutputDocumentInput) {
  const { fields } = readAidtProblemEntityDraft(stage.content.draft, entityId);
  const original = fields.initial && !isAidtProblemControlText(fields.initial) ? fields.initial : "";
  const directions = readAidtProblemDirections(fields.problemDirections);
  const selected = directions.find(item => item.id === fields.problemDirectionId);
  const sources = readProblemSources(fields.problemSources).selected;
  return [outputDocument("1-1", "问题方向卡", { people: fields.people, scene: fields.scene, initial: original || fields.rewrittenTheme,
    why_worth_studying: fields.whyWorthStudying, source_uncertainty: fields.sourceUncertainty }, {
    footnote: selected?.title || fields.rewrittenTheme,
    details: <OutputNotes title="研究方向与来源" rows={[["问题来源", PROBLEM_SOURCE_OPTIONS.filter(item => sources.includes(item.value)).map(item => item.label).join("、")],
      ["来源依据", fields.sourceDetails], ["已知情况", fields.known], ["候选方向", directions.map(item => item.title).join("\n")]]} />,
  })];
}

function ideaDocuments({ stage, entityId }: AidtOutputDocumentInput) {
  const { projectId, content: { draft } } = stage;
  const session = readAidtBrainstorm(draft.fields, entityId);
  const round = session && readAidtConfirmedBrainstormRounds(draft, projectId, { sessionId: entityId })[0];
  const item = !session && ideaChatEntity(draft, entityId);
  const ideas = round?.ideas ?? (item ? [item] : []);
  const hmw = round?.source ?? readAidtBrainstorms(draft.fields).find(row => row.candidates.includes(entityId))?.source ?? readAidtIdeaHmwSource(draft, entityId);
  // The frozen round is authoritative even if a member later reopens an individual idea.
  const guide = readAidtGuideMaterials(stage, 4, entityId);
  return ideas.map(idea => {
    const data = round?.draft ?? draft;
    const reference = parseAidtResearchMaterial(data.fields[researchMaterialKey("idea", idea.id)]);
    const material = reference?.projectId === projectId && isAidtResearchImage(reference) ? reference : undefined;
    const attachment = "imageAttachment" in idea ? idea.imageAttachment : undefined;
    const classification = aidtIdeaClassificationFor(round?.classificationDraft ?? draft, idea.id);
    return outputDocument("4-1", round ? "点子描述单 · " + idea.title : "点子描述单", {
      sketch: "", pitch: idea.title, journey: guide.usage, fit: idea.description, experiment: guide.verificationGoal,
    }, { id: round ? "4-1:" + idea.id : "4-1", readOnlyKeys: ["sketch"],
      media: (material || attachment) ? { sketch: <OutputImage projectId={projectId} reference={material} attachment={attachment} alt="点子配图" /> } : undefined,
      footnote: [round?.title, round && (round.selectedIds.includes(idea.id) ? "投票入选" : "已确认描述单")].filter(Boolean).join(" · "),
      details: <OutputNotes title="点子来源与分类" rows={[[hmw ? "本轮 HMW · 第 3 步 V" + hmw.revision : "本轮 HMW", hmw?.text],
        ["学生分类", classification.labels.join("、")], ["分类理由", classification.reason]]} />,
    });
  });
}

function prototypeDocuments({ stage, entityId, sessionToken, userId }: AidtOutputDocumentInput) {
  const draft = readAidtPrototypeEntityDraft(stage.content.draft, entityId);
  const reference = draft && readAidtPrototypeReference(draft);
  if (!draft || !reference) return [];
  const guide = readAidtGuideMaterials(stage, 5, entityId);
  const storyboard = isAidtStoryboardType(guide.prototypeType) && (draft.fields.type ?? guide.prototypeType) === guide.prototypeType ? guide.storyboard : undefined;
  const binding = readAidtPrototypeTextOutputBinding(draft);
  const bound = binding?.versionId === reference.versionId ? binding : null;
  const native = !isAidtImagePrototypeVersion(reference);
  const preview = <AidtPrototypeImagePreview board projectId={stage.projectId} reference={reference} binding={bound} storyboard={storyboard} />;
  return [outputDocument("5-1", "原型展示板", { purpose: guide.purpose || draft.fields.situation || reference.designName,
    images: guide.visualBrief || draft.fields.requirements }, {
    footnote: aidtPrototypeVersionLabel(reference),
    media: { images: native ? <div data-aidt-native-prototype>{preview}</div> : preview },
    printNativePages: native ? async (paper, signal) => {
      if (!sessionToken || !userId) throw new Error("无法核对原型访问权限");
      const context = { projectId: stage.projectId, sessionToken, userId, signal };
      const { stage: head } = await readAidtStage(stage.projectId, 5, sessionToken, signal);
      const current = head?.projectId === stage.projectId && head.stageId === 5 &&
        listAidtConfirmedPrototypeEntities(head.content.draft).find(entity => entity.id === entityId);
      if (!current || JSON.stringify(readAidtPrototypeReference(current.draft)) !== JSON.stringify(reference)
        || JSON.stringify(readAidtPrototypeTextOutputBinding(current.draft)) !== JSON.stringify(binding)) {
        throw new Error("原型版本或绑定已变化，请重新打开展示板");
      }
      if (bound) await loadAidtBoundPrototypeTextSources({ ...context, designId: reference.designId }, bound);
      const snapshot = await loadAidtPrototypeSnapshot(context, reference.designId, reference.versionId);
      const { aidtPrototypeSheetPages } = await import("./aidt-prototype-print-preview");
      return aidtPrototypeSheetPages(snapshot, reference.designName, paper, signal);
    } : undefined,
    details: <OutputNotes title="原型版本与验证依据" rows={[["展示图说明", guide.visualBrief || draft.fields.requirements], ["来源版本", reference.versionId],
      ["九格分镜", storyboard], ["验证问题", draft.fields.verificationQuestion], ["测试前看法", draft.fields.beforeTestBelief]]} />,
  })];
}

export async function readAidtOutputDocuments(input: AidtOutputDocumentInput): Promise<AidtOutputDocument[]> {
  const { step, stage, entityId, interviewStage, sessionToken, signal } = input;
  if (signal?.aborted) throw signal.reason;
  if (stage.stageId !== (step === 7 ? 6 : step)) return [];
  if (step === 2) return interviewDocuments(input);
  if (step === 3) return definitionDocuments(input);
  if (step === 6) return testDocuments(input);
  if (step === 7) {
    // The workspace checks all six current sources before mounting the saved report.
    const report = reportInStage(stage, entityId);
    return report?.confirmedAtRevision ? [outputDocument("7-1", "小组报告", { markdown: report.markdown },
      { labels: { markdown: "报告正文" }, footnote: "已确认 · V" + report.confirmedAtRevision })] : [];
  }
  if (!await hasAidtGuideArtifact(stage, step, entityId, interviewStage, sessionToken, signal)) return [];
  switch (step) {
    case 1: return problemDocuments(input);
    case 4: return ideaDocuments(input);
    case 5: return prototypeDocuments(input);
  }
}
