import * as React from "react";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { SharedStage, StageDraft } from "@repo/contracts/aidt-stages";
import { ProjectAidt } from "@/features/aidt/components/project-aidt";
import { AidtDashboard } from "@/features/aidt/components/project-aidt-dashboard";
import { WorkshopReview } from "@/features/aidt/components/aidt-workshop-review";
import { AidtRoundCompletion } from "@/features/aidt/components/aidt-round-completion";
import { useAidtConfirmedStages } from "@/features/aidt/lib/use-aidt-confirmed-stages";
import { useAidtWorkshopProgress } from "@/features/aidt/lib/use-aidt-workshop-progress";
import { aidtRoundConfirmation, aidtRoundDigest, aidtRoundPayload } from "@/features/aidt/lib/aidt-round-completion";
import { emptyAidtUiDrafts } from "@/features/aidt/lib/aidt-ui-drafts";
import { addAidtProblem, archiveAidtProblem, readAidtProblemEntityDraft, updateAidtProblemEntity } from "@/features/aidt/lib/aidt-problem-entities";
import type { AidtUiDrafts } from "@/features/aidt/lib/aidt-ui-drafts";
import type { AidtSharedStage } from "@/features/aidt/lib/live-aidt-stages";
import type { useAidtSharedStages } from "@/features/aidt/lib/use-aidt-shared-stages";
import { AIDT_STEPS } from "@/features/aidt/lib/project-aidt";
import { ApiError } from "@/lib/api-client";

const mocks = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn(), search: "", list: vi.fn(), progress: vi.fn() }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ session: { currentOrgId: "org-test", userId: "student-test", sessionToken: "token-test" } }) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mocks.search), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/dynamic", () => ({ default: () => () => <div /> }));
vi.mock("@/lib/live-project-resources", () => ({ listProjectResources: mocks.list }));
vi.mock("@/features/aidt/lib/live-aidt-stages", async original => ({ ...await original<typeof import("@/features/aidt/lib/live-aidt-stages")>(), readAidtStage: mocks.read, saveAidtStage: mocks.save, listAidtStages: mocks.progress }));

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.clearAllMocks();
  mocks.search = "";
  mocks.read.mockResolvedValue({ stage: null });
  mocks.list.mockResolvedValue({ items: [] });
  mocks.progress.mockResolvedValue({ items: [] });
});
afterEach(() => vi.unstubAllGlobals());

function stage(stageId = 1, revision = 1, projectId = "group-test"): AidtSharedStage {
  const draft = emptyAidtUiDrafts()[stageId]!;
  return SharedStage.parse({ projectId, stageId, revision, content: { schemaVersion: 1, draft: { ...draft, fields: { initial: "学生提出的研究问题" } } }, sourceStageRevisions: [], updatedBy: "student-test", updatedAt: "2026-11-21T00:00:00.000Z" });
}
async function confirm(saved: AidtSharedStage): Promise<AidtSharedStage> {
  const digest = await aidtRoundDigest(aidtRoundPayload(saved.projectId, saved.stageId, saved.content.draft, saved.sourceStageRevisions));
  return { ...saved, content: { ...saved.content, draft: { ...saved.content.draft, fields: { ...saved.content.draft.fields, roundCompletion: aidtRoundConfirmation(saved.projectId, saved.stageId, digest, saved.stageId === 4 || saved.stageId === 5) } } } };
}
function matchingDrafts(stages: Record<number, AidtSharedStage>): AidtUiDrafts {
  return { ...emptyAidtUiDrafts(), ...Object.fromEntries(Object.values(stages).map(saved => [saved.stageId, structuredClone(saved.content.draft)])) };
}
function Dashboard({ stages, drafts = matchingDrafts(stages), scope = "group-test" }: { stages: Record<number, AidtSharedStage>; drafts?: AidtUiDrafts; scope?: string }) {
  const completed = useAidtConfirmedStages(stages, scope);
  return <AidtDashboard href={id => `/aidt/${scope}?step=${id}`} drafts={drafts} completed={completed} shared={{ phase: "ready", stages }} />;
}

