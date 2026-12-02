import { StageDraft } from "@repo/contracts/aidt-stages";
import { readAidtGuideMaterials, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { readAidtPrototypeEntityDraft } from "./aidt-prototype-handoff";
import { readAidtTestGroups, updateAidtTestGroup, isAidtTestGroupConfirmed } from "./aidt-test-groups";
import { readAidtTestGroupRound, writeAidtTestGroupRound } from "./aidt-test-group-round";
import { createAidtQuestionSnapshot } from "./aidt-verification-loop";
import { hasAidtReportChapters } from "@repo/contracts/aidt-workshop/report-chapters";
import { currentReportSourceRefs, reportInStage, reportMatchesSources } from "./aidt-report-versions";
import { confirmedGuideReport } from "./aidt-confirmed-guide-report";
import { readAidtStageRevision, saveAidtStage, type AidtSharedStage } from "./live-aidt-stages";

function testResult(stage: AidtSharedStage, prototype: AidtSharedStage | undefined, id: string, state: AidtGuideState) {
  const draft = stage.content.draft;
  const group = readAidtTestGroups(draft.fields).find(item => item.id === id && !item.archived);
  if (!group || !prototype || group.stage5Revision !== prototype.revision) throw new Error("请重新核对这张测试卡所用的原型版本。");
  const input = group.prototypeEntity ? readAidtPrototypeEntityDraft(prototype.content.draft, group.prototypeEntity) : prototype.content.draft;
  const snapshot = input && createAidtQuestionSnapshot(input, prototype.revision);
  if (!snapshot?.ok || snapshot.snapshot.prototypeDesignId !== group.designId || snapshot.snapshot.prototypeVersionId !== group.versionId)
    throw new Error("本轮测试所用的原型与卡片记录不一致。");
  const materials = state.confirmed;
  const gap = materials.evidenceGap;
  const prior = readAidtTestGroupRound(draft, id);
  const change = materials.understandingChangeStatus ?? prior?.fields.understandingChangeStatus;
  const returnStep = materials.returnStep ?? prior?.fields.returnStep;
  const reason = materials.returnReason ?? prior?.fields.returnReason;
  const belief = materials.afterTestBelief ?? prior?.fields.afterTestBelief;
  if (!change || !["changed", "unchanged", "insufficient"].includes(change) || (!belief && change !== "insufficient")
    || !returnStep || !reason || (gap && change !== "insufficient")) throw new Error("请补充测试后的认识、返回步骤和选择理由。");
  const result = { ...group, task: materials.testGoal!, reflection: materials.improvement!, decisionReason: materials.improvement!,
    confirmedFromMessageId: `guide:${state.revision}`,
    ...(gap && { evidenceGap: gap, understandingChange: "insufficient" as const }),
  };
  if (!isAidtTestGroupConfirmed(result)) throw new Error("请在测试材料中核对实际来源，再确认本轮结果。");
  const fields = { ...prior?.fields, questionSnapshot: snapshot.serialized, version: snapshot.snapshot.prototypeRef,
    understandingChangeStatus: change, afterTestBelief: belief ?? "",
    unresolvedQuestions: gap || prior?.fields.unresolvedQuestions || "",
    understandingEvidence: gap || "现场材料与反馈见本测试卡的来源记录。",
    returnStep, returnReason: reason, nextAction: materials.improvement!, reflectionConfirmed: "true" };
  const updated = updateAidtTestGroup(draft, result);
  const savedGroup = readAidtTestGroups(updated.fields).find(item => item.id === id);
  if (!savedGroup || savedGroup.confirmedFromMessageId !== result.confirmedFromMessageId) throw new Error("测试结果尚未保存，请重新核对。");
  return writeAidtTestGroupRound(updated, savedGroup, { fields, ideas: [], selectedIdeaId: "" }, true, stage.revision + 1);
}

export async function saveGuideTestOrReport(stage: AidtSharedStage, stages: Readonly<Record<number, AidtSharedStage>>,
  stageId: 6 | 7, entityId: string, state: AidtGuideState, sessionToken: string, signal?: AbortSignal): Promise<void> {
  if (state.phase !== "ready" || state.stageId !== stageId || state.artifactRevision !== stage.revision)
    throw new Error("卡片信息已更新，请重新核对后确认。");
  const stored = readAidtGuideMaterials(stage, stageId, entityId);
  if (Object.entries(state.confirmed).some(([id, value]) => stored[id] !== value)) throw new Error("本步材料已更新，请重新核对。");
  const base = { projectId: stage.projectId, stageId: 6, sourceStageRevisions: stage.sourceStageRevisions };
  if (stageId === 6) {
    const draft = testResult(stage, stages[5], entityId, state);
    await saveAidtStage({ ...base, operationId: crypto.randomUUID(), expectedRevision: stage.revision,
      content: { schemaVersion: 1, draft: StageDraft.parse(draft) } }, sessionToken, signal);
    return;
  }
  const refs = currentReportSourceRefs(stage, stages);
  if (!refs) throw new Error("请先核对六步成果。");
  const existing = reportInStage(stage, entityId);
  const sameSources = await reportMatchesSources(existing, stage, entityId, refs, sessionToken, signal);
  signal?.throwIfAborted();
  if (sameSources && existing?.confirmedAtRevision && hasAidtReportChapters(existing.markdown)) return;
  const markdown = await confirmedGuideReport({ ...stages, 6: stage }, stored,
    (id, revision) => readAidtStageRevision(stage.projectId, id, revision, sessionToken, signal));
  signal?.throwIfAborted();
  const matches = sameSources && existing?.markdown === markdown;
  const target = { ...base, reportEntityId: entityId };
  let report = matches ? existing : { markdown, sourceStageRevisions: refs };
  let version = stage.revision;
  if (!matches || !stage.content.reports?.[entityId]) {
    const saved = await saveAidtStage({ ...target, expectedRevision: version, operationId: crypto.randomUUID(),
      content: { schemaVersion: 1, draft: stage.content.draft, summaryReport: report } }, sessionToken, signal);
    version = saved.stage.revision;
    const savedReport = saved.stage.content.reports?.[entityId];
    if (!savedReport || savedReport.markdown !== markdown) throw new Error("报告正文尚未保存，请重试。");
    report = savedReport;
  }
  await saveAidtStage({ ...target, expectedRevision: version, operationId: crypto.randomUUID(), content: {
    schemaVersion: 1, draft: stage.content.draft, summaryReport: { ...report, confirmedAtRevision: version + 1 },
  } }, sessionToken, signal);
}
