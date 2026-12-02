import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AIDT_REPORT_CHAPTERS } from "@repo/contracts/aidt-workshop/report-chapters";
import { aidtGuideScopeKey, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { AidtFieldGuide } from "@/features/aidt/components/aidt-field-guide";
import { hasAidtGuideArtifact } from "@/features/aidt/lib/aidt-guide-artifact";
import { saveGuideTestOrReport } from "@/features/aidt/lib/aidt-guide-final-report-test";
import * as live from "@/features/aidt/lib/live-aidt-stages";
import * as guideApi from "@/features/aidt/lib/live-aidt-guide";

const projectId = "workshop", entity = "group-report", token = "session";
const supplements = { team: "同学分工观察和记录", implementation: "完成纸面原型", impact: "结果尚待验证", reflection: "根据两轮结果改进" };
const historyRevision = 29, reportRevision = 31;
function records() {
  const stages: Record<number, live.AidtSharedStage> = {};
  [6, 10, 13, 16, 9, historyRevision].forEach((revision, i) => { stages[i + 1] = { projectId, stageId: i + 1, revision, updatedAt: "2026-12-02T08:00:00Z",
    updatedBy: "student", sourceStageRevisions: [], content: { schemaVersion: 1, draft: { fields: {}, ideas: [], selectedIdeaId: "" } } }; });
  const source = stages[6]!;
  source.content.guideMaterials = { [aidtGuideScopeKey(7, entity)]: supplements, [aidtGuideScopeKey(6, "test-card")]: { testGoal: "记录选择顺序" } };
  source.content.draft.fields = { reflection: "先修改入口", questions: "学生理解取餐顺序吗？" };
  const refs = Object.values(stages).map(({ stageId, revision }) => ({ stageId, revision }));
  const markdown = AIDT_REPORT_CHAPTERS.map(name => "## " + name + "\n\n第一版人工修改正文").join("\n\n");
  const head = structuredClone(source);
  head.revision = reportRevision;
  head.content.reports = { [entity]: { markdown, sourceStageRevisions: refs, confirmedAtRevision: reportRevision } };
  stages[6] = head;
  return { stages, source, head };
}
const current = (stages: Record<number, live.AidtSharedStage>) =>
  hasAidtGuideArtifact(stages[6]!, 7, entity, stages[2], token, undefined, stages);
afterEach(() => vi.restoreAllMocks());

it("keeps a confirmed report through report-only saves and compares source objects by content", async () => {
  const { source, head, stages } = records();
  head.content.draft.fields = { questions: source.content.draft.fields.questions!, reflection: source.content.draft.fields.reflection! };
  head.content.guideMaterials![aidtGuideScopeKey(7, "another-report")] = { team: "另一份报告的补充" };
  const history = vi.spyOn(live, "readAidtStageRevision").mockResolvedValue(source);
  expect(await current(stages)).toBe(true);
  expect(history).toHaveBeenCalledWith(projectId, 6, historyRevision, token, undefined);
  const write = vi.spyOn(live, "saveAidtStage");
  await saveGuideTestOrReport(head, stages, 7, entity, ready(head), token);
  expect(write).not.toHaveBeenCalled();
});

it.each([1, 2, 3, 4, 5])("invalidates a confirmed report when source stage %i advances", async id => {
  const { stages } = records();
  stages[id] = { ...stages[id]!, revision: stages[id]!.revision + 1 };
  expect(await current(stages)).toBe(false);
});

it("requires the referenced test revision, all six sources and the same authorized test materials", async () => {
  const { source, head, stages } = records();
  const read = vi.spyOn(live, "readAidtStageRevision").mockResolvedValue(null);
  expect(await current(stages)).toBe(false);
  read.mockResolvedValue(source);
  const scope = aidtGuideScopeKey(6, "test-card");
  head.content.guideEvidence = { [scope]: "a".repeat(64) };
  expect(await current(stages)).toBe(false);
  delete head.content.guideEvidence;
  head.content.guideMaterials![scope] = { testGoal: "已修改的测试任务" };
  expect(await current(stages)).toBe(false);
  head.content.guideMaterials = source.content.guideMaterials;
  head.sourceStageRevisions = [{ stageId: 5, revision: 9 }];
  expect(await current(stages)).toBe(false);
  head.sourceStageRevisions = [];
  delete stages[4];
  expect(await current(stages)).toBe(false);
});

function ready(row: live.AidtSharedStage): AidtGuideState {
  return { stageId: 7, phase: "ready", artifactRevision: row.revision, revision: 12, confirmed: supplements, currentField: null, proposal: null, waitingFor: null };
}
it("confirms each new report source through its reviewed round", async () => {
  const { stages, source } = records();
  const history = new Map<number, live.AidtSharedStage>([[source.revision, source]]);
  vi.spyOn(live, "readAidtStageRevision").mockImplementation(async (_project, id, rev) => id === 6 ? history.get(rev) ?? null : null);
  const request = vi.spyOn(guideApi, "requestAidtGuide").mockImplementation(async (_scope, _signal, command) => ({ ...ready(stages[6]!), round: { phase: command?.action === "confirmRound" ? "closed" : "review", mode: "direct", missing: [], blockers: [], suggestions: [] } }));
  const write = vi.spyOn(live, "saveAidtStage").mockImplementation(async command => {
    const latest = stages[6]!;
    expect(command.expectedRevision).toBe(latest.revision);
    const saved = { ...latest, revision: latest.revision + 1, content: { ...latest.content, reports: { [entity]: command.content.summaryReport! } } };
    stages[6] = saved;
    history.set(saved.revision, saved);
    return { stage: saved, replayed: false };
  });
  for (const sourceRevision of [33, 37]) {
    const updated = structuredClone(stages[6]!);
    updated.revision = sourceRevision;
    updated.content.draft.fields.reflection = "修订测试结论 " + sourceRevision;
    stages[6] = updated;
    history.set(sourceRevision, updated);
    const artifactConfirmed = await current(stages);
    expect(artifactConfirmed).toBe(false);
    const generated = vi.fn((state: AidtGuideState, signal: AbortSignal) =>
      saveGuideTestOrReport(updated, stages, 7, entity, state, token, signal));
    const ui = render(<AidtFieldGuide projectId={projectId} entityId={entity} stageId={7} sessionToken={token} readOnly={false}
      artifactRevision={sourceRevision} artifactConfirmed={artifactConfirmed} onGenerate={generated} onArtifactChanged={() => undefined} />);
    fireEvent.click(await screen.findByTestId("aidt-guide-confirm"));
    await waitFor(() => expect(stages[6]?.revision).toBe(sourceRevision + 2));
    expect(generated).toHaveBeenCalledWith(expect.objectContaining({ confirmed: supplements, phase: "ready" }), expect.any(AbortSignal));
    expect(request.mock.calls.at(-1)?.[2]?.action).toBe("confirmRound");
    const published = stages[6]!.content.reports![entity]!;
    expect(published.sourceStageRevisions).toContainEqual({ stageId: 6, revision: sourceRevision });
    expect(published.confirmedAtRevision).toBe(sourceRevision + 2);
    expect(await current(stages)).toBe(true);
    ui.unmount();
  }
  expect(write).toHaveBeenCalledTimes(4);
});
