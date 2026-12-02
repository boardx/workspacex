import { readAidtGuideMaterials } from "@repo/contracts/aidt-workshop/guide";
import { projectResourceHref } from "@/components/project/project-resource-section";
import { AidtResearchMaterialPreview } from "../components/aidt-research-material";
import { AidtSavedSyntheticAsrView } from "../components/aidt-test-synthetic-asr";
import { readAidtTestGroupRound } from "./aidt-test-group-round";
import { isAidtTestGroupConfirmed } from "./aidt-test-groups";
import { readAidtTestOutputPreparation } from "./aidt-output-documents-preparation";
import { aidtTestResearchPath } from "./aidt-test-research";
import { OutputNotes } from "./aidt-output-documents-media";
import { AidtTestResultReadError, outputDocument, type AidtOutputDocument, type AidtOutputDocumentInput } from "./aidt-output-documents-model";
import { readAidtTestEvidenceAccess } from "./aidt-output-documents-test-access";

import { aidtFeedbackQuadrants, parseAidtFeedbackQuadrants } from "./aidt-output-documents-feedback";

export async function testDocuments({ stage, entityId, sessionToken, signal }: AidtOutputDocumentInput) {
  const { projectId, content: { draft } } = stage;
  const preparation = readAidtTestOutputPreparation(stage, entityId);
  if (!preparation) return [];
  const { group, checklist } = preparation;
  const guide = readAidtGuideMaterials(stage, 6, entityId);
  const docs: AidtOutputDocument[] = [];
  if (checklist) {
    const prototype = "原型 · 第 5 步 V" + checklist.stage5Revision;
    docs.push(outputDocument("6-1", "测试问题清单", {
      goal: checklist.goal, prototype: checklist.versionId, tasks: checklist.task, questions: checklist.questions, observation: checklist.observation,
    }, { footnote: prototype, readOnlyKeys: ["prototype"] }));
    docs.push(outputDocument("6-2", "四格反馈表 · 现场填写稿", { positive: "", negative: "", question: "", idea: "" },
      { id: "6-2:blank", footnote: "现场填写稿 · " + prototype }));
  }
  if (!isAidtTestGroupConfirmed(group)) return docs;
  const virtual = aidtTestResearchPath(group) === "virtual";
  const real = !virtual && !group.evidenceOrigin;
  const access = await readAidtTestEvidenceAccess(projectId, group, sessionToken, signal).catch(error => {
    if (signal?.aborted || !docs.length) throw error;
    throw new AidtTestResultReadError(docs, error);
  });
  const evidenceAccessible = real && (access.material || (group.method === "survey" && access.response));
  const feedback = evidenceAccessible ? guide.feedback || [group.said, access.material && group.did].filter(Boolean).join("\n") : "";
  const gap = guide.evidenceGap || group.evidenceGap;
  const round = readAidtTestGroupRound(draft, entityId);
  const { uncategorized, ...quadrants } = parseAidtFeedbackQuadrants(feedback);
  const sourceNote = virtual ? "虚拟研究 · 待补真实用户反馈" : group.evidenceOrigin ? "合成音频软件测试 · 非真实用户反馈" :
    !feedback ? (gap ? "待补真实用户反馈" : "尚无可核对的真实用户反馈") : group.name;
  const sources = <OutputNotes title="反馈记录与来源" rows={[
    ["证据缺口", gap], ["测试任务", group.task],
    ["学生解释", group.interpretation !== guide.feedback || evidenceAccessible ? group.interpretation : undefined],
    ["参与者代号", group.participant], ["现场情境", group.situation], ["材料定位", group.sourceLocation],
    ["原始回答", evidenceAccessible ? group.said : undefined], ["现场观察", access.material && real ? group.did : undefined],
  ]}>{group.source && access.source && <a className="underline" href={projectResourceHref(group.source.kind, group.source.id, projectId)}>打开关联资料</a>}
    {access.material && group.material && <AidtResearchMaterialPreview projectId={projectId} reference={group.material} quote={real ? group.said : undefined} />}
    {group.evidenceOrigin === "synthetic-file-asr" && <AidtSavedSyntheticAsrView projectId={projectId} group={group} draft={draft} />}</OutputNotes>;
  docs.push(outputDocument("6-2", "四格反馈表", { ...quadrants, ...(uncategorized && { unclassified: uncategorized }) }, {
    footnote: sourceNote, details: sources, evidenceKeys: [...Object.values(aidtFeedbackQuadrants), "unclassified"],
    ...(uncategorized && { additionalKeys: ["unclassified"], labels: { unclassified: "现场反馈（未分类）" } }),
  }));
  docs.push(outputDocument("6-3", "迭代记录卡", { evidence: feedback || gap, now: guide.improvement || round?.fields.nextAction,
    later: undefined, next: round?.fields.unresolvedQuestions }, {
    footnote: sourceNote, labels: !feedback && gap ? { evidence: "真实用户证据缺口" } : undefined, evidenceKeys: ["evidence"],
    details: <OutputNotes title="本轮认识与下一步行动" rows={[["小组反思",group.reflection],["测试后看法", group.afterTestBelief],
      ["反馈处理理由",group.decisionReason], ["返回理由",round?.fields.returnReason], ["下一步行动",round?.fields.nextAction]]} />,
  }));
  return docs;
}