it("does not skip a saved but unconfirmed step when choosing what to continue", async () => {
  const first = await confirm(stage(1)), second = stage(2), fifth = stage(5);
  render(<Dashboard stages={{ 1: first, 2: second, 5: fifth }} />);
  expect(await screen.findByText("已完成 · V1")).toBeVisible();
  expect(screen.getByTestId("aidt-stage-save-2")).toHaveTextContent("已保存草稿 · V1");
  expect(screen.getByTestId("aidt-stage-save-5")).toHaveAttribute("data-completed", "false");
  expect(screen.getByRole("link", { name: "继续第2步" })).toHaveAttribute("href", "/aidt/group-test?step=2");
});

it("shows all six persisted confirmations after re-entry and offers review instead of an unfinished step", async () => {
  const saved = await Promise.all(AIDT_STEPS.map(step => confirm(stage(step.id))));
  const stages = Object.fromEntries(saved.map(row => [row.stageId, row]));
  const view = render(<Dashboard stages={stages} />);
  await waitFor(() => expect(screen.getAllByText("已完成 · V1")).toHaveLength(6));
  expect(screen.getByRole("link", { name: "回顾成果" })).toHaveAttribute("href", "/aidt/group-test?step=6");
  expect(screen.queryByTestId("aidt-continue-task")).toBeNull();
  view.unmount();
  render(<Dashboard stages={structuredClone(stages)} />);
  await waitFor(() => expect(screen.getAllByText("已完成 · V1")).toHaveLength(6));
});

it("keeps the last confirmed revision visible while local changes wait for a fresh confirmation", async () => {
  const saved = await confirm(stage()), stages = { 1: saved }, drafts = matchingDrafts(stages);
  drafts[1]!.fields.initial = "修改后的问题";
  const view = render(<Dashboard stages={stages} drafts={drafts} />);
  expect(await screen.findByText("已确认 V1 · 有修改待确认")).toBeVisible();
  expect(screen.getByTestId("aidt-stage-save-1")).toHaveAttribute("data-completed", "false");
  expect(screen.getByRole("link", { name: "继续第1步" })).toHaveAttribute("href", "/aidt/group-test?step=1");
  expect(saved.content.draft.fields.initial).toBe("学生提出的研究问题");
  view.rerender(<Dashboard stages={stages} drafts={matchingDrafts(stages)} />);
  expect(await screen.findByText("已完成 · V1")).toBeVisible();
});

it.each(["content", "sources", "project", "stage"])("does not reuse an old confirmation after saved %s changes", async change => {
  const saved = await confirm(stage());
  if (change === "content") saved.content.draft.fields.initial = "保存后的新问题";
  if (change === "sources") saved.sourceStageRevisions = [{ stageId: 2, revision: 4 }];
  if (change === "project") saved.projectId = "another-group";
  if (change === "stage") saved.stageId = 2;
  render(<Dashboard stages={{ [saved.stageId]: saved }} scope={saved.projectId} />);
  await waitFor(() => expect(screen.queryByTestId("aidt-dashboard-confirmation-loading")).toBeNull());
  expect(screen.queryByText(/已完成|已确认 V/)).toBeNull();
  expect(screen.getByTestId(`aidt-stage-save-${saved.stageId}`)).toHaveTextContent("已保存草稿 · V1");
});

it("does not guess progress while confirmation verification is pending", () => {
  render(<AidtDashboard href={id => `/aidt/group-test?step=${id}`} completed={null} shared={{ phase: "ready", stages: { 1: stage() } }} />);
  expect(screen.getByTestId("aidt-dashboard-confirmation-loading")).toBeVisible();
  expect(screen.queryByTestId("aidt-continue-task")).toBeNull();
  expect(screen.queryByText(/已完成|已保存草稿/)).toBeNull();
});

it("does not claim completion or offer a next step when digest verification fails", async () => {
  const saved = await confirm(stage());
  const digest = vi.fn().mockRejectedValue(new Error("unavailable"));
  vi.stubGlobal("crypto", { subtle: { digest } });
  render(<Dashboard stages={{ 1: saved }} />);
  await waitFor(() => expect(digest).toHaveBeenCalledOnce());
  expect(screen.getByTestId("aidt-dashboard-confirmation-loading")).toBeVisible();
  expect(screen.queryByText(/已完成/)).toBeNull();
  expect(screen.queryByTestId("aidt-continue-task")).toBeNull();
});

it.each(["loading", "error"] as const)("never uses stale completion after a %s read", phase => {
  const reload = vi.fn();
  render(<AidtDashboard href={id => `/aidt/group-test?step=${id}`} completed={new Set([1])} shared={{ phase, stages: { 1: stage() }, error: "无权读取本组成果", reload }} />);
  expect(screen.queryByText(/已完成|已确认 V/)).toBeNull();
  expect(screen.queryByTestId("aidt-continue-task")).toBeNull();
  if (phase === "error") { fireEvent.click(screen.getByRole("button", { name: "重新读取成果" })); expect(reload).toHaveBeenCalledOnce(); }
});

function RoundAndDashboard({ initial, onSaved, entityId, failSave = false }: { initial: AidtSharedStage; onSaved: (saved: AidtSharedStage) => void; entityId?: string; failSave?: boolean }) {
  const [saved, setSaved] = React.useState(initial), [draft, setDraft] = React.useState<AidtUiDrafts[number]>(initial.content.draft);
  const stages = React.useMemo(() => ({ 1: saved }), [saved]);
  const c = { sourceStageRevisions: [], stages, canSave: true, matchesServer: saved.content.draft === draft, write: { phase: "idle" }, server: saved,
    saveCurrent: async () => { if (failSave) return; const next = { ...saved, revision: saved.revision + 1, content: { ...saved.content, draft: StageDraft.parse(draft) } }; setSaved(next); setDraft(next.content.draft); onSaved(next); },
  } as unknown as ReturnType<typeof useAidtSharedStages>;
  return <><Dashboard stages={stages} drafts={{ ...matchingDrafts(stages), 1: draft }} /><AidtRoundCompletion projectId={saved.projectId} step={AIDT_STEPS[0]} draft={entityId ? readAidtProblemEntityDraft(draft, entityId) : draft} controller={c} readOnly={false} nextHref="/aidt/group-test?step=2" onConfirm={record => setDraft(old => entityId ? updateAidtProblemEntity(old, entityId, current => ({ ...current, fields: { ...current.fields, roundCompletion: record } })) : ({ ...old, fields: { ...old.fields, roundCompletion: record } }))} /></>;
}
it("updates the card only after the actual confirmation action is saved, and restores it on remount", async () => {
  const initial = stage();
  initial.content.draft.fields = { initial: "学生命题", rewrittenTheme: "理解赶课学生如何安排午休", whyWorthStudying: "理解时间安排", problemSources: '["guess"]', sourceDetails: "暂为猜测", problemReflectionConfirmed: "true" };
  const persisted = vi.fn();
  const view = render(<RoundAndDashboard initial={initial} onSaved={persisted} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "确认本轮成果并保存" })).toBeEnabled());
  expect(screen.queryByText(/已完成/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "确认本轮成果并保存" }));
  expect(await screen.findByText("已完成 · V2")).toBeVisible();
  expect(persisted).toHaveBeenCalledOnce();
  view.unmount();
  render(<Dashboard stages={{ 1: structuredClone(persisted.mock.calls[0]![0]) }} />);
  expect(await screen.findByText("已完成 · V2")).toBeVisible();
});

it("wires the real project parent, server read and confirmation hook into dashboard completion", async () => {
  const saved = await confirm(stage());
  mocks.read.mockImplementation(async (_project, id) => ({ stage: id === 1 ? saved : null }));
  render(<ProjectAidt projectId="group-test" sub="aidt" canWrite={false} />);
  expect(await screen.findByText("已完成 · V1")).toBeVisible();
  expect(screen.getByRole("link", { name: "继续第2步" })).toHaveAttribute("href", "/aidt/group-test?step=2");
  expect(mocks.save).not.toHaveBeenCalled();
});

it("does not carry a confirmed card into another group or turn denied reads into completion", async () => {
  const saved = await confirm(stage());
  mocks.read.mockImplementation(async (_project, id) => ({ stage: id === 1 ? saved : null }));
  const view = render(<ProjectAidt projectId="group-test" sub="aidt" canWrite={false} />);
  expect(await screen.findByText("已完成 · V1")).toBeVisible();
  mocks.read.mockRejectedValue(new ApiError(403, "FORBIDDEN", {}));
  view.rerender(<ProjectAidt projectId="another-group" sub="aidt" canWrite={false} />);
  expect(screen.queryByText(/已完成/)).toBeNull();
  expect(await screen.findByTestId("aidt-dashboard-error")).toBeVisible();
  expect(screen.queryByTestId("aidt-continue-task")).toBeNull();
  expect(mocks.save).not.toHaveBeenCalled();
});

const problemA = "f2cb6fe0-e115-4ab8-a3ba-2af7b0685ac1";
const problemB = "f2cb6fe0-e115-4ab8-a3ba-2af7b0685ac2";
function problemStage() {
  const initial = stage();
  initial.content.draft = StageDraft.parse(updateAidtProblemEntity(addAidtProblem(emptyAidtUiDrafts()[1]!, problemA, "午休"), problemA, current => ({
    ...current, fields: { initial: "学生命题", rewrittenTheme: "理解赶课学生如何安排午休", whyWorthStudying: "理解时间安排", problemSources: '["guess"]', sourceDetails: "暂为猜测", problemReflectionConfirmed: "true" },
  })));
  return initial;
}
async function confirmedProblem() {
  const saved = problemStage();
  const selected = readAidtProblemEntityDraft(saved.content.draft, problemA);
  const digest = await aidtRoundDigest(aidtRoundPayload(saved.projectId, 1, selected, saved.sourceStageRevisions));
  saved.content.draft = StageDraft.parse(updateAidtProblemEntity(saved.content.draft, problemA, current => ({ ...current, fields: { ...current.fields, roundCompletion: aidtRoundConfirmation(saved.projectId, 1, digest, false) } })));
  return saved;
}

it("confirms an actual problem entity through the student action, saves the aggregate directory, and restores completion", async () => {
  const persisted = vi.fn();
  const view = render(<RoundAndDashboard initial={problemStage()} entityId={problemA} onSaved={persisted} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "确认本轮成果并保存" })).toBeEnabled());
  expect(screen.queryByText(/已完成/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "确认本轮成果并保存" }));
  expect(await screen.findByText("已完成 · V2")).toBeVisible();
  const saved = persisted.mock.calls[0]![0] as AidtSharedStage;
  expect(saved.content.draft.fields.problemHandoffEntity).toBe(problemA);
  expect(saved.content.draft.fields[`problemEntity:${problemA}`]).toBeTruthy();
  expect(saved.content.draft.fields.roundCompletion).toBe(readAidtProblemEntityDraft(saved.content.draft, problemA).fields.roundCompletion);
  view.unmount();
  render(<Dashboard stages={{ 1: structuredClone(saved) }} />);
  expect(await screen.findByText("已完成 · V2")).toBeVisible();
});

it("does not mark an entity complete if the confirmation save fails", async () => {
  const persisted = vi.fn();
  render(<RoundAndDashboard initial={problemStage()} entityId={problemA} onSaved={persisted} failSave />);
  await waitFor(() => expect(screen.getByRole("button", { name: "确认本轮成果并保存" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "确认本轮成果并保存" }));
  expect(await screen.findByRole("button", { name: "重试保存确认" })).toBeVisible();
  expect(screen.queryByText(/已完成/)).toBeNull();
  expect(persisted).not.toHaveBeenCalled();
});

it("reopens the stage when a pending candidate is added and rejects selected edits and archival", async () => {
  const saved = await confirmedProblem();
  const view = render(<Dashboard stages={{ 1: saved }} />);
  expect(await screen.findByText("已完成 · V1")).toBeVisible();
  const withPendingProblem = { ...saved, content: { ...saved.content, draft: StageDraft.parse(addAidtProblem(saved.content.draft, problemB, "另一候选")) } };
  view.rerender(<Dashboard stages={{ 1: withPendingProblem }} />);
  expect(await screen.findByText("已保存草稿 · V1")).toBeVisible();
  const local = matchingDrafts({ 1: saved });
  local[1] = updateAidtProblemEntity(local[1]!, problemA, current => ({ ...current, fields: { ...current.fields, rewrittenTheme: "修改后的研究方向" } }));
  view.rerender(<Dashboard stages={{ 1: saved }} drafts={local} />);
  expect(await screen.findByText("已确认 V1 · 有修改待确认")).toBeVisible();
  const edited = { ...saved, revision: 2, content: { ...saved.content, draft: StageDraft.parse(local[1]!) } };
  view.rerender(<Dashboard stages={{ 1: edited }} />);
  await waitFor(() => expect(screen.queryByTestId("aidt-dashboard-confirmation-loading")).toBeNull());
  expect(screen.queryByText(/已完成/)).toBeNull();
  view.rerender(<Dashboard stages={{ 1: { ...saved, content: { ...saved.content, draft: StageDraft.parse(archiveAidtProblem(saved.content.draft, problemA)) } } }} />);
  await waitFor(() => expect(screen.queryByTestId("aidt-dashboard-confirmation-loading")).toBeNull());
  expect(screen.queryByText(/已完成/)).toBeNull();
});

it("rejects unknown or unconfirmed entity selection and stale source revisions without falling back to an old global marker", async () => {
  const saved = await confirmedProblem();
  for (const changed of [
    { ...saved, sourceStageRevisions: [{ stageId: 2, revision: 9 }] },
    { ...saved, content: { ...saved.content, draft: { ...saved.content.draft, fields: { ...saved.content.draft.fields, problemHandoffEntity: problemB } } } },
  ]) {
    const view = render(<Dashboard stages={{ 1: changed }} />);
    await waitFor(() => expect(screen.queryByTestId("aidt-dashboard-confirmation-loading")).toBeNull());
    expect(screen.queryByText(/已完成/)).toBeNull();
    view.unmount();
  }
});

it("passes a saved entity confirmation through the real project parent and refuses denied re-entry", async () => {
  const saved = await confirmedProblem();
  mocks.read.mockImplementation(async (_project, id) => ({ stage: id === 1 ? saved : null }));
  const view = render(<ProjectAidt projectId="group-test" sub="aidt" canWrite={false} />);
  expect(await screen.findByText("已完成 · V1")).toBeVisible();
  mocks.read.mockRejectedValue(new ApiError(403, "FORBIDDEN", {}));
  view.rerender(<ProjectAidt projectId="other-group" sub="aidt" canWrite={false} />);
  expect(await screen.findByTestId("aidt-dashboard-error")).toBeVisible();
  expect(screen.queryByText(/已完成/)).toBeNull();
});

it("changes the selected problem only after the other entity is explicitly confirmed and saved", async () => {
  const initial = problemStage();
  initial.content.draft = StageDraft.parse(updateAidtProblemEntity(addAidtProblem(initial.content.draft, problemB, "不同方向"), problemB, () => ({ ...readAidtProblemEntityDraft(initial.content.draft, problemA), fields: { ...readAidtProblemEntityDraft(initial.content.draft, problemA).fields, rewrittenTheme: "理解闲暇学生的选择" } })));
  const persisted = vi.fn();
  const view = render(<RoundAndDashboard initial={initial} entityId={problemA} onSaved={persisted} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "确认本轮成果并保存" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "确认本轮成果并保存" }));
  expect(await screen.findByText("已保存草稿 · V2")).toBeVisible();
  view.rerender(<RoundAndDashboard initial={initial} entityId={problemB} onSaved={persisted} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "确认本轮成果并保存" })).toBeEnabled());
  expect((persisted.mock.calls[0]![0] as AidtSharedStage).content.draft.fields.problemHandoffEntity).toBe(problemA);
  fireEvent.click(screen.getByRole("button", { name: "确认本轮成果并保存" }));
  expect(await screen.findByText("已完成 · V3")).toBeVisible();
  expect((persisted.mock.calls[1]![0] as AidtSharedStage).content.draft.fields.problemHandoffEntity).toBe(problemB);
});

it("shows saved downstream work as awaiting review while the prerequisite is locked", () => {
  render(<AidtDashboard href={id => `/aidt/group-test?step=${id}`} unlocked={new Set([1])}
    completed={new Set()} shared={{ phase: "ready", stages: { 2: stage(2) } }} />);
  expect(screen.getByTestId("aidt-step-2")).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByTestId("aidt-stage-save-2")).toHaveTextContent("已保存内容待复核");
});

it("renders locked stages without navigation and opens the next card when the server unlocks it", () => {
  const href = (id: number) => `/aidt/group-test?step=${id}`;
  const shared = { phase: "ready" as const, stages: {} };
  const completed = new Set<number>();
  const view = render(<AidtDashboard href={href} unlocked={new Set([1])} shared={shared} completed={completed} />);
  expect(screen.getByRole("progressbar", { name: "七步确认进度" })).toHaveAttribute("value", "0");
  expect(screen.queryByRole("link", { name: /流程导航 · 02/ })).toBeNull();
  expect(screen.getByTestId("aidt-step-2")).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByTestId("aidt-step-2")).not.toHaveAttribute("href");
  view.rerender(<AidtDashboard href={href} unlocked={new Set([1, 2])} shared={shared} completed={completed} />);
  expect(screen.getByRole("link", { name: /流程导航 · 02/ })).toHaveAttribute("href", href(2));
  expect(screen.getByTestId("aidt-step-2")).toHaveAttribute("href", href(2));
  expect(screen.getByTestId("aidt-step-3")).toHaveAttribute("aria-disabled", "true");
});

it("keeps the current workspace mounted during a guide edit, while a new downstream route waits for its fresh check", async () => {
  const stages = { 1: stage(1), 2: stage(2), 3: stage(3) };
  const progress = { reportUnlocked: false, items: AIDT_STEPS.map(({ id }) => ({ stageId: id,
    revision: id <= 3 ? 1 : 0, confirmed: id <= 3, unlocked: id <= 4 })) };
  mocks.progress.mockResolvedValueOnce(progress).mockImplementation(() => new Promise(() => {}));
  const view = renderHook(({ key, predecessors }) => useAidtWorkshopProgress("p", "token", "identity", stages, true, predecessors, key),
    { initialProps: { key: 0, predecessors: 2 } });
  await waitFor(() => expect(view.result.current.current?.unlocked.has(3)).toBe(true));
  view.rerender({ key: 1, predecessors: 2 });
  expect(view.result.current.current).toBeNull();
  expect(view.result.current.route?.unlocked.has(3)).toBe(true);
  view.rerender({ key: 1, predecessors: 3 });
  expect(view.result.current.route).toBeNull();
});

it("retains an authorized report only across its own acknowledged revision while checking all six prerequisites", async () => {
  const heads = Object.fromEntries(AIDT_STEPS.map(({ id }) => [id, stage(id)]));
  const progress = { reportUnlocked: true, items: AIDT_STEPS.map(({ id }) => ({ stageId: id, revision: 1, confirmed: true, unlocked: true })) };
  let respond!: (result: typeof progress) => void;
  mocks.progress.mockResolvedValueOnce(progress).mockImplementation(() => new Promise(resolve => { respond = resolve; }));
  const view = renderHook(({ token, revision, previousStage, after }) => useAidtWorkshopProgress("p", token, "identity",
    { ...heads, 5: stage(5, previousStage), 6: stage(6, revision) }, true, 6, 0, { before: 1, after }),
    { initialProps: { token: "member", revision: 1, previousStage: 1, after: 2 } });
  await waitFor(() => expect(view.result.current.route?.reportUnlocked).toBe(true));
  view.rerender({ token: "member", revision: 2, previousStage: 1, after: 2 });
  expect(view.result.current.current).toBeNull();
  expect(view.result.current.route?.reportUnlocked).toBe(true);
  view.rerender({ token: "member", revision: 3, previousStage: 1, after: 2 });
  expect(view.result.current.route).toBeNull();
  view.rerender({ token: "member", revision: 2, previousStage: 2, after: 2 });
  expect(view.result.current.route).toBeNull();
  view.rerender({ token: "member", revision: 2, previousStage: 1, after: 2 });
  await act(async () => respond({ ...progress, reportUnlocked: false, items: progress.items.map(item => item.stageId === 6 ? { ...item, revision: 2, confirmed: false } : item) }));
  expect(view.result.current.route?.reportUnlocked).toBe(false);
  view.rerender({ token: "next-member", revision: 2, previousStage: 1, after: 2 });
  expect(view.result.current.route).toBeNull();
});

it("holds direct step links while stage authorization is loading and directs users back to the first unfinished step", async () => {
  mocks.search = "step=2";
  let respond!: (value: unknown) => void;
  mocks.progress.mockReturnValueOnce(new Promise(resolve => { respond = resolve; }));
  render(<ProjectAidt projectId="group-test" sub="aidt-2" canWrite />);
  expect(screen.getByTestId("aidt-stage-access")).toHaveTextContent("正在核对前序步骤");
  expect(screen.queryByTestId("aidt-native-chat")).toBeNull();
  await waitFor(() => expect(mocks.progress).toHaveBeenCalled());
  respond({ reportUnlocked: false, items: AIDT_STEPS.map(({ id }) => ({ stageId: id, revision: 0, confirmed: false, unlocked: id === 1 })) });
  expect(await screen.findByRole("link", { name: "前往第 1 步" })).toHaveAttribute("href", "/aidt/group-test?step=1");
  expect(screen.queryByTestId("aidt-native-chat")).toBeNull();
});

it("keeps review available before step one and loads only confirmed results at its own address", async () => {
  const view = render(<ProjectAidt projectId="group-test" sub="aidt" canWrite />);
  expect(screen.getByRole("link", { name: "回顾成果" })).toHaveAttribute("href", "/aidt/group-test?view=review");
  mocks.search = "view=review";
  view.rerender(<ProjectAidt projectId="group-test" sub="aidt" canWrite />);
  expect(await screen.findByText("确认步骤成果后，就能在这里回顾。")).toBeVisible();
  view.unmount();

  const first = await confirm(stage(1));
  mocks.read.mockImplementation(async (_project, id) => ({ stage: id === 1 ? first : id === 2 ? stage(2) : null }));
  render(<ProjectAidt projectId="group-test" sub="aidt" canWrite />);
  expect(await screen.findByText("第 01 步 · 已确认 · V1")).toBeVisible();
  expect(screen.getByTestId("aidt-workshop-review")).toHaveTextContent("学生提出的研究问题");
  expect(screen.queryByText(/第 02 步 · 已确认/)).toBeNull();
});
it("opens the seventh card after six confirmations and shows a saved report confirmation", () => {
  const href = (id: number) => `/aidt/group-test?step=${id}`;
  const reportHref = "/aidt/group-test?step=6&summary=1";
  const saved = stage(6);
  saved.content.summaryReport = { markdown: "# 项目报告", sourceStageRevisions: [], confirmedAtRevision: 1 };
  const shared = { phase: "ready" as const, stages: { 6: saved } };
  const view = render(<AidtDashboard href={href} reportHref={reportHref} shared={shared} completed={new Set([1, 2, 3, 4, 5])} />);
  expect(screen.queryByRole("link", { name: "打开项目报告" })).toBeNull();
  view.rerender(<AidtDashboard href={href} reportHref={reportHref} shared={shared} completed={new Set([1, 2, 3, 4, 5, 6])} />);
  expect(screen.getByRole("link", { name: "打开项目报告" })).toHaveAttribute("href", reportHref);
  expect(screen.getByTestId("aidt-step-7")).toHaveTextContent("已确认");
  view.rerender(<AidtDashboard href={href} reportHref={reportHref} shared={shared} completed={new Set([1, 2, 3, 4, 5, 6])} reportConfirmed={false} />);
  expect(screen.getByTestId("aidt-step-7")).toHaveTextContent("待确认");
  expect(screen.getByTestId("aidt-step-7")).not.toHaveTextContent("✓ 已确认");
});

it("opens the confirmed group report from review and keeps research text in its source-authorized worksheet", () => {
  const saved = stage(6);
  saved.content.summaryReport = { markdown: "# 项目报告", sourceStageRevisions: [], confirmedAtRevision: 1 };
  saved.content.draft.fields.said = "测试访谈记录中的受限原话";
  const props = { projectId: saved.projectId, stages: { 6: saved }, completed: new Set([1, 2, 3, 4, 5, 6]), retry: vi.fn() };
  const view = render(<WorkshopReview {...props} reportConfirmed />);
  expect(screen.getByRole("link", { name: "阅读小组报告" })).toHaveAttribute("href", "/aidt/group-test?step=6&tool=report&summary=1&entity=group-report");
  expect(screen.queryByText(/测试访谈记录中的受限原话/)).toBeNull();
  expect(screen.queryByRole("button", { name: "导出摘要 PDF" })).toBeNull();
  view.rerender(<WorkshopReview {...props} reportConfirmed={false} />);
  expect(screen.queryByRole("link", { name: "阅读小组报告" })).toBeNull();
});
