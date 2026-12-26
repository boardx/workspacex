import * as React from "react";
import { webcrypto } from "node:crypto";
import { AIDT_REPORT_CHAPTERS } from "@repo/contracts/aidt-workshop/report-chapters";
import { ApiError } from "@/lib/api-client";
import { aidtRoundConfirmation, aidtRoundDigest, aidtRoundPayload } from "@/features/aidt/lib/aidt-round-completion";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ProjectAidt } from "@/features/aidt/components/project-aidt";
import { AidtDashboard } from "@/features/aidt/components/project-aidt-dashboard";
import { readAidtInterviews } from "@/features/aidt/lib/aidt-interviews";
import { listAidtProblems } from "@/features/aidt/lib/aidt-problem-entities";
import type { AidtSharedStage } from "@/features/aidt/lib/live-aidt-stages";
import { aidtHref } from "@/lib/project-aidt";
const mocks = vi.hoisted(() => ({ search: "", chatMount: "fallback", list: vi.fn(), chat: vi.fn(), rec: vi.fn(), design: vi.fn(), resources: vi.fn() }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ session: { currentOrgId: "org-test", userId: "student-test", sessionToken: "token-test" } }) }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mocks.search), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/dynamic", () => ({ default: (load: () => Promise<{ default: React.ComponentType<any> }>) => {
  const Lazy = React.lazy(async () => ({ default: await load() as unknown as React.ComponentType<any> }));
  return function Dynamic(props: any) { return <React.Suspense fallback={<p>加载中</p>}><Lazy {...props} /></React.Suspense>; };
} }));
vi.mock("@/lib/live-project-resources", () => ({ listProjectResources: mocks.list }));
vi.mock("@/features/aidt/lib/live-aidt-stages", async original => ({ ...await original<typeof import("@/features/aidt/lib/live-aidt-stages")>(), listAidtStages: async () => ({ items: [] }) }));
vi.mock("@/features/aidt/components/project-aidt-chat", () => ({ ProjectAidtChat: (props: any) => { mocks.chat(props); return <div key={mocks.chatMount} data-testid="native-chat"></div>; } }));
vi.mock("@/components/rec/transcription-history", () => ({ TranscriptionHistory: (props: any) => { mocks.rec(props); return <div data-testid="native-rec" />; } }));
vi.mock("@/components/design-loop/detail-screen", () => ({ DesignDetailScreen: (props: any) => { mocks.design(props); return <div data-testid="native-design" />; } }));
vi.mock("@/features/aidt/components/aidt-design-workspace", () => ({ AidtDesignWorkspace: (props: any) => { mocks.design(props); return <div data-testid="native-design" />; } }));
vi.mock("@/components/project/project-conversations", () => ({ ProjectConversations: () => <div data-testid="readonly-conversations" /> }));
vi.mock("@/components/project/project-evidence-section", () => ({ ProjectEvidenceSection: () => <div data-testid="native-evidence" /> }));
vi.mock("@/components/project/project-resource-section", () => ({
  ProjectResourceSection: (props: any) => { mocks.resources(props); return <div data-testid="native-resources" />; },
  describeProjectResourceFailure: () => "资源加载失败",
  projectResourceHref: (_kind: string, id: string, project: string) => `/studio/board/${id}?projectId=${project}`,
}));
beforeEach(() => { vi.clearAllMocks(); mocks.search = ""; mocks.chatMount = "fallback"; mocks.list.mockResolvedValue({ items: [] }); });
describe("native AIDT project workspace", () => {
  it("shows six steps with project-safe URLs and no fictional progress", () => {
    render(<AidtDashboard href={(id) => aidtHref("p/1", id)} />);
    const steps = screen.getAllByTestId(/^aidt-step-\d+$/);
    expect(steps).toHaveLength(6);
    steps.forEach((step, index) => {
      expect(step).toHaveRole("link");
      expect(step).toHaveAttribute("href", `/aidt/p%2F1?step=${index + 1}`);
    });
    expect(screen.queryByText(/100%|已完成/)).toBeNull();
  });
  it("opens the explicit problem directory without the legacy workspace link", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENABLE_AIDT", "true");
    const stages = await import("@/features/aidt/lib/live-aidt-stages");
    const read = vi.spyOn(stages, "readAidtStage").mockResolvedValue({ stage: null });
    try {
      mocks.search = "step=1&view=problems";
      render(<ProjectAidt projectId="p1" sub="aidt-1" canWrite />);
      expect(await screen.findByTestId("aidt-problem-directory")).toBeVisible();
      expect(screen.queryByRole("link", { name: "打开早期阶段对话" })).not.toBeInTheDocument();
      expect(screen.queryByTestId("native-chat")).toBeNull();
      expect(mocks.chat).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
      vi.unstubAllEnvs();
    }
  });
  it("saves problem cards before opening them and keeps their identity across rename and deletion", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENABLE_AIDT", "true");
    const stages = await import("@/features/aidt/lib/live-aidt-stages");
    let saved: AidtSharedStage | null = null;
    const read = vi.spyOn(stages, "readAidtStage").mockImplementation(async (_, id) => ({ stage: id === 1 ? saved : null }));
    const save = vi.spyOn(stages, "saveAidtStage").mockRejectedValueOnce(new Error("offline")).mockImplementation(async input => {
      expect(input.expectedRevision).toBe(saved?.revision ?? 0);
      saved = { projectId: input.projectId, stageId: 1, revision: input.expectedRevision + 1,
        updatedBy: "student-test", updatedAt: "2026-11-21T00:00:00.000Z", content: input.content, sourceStageRevisions: [] };
      return { stage: saved, replayed: false };
    });
    try {
      mocks.search = "step=1&view=problems";
      const view = render(<ProjectAidt projectId="p1" sub="aidt-1" canWrite />);
      expect(await screen.findByRole("heading", { name: "先新建一个问题" })).toBeVisible();
      expect(screen.queryByTestId("aidt-shared-save")).toBeNull();
      fireEvent.click(screen.getByTestId("aidt-new-entity-card"));
      const input = screen.getByRole("textbox", { name: "问题名称" });
      const create = screen.getByRole("button", { name: "创建问题" });
      expect(create).toBeDisabled();
      fireEvent.change(input, { target: { value: "自习空间" } });
      fireEvent.click(create);
      expect(await screen.findByTestId("err-aidt-problem-save")).toBeVisible();
      expect(input).toHaveValue("自习空间");
      expect(screen.queryByRole("link", { name: "自习空间" })).toBeNull();
      fireEvent.click(create);
      const card = await screen.findByRole("link", { name: "自习空间" });
      await waitFor(() => expect(card).toHaveFocus());
      const href = card.getAttribute("href");
      expect(href).toMatch(/^\/aidt\/p1\?step=1&entity=/);
      expect(save.mock.calls[1]![0].operationId).toBe(save.mock.calls[0]![0].operationId);

      fireEvent.click(screen.getByRole("button", { name: "编辑问题 自习空间" }));
      expect(screen.getByRole("textbox", { name: "问题名称" })).toHaveValue("自习空间");
      fireEvent.change(screen.getByRole("textbox", { name: "问题名称" }), { target: { value: "图书馆自习空间" } });
      fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
      expect(await screen.findByRole("link", { name: "图书馆自习空间" })).toHaveAttribute("href", href);

      mocks.search = href!.split("?")[1]!;
      view.rerender(<ProjectAidt projectId="p1" sub="aidt-1" canWrite activeEntityId={new URLSearchParams(mocks.search).get("entity")!} />);
      expect(await screen.findByRole("heading", { name: "图书馆自习空间" }, { timeout: 5000 })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "返回问题列表" })).toHaveAttribute("href", "/aidt/p1?step=1&view=problems");
      mocks.search = "step=1&view=problems";
      view.rerender(<ProjectAidt projectId="p1" sub="aidt-1" canWrite />);
      fireEvent.click(screen.getByRole("button", { name: "删除问题 图书馆自习空间" }));
      fireEvent.click(screen.getByRole("button", { name: "取消" }));
      expect(screen.getByRole("link", { name: "图书馆自习空间" })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "删除问题 图书馆自习空间" }));
      fireEvent.click(screen.getByRole("button", { name: "确认删除" }));
      expect(await screen.findByRole("heading", { name: "先新建一个问题" })).toBeVisible();
      const archived = listAidtProblems(save.mock.calls[3]![0].content.draft);
      expect(archived).toEqual([{ id: new URLSearchParams(href!.split("?")[1]).get("entity"), title: "图书馆自习空间", archived: true }]);

      view.unmount();
      render(<ProjectAidt projectId="p1" sub="aidt-1" canWrite={false} />);
      expect(await screen.findByRole("heading", { name: "暂无问题" })).toBeVisible();
      expect(screen.queryByTestId("aidt-new-entity-card")).toBeNull();
    } finally { read.mockRestore(); save.mockRestore(); vi.unstubAllEnvs(); }
  });
  it.each([
    { topicRevision: 22, race: false, pinned: true },
    { topicRevision: 22, race: true, pinned: false },
    { topicRevision: 19, race: true, pinned: true },
  ])("creates an interview for V$topicRevision on an old directory (race=$race, pinned=$pinned)", async ({ topicRevision, race, pinned }) => {
    vi.stubEnv("NEXT_PUBLIC_ENABLE_AIDT", "true");
    vi.stubGlobal("crypto", webcrypto);
    const stages = await import("@/features/aidt/lib/live-aidt-stages");
    const problemId = "0775e7c4-a367-49ec-a882-1c6e25ae7461";
    const oldId = "5f9bee46-bfe2-40a0-b149-f732143f8fff";
    const metadata = { projectId: "p1", updatedBy: "student-test", updatedAt: "2026-11-21T00:00:00.000Z" };
    async function problem(revision: number): Promise<AidtSharedStage> {
      const fields = { rewrittenTheme: `第 ${revision} 版研究问题` };
      const draft = { fields, ideas: [], selectedIdeaId: "" };
      const digest = await aidtRoundDigest(aidtRoundPayload("p1", 1, draft, []));
      return { ...metadata, stageId: 1, revision, sourceStageRevisions: [], content: { schemaVersion: 1, draft: { ...draft, fields: {
        problemHandoffEntity: problemId, ["problemEntity:" + problemId]: JSON.stringify({ id: problemId, archived: false }),
        ["problemDraft:" + problemId]: JSON.stringify({ ...fields, roundCompletion: aidtRoundConfirmation("p1", 1, digest) }),
      } } } };
    }
    let head = await problem(22);
    const historical = await problem(19);
    const oldRecord = JSON.stringify({ version: 1, id: oldId, code: "U01", displayName: "小林", topicRevision: 15, topic: "旧版问题",
      goal: "", original: "", adopted: "", guideConfirmed: false, consent: null });
    const directory: AidtSharedStage = { ...metadata, stageId: 2, revision: 6, sourceStageRevisions: [{ stageId: 1, revision: 15 }],
      content: { schemaVersion: 1, draft: { fields: { ["interviewRecord:" + oldId]: oldRecord }, ideas: [], selectedIdeaId: "" } } };
    const read = vi.spyOn(stages, "readAidtStage").mockImplementation(async (_, id) => ({ stage: id === 1 ? head : id === 2 ? directory : null }));
    const history = vi.spyOn(stages, "listAidtStageHistory").mockResolvedValue({ items: [historical], nextBeforeRevision: null });
    const save = vi.spyOn(stages, "saveAidtStage").mockImplementation(async input => ({ stage: {
      ...directory, revision: 7, sourceStageRevisions: input.sourceStageRevisions, content: input.content,
    }, replayed: false }));
    try {
      mocks.search = pinned ? `step=2&problemEntity=${problemId}&problemRevision=${topicRevision}&view=directory` : "step=2&view=directory";
      render(<ProjectAidt projectId="p1" sub="aidt-2" canWrite />);
      const create = await screen.findByTestId("aidt-new-entity-card");
      await waitFor(() => expect(create).toBeEnabled());
      fireEvent.click(create);
      expect(screen.getByText(`第 1 步 V${topicRevision} · 第 ${topicRevision} 版研究问题`)).toBeVisible();
      fireEvent.change(screen.getByLabelText("受访者姓名或化名"), { target: { value: "小谢" } });
      fireEvent.change(screen.getByTestId("interview-tag-input"), { target: { value: "调研" } });
      const acceptedTopic = race && !pinned ? 23 : topicRevision;
      if (race) {
        head = await problem(23);
        save.mockRejectedValueOnce(new ApiError(409, "AIDT_STAGE_SOURCE_STALE", {}));
        fireEvent.click(screen.getByRole("button", { name: "创建访谈" }));
        const editor = within(screen.getByRole("dialog"));
        expect(await editor.findByRole("alert")).toHaveTextContent("第 1 步已更新到 V23");
        expect(await editor.findByText(`第 1 步 V${acceptedTopic} · 第 ${acceptedTopic} 版研究问题`)).toBeVisible();
        expect(editor.getByLabelText("受访者姓名或化名")).toHaveValue("小谢");
        expect(editor.getByTestId("interview-tag-input")).toHaveValue("调研");
        expect(save).toHaveBeenCalledTimes(1);
      }
      fireEvent.click(screen.getByRole("button", { name: "创建访谈" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(save).toHaveBeenCalledTimes(race ? 2 : 1);
      const [request] = save.mock.calls.at(-1)!;
      expect(request.expectedRevision).toBe(directory.revision);
      expect(request.sourceStageRevisions).toEqual([{ stageId: 1, revision: head.revision }]);
      expect(request.content.draft.fields["interviewRecord:" + oldId]).toBe(oldRecord);
      expect(readAidtInterviews(request.content.draft.fields)).toEqual(expect.arrayContaining([expect.objectContaining({
        code: "U02", displayName: "小谢", problemEntityId: problemId, tags: ["调研"], topicRevision: acceptedTopic, topic: `第 ${acceptedTopic} 版研究问题`,
      })]));
    } finally { read.mockRestore(); history.mockRestore(); save.mockRestore(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); }
  });
  it("automatically saves a renamed interview without saving again at the stage level", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENABLE_AIDT", "true");
    const stages = await import("@/features/aidt/lib/live-aidt-stages");
    const id = "1759ccdf-7523-4372-b86f-ea093212b169";
    let saved: AidtSharedStage = { projectId: "p1", stageId: 2, revision: 4, updatedBy: "student-test",
      updatedAt: "2026-11-21T00:00:00.000Z", sourceStageRevisions: [], content: { schemaVersion: 1, draft: {
        fields: { [`interviewRecord:${id}`]: JSON.stringify({
          version: 1, id, code: "U01", displayName: "原名", tags: ["校园"], topicRevision: null, topic: "",
          goal: "", original: "", adopted: "", guideConfirmed: false, consent: null,
        }) }, ideas: [], selectedIdeaId: "",
      } },
    };
    const read = vi.spyOn(stages, "readAidtStage").mockImplementation(async (_, stageId) => ({ stage: stageId === 2 ? saved : null }));
    const save = vi.spyOn(stages, "saveAidtStage").mockImplementation(async input => {
      expect(input.expectedRevision).toBe(4);
      saved = { ...saved, content: input.content, revision: 5 };
      return { stage: saved, replayed: false };
    });
    try {
      mocks.search = "step=2&view=directory";
      const view = render(<ProjectAidt projectId="p1" sub="aidt-2" canWrite />);
      expect(await screen.findByText("原名")).toBeVisible();
      expect(screen.queryByTestId("aidt-shared-save")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "改名与标签" }));
      fireEvent.change(screen.getByRole("textbox", { name: "受访者姓名或化名" }), { target: { value: "新化名" } });
      fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
      await waitFor(() => expect(saved.revision).toBe(5));
      view.unmount();
      render(<ProjectAidt projectId="p1" sub="aidt-2" canWrite />);
      expect(await screen.findByText("新化名")).toBeVisible();
      expect(save).toHaveBeenCalledTimes(1);
      expect(readAidtInterviews(save.mock.calls[0]![0].content.draft.fields)).toEqual([expect.objectContaining({
        id, displayName: "新化名", tags: ["校园"], guideConfirmed: false,
      })]);
    } finally { read.mockRestore(); save.mockRestore(); vi.unstubAllEnvs(); }
  });
  it.each([true, false])("opens the first-party legacy report link with its saved manuscript (canWrite=%s)", async canWrite => {
    const stages = await import("@/features/aidt/lib/live-aidt-stages");
    const markdown = "# 已有小组研究报告\nQA人工修订正文，不得被目录或重新整理替换。";
    const read = vi.spyOn(stages, "readAidtStage").mockImplementation(async (_projectId, stageId) => ({ stage: stageId === 6 ? {
      projectId: "p1", stageId: 6, revision: 4, updatedBy: "student-test", updatedAt: "2026-11-21T00:00:00.000Z", sourceStageRevisions: [],
      content: { schemaVersion: 1, draft: { fields: {}, ideas: [], selectedIdeaId: "" }, summaryReport: { markdown, sourceStageRevisions: [] } },
    } : null }));
    const save = vi.spyOn(stages, "saveAidtStage");
    try {
      mocks.search = "step=6&tool=report";
      render(<ProjectAidt projectId="p1" sub="aidt-6" canWrite={canWrite} />);
      const editor = await screen.findByLabelText("小组报告草稿");
      await waitFor(() => expect(editor).toHaveValue(markdown));
      expect(screen.getByTestId("aidt-report-save-state")).toHaveTextContent("小组报告已保存 · 待确认");
      expect(screen.queryByTestId("aidt-step-entity-directory")).toBeNull();
      if (canWrite) {
        expect(editor).toBeEnabled();
        expect(mocks.chat).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: "p1", step: expect.objectContaining({ id: 6 }), purpose: undefined }));
      } else {
        expect(editor).toBeDisabled();
        expect(screen.getByTestId("aidt-report-save")).toBeDisabled();
        expect(mocks.chat).not.toHaveBeenCalled();
      }
      fireEvent.click(screen.getByRole("button", { name: "阅读预览" }));
      expect(screen.getByRole("article", { name: "小组报告阅读预览" })).toHaveTextContent("QA人工修订正文");
      expect(save).not.toHaveBeenCalled();
    } finally { read.mockRestore(); save.mockRestore(); }
  });
  it.each(["resolved", "failed"])("preserves actual project report review when a delayed Chat host remounts (%s)", async host => {
    const stages = await import("@/features/aidt/lib/live-aidt-stages");
    const markdown = "# 服务器已保存正文\n本次仍未开展真实测试。";
    const sources = [{ stageId: 1 as const, revision: 1 }];
    const stage6 = { projectId: "p1", stageId: 6 as const, revision: 1, updatedBy: "student-test", updatedAt: "2026-11-21T00:00:00.000Z", sourceStageRevisions: [],
      content: { schemaVersion: 1 as const, draft: { fields: {}, ideas: [], selectedIdeaId: "" }, summaryReport: { markdown, sourceStageRevisions: sources } } };
    const stage1 = { ...stage6, stageId: 1 as const, content: { schemaVersion: 1 as const, draft: { fields: { initial: "已保存的问题来源" }, ideas: [], selectedIdeaId: "" } } };
    const read = vi.spyOn(stages, "readAidtStage").mockImplementation(async (_project, stageId) => ({ stage: stageId === 6 ? stage6 : stageId === 1 ? stage1 : null }));
    const save = vi.spyOn(stages, "saveAidtStage").mockImplementation(async input => ({ stage: { ...stage6, revision: 2, content: input.content, sourceStageRevisions: input.sourceStageRevisions }, replayed: false }));
    try {
      mocks.search = "step=6&tool=report";
      const page = render(<ProjectAidt projectId="p1" sub="aidt-6" canWrite />);
      await waitFor(() => expect(screen.getByLabelText("小组报告草稿")).toHaveValue(markdown));
      await waitFor(() => expect(screen.getByTestId("aidt-report-save-state")).toHaveTextContent("小组报告已保存 · 待确认"));
      fireEvent.click(screen.getByRole("button", { name: "阅读预览" }));
      fireEvent.click(screen.getByRole("button", { name: "确认审阅此版本" }));
      const previous = screen.getByRole("button", { name: "确认小组报告" });
      expect(save).not.toHaveBeenCalled();
      mocks.chatMount = host;
      page.rerender(<ProjectAidt projectId="p1" sub="aidt-6" canWrite />);
      const current = screen.getByRole("button", { name: "确认小组报告" });
      expect(current).toBe(previous);
      expect(screen.getByRole("article", { name: "小组报告阅读预览" })).toHaveTextContent("本次仍未开展真实测试");
      fireEvent.click(current);
      await waitFor(() => expect(screen.getByTestId("aidt-report-save-state")).toHaveTextContent("小组报告已确认 · V2"));
      expect(save).toHaveBeenCalledOnce();
      expect(save.mock.calls[0]![0]).toMatchObject({ projectId: "p1", stageId: 6, expectedRevision: 1,
        content: { summaryReport: { markdown, sourceStageRevisions: sources, confirmedAtRevision: 2 } } });
    } finally { read.mockRestore(); save.mockRestore(); }
  });
  it("follows the existing visible preview-report link into the report instead of the test directory", async () => {
    const stages = await import("@/features/aidt/lib/live-aidt-stages");
    const read = vi.spyOn(stages, "readAidtStage").mockResolvedValue({ stage: null });
    const original = window.location.href;
    try {
      mocks.search = "step=6&tool=outcome&history=1";
      window.history.replaceState(null, "", `/aidt/p1?${mocks.search}`);
      const view = render(<ProjectAidt projectId="p1" sub="aidt-6" canWrite />);
      const link = await screen.findByRole("link", { name: "预览小组报告" });
      expect(link).toHaveAttribute("href", "/aidt/p1?step=6&tool=report");
      fireEvent.click(link);
      expect(window.location.pathname + window.location.search).toBe("/aidt/p1?step=6&tool=report");
      mocks.search = window.location.search.slice(1);
      view.rerender(<ProjectAidt projectId="p1" sub="aidt-6" canWrite />);
      expect(await screen.findByTestId("aidt-report-preview")).toBeVisible();
      expect(screen.getByLabelText("小组报告草稿")).toBeEnabled();
      expect(screen.queryByTestId("aidt-step-entity-directory")).toBeNull();
    } finally { read.mockRestore(); window.history.replaceState(null, "", original); }
  });
  it.each([
    [1, "step=1&tool=outcome"], [1, "step=1&tool=chat"],
    [2, "step=2"], [3, "step=3"], [4, "step=4"], [5, "step=5"],
    [6, "step=6"], [6, "step=6&tool=outcome"], [6, "step=6&summary=1"],
  ])("retains the intended entity directory for stage %s query %s", async (stageId, query) => {
    const stages = await import("@/features/aidt/lib/live-aidt-stages");
    const read = vi.spyOn(stages, "readAidtStage").mockResolvedValue({ stage: null });
    try {
      mocks.search = String(query) + (stageId === 1 ? "&view=problems" : "&view=directory");
      render(<ProjectAidt projectId="p1" sub={`aidt-${stageId}`} canWrite />);
      expect(await screen.findByTestId("aidt-step-entity-directory")).toBeVisible();
      expect(screen.queryByRole("complementary", { name: "本步产物" })).toBeNull();
      expect(screen.queryByTestId("aidt-report-preview")).toBeNull();
      expect(screen.queryByTestId("native-chat")).toBeNull();
      if (String(query).includes("summary=1")) expect(await screen.findByRole("link", { name: "打开小组研究报告" })).toHaveAttribute("href", "/aidt/p1?step=6&summary=1&entity=group-report");
    } finally { read.mockRestore(); }
  });
  it("resumes the group report from the Step 7 workshop link", async () => {
    const stages = await import("@/features/aidt/lib/live-aidt-stages");
    const summaries = [1, 2, 3, 4, 5, 6].map(stageId => ({
      stageId: stageId as 1 | 2 | 3 | 4 | 5 | 6,
      revision: 1,
      updatedBy: "student-test",
      updatedAt: "2026-11-30T00:00:00.000Z",
      confirmed: true,
      unlocked: true,
    }));
    const list = vi.spyOn(stages, "listAidtStages").mockResolvedValue({ items: summaries, reportUnlocked: true });
    const read = vi.spyOn(stages, "readAidtStage").mockImplementation(async (_projectId, stageId) => ({
      stage: { ...summaries[stageId - 1]!, projectId: "p1", sourceStageRevisions: [], content: { schemaVersion: 1, draft: { fields: {}, ideas: [], selectedIdeaId: "" } } },
    }));
    try {
      mocks.search = "step=6&tool=report&summary=1";
      render(<ProjectAidt projectId="p1" sub="aidt-6" canWrite />);
      await waitFor(() => expect(new URLSearchParams(window.location.search).get("entity")).toBe("group-report"));
      expect(screen.queryByTestId("aidt-report-preview")).toBeNull();
      expect(screen.queryByRole("complementary", { name: "本步产物" })).toBeNull();
    } finally {
      read.mockRestore();
      list.mockRestore();
    }
  });
  it("keeps the open card in native tools when its output is toggled", async () => {
    const id = "1759ccdf-7523-4372-b86f-ea093212b169";
    mocks.search = `step=1&history=1&entity=${id}`;
    render(<ProjectAidt projectId="p1" sub="aidt-1" canWrite activeEntityId={id} />);
    await screen.findByTestId("native-chat");
    const target = new URL(mocks.chat.mock.lastCall![0].taskHref, "https://example.test");
    expect(target.searchParams.get("entity")).toBe(id);
    expect(target.searchParams.get("history")).toBe("1");
    expect(target.searchParams.get("tool")).toBe("outcome");
  });
  it("passes the actual project, step and current thread into canonical Chat v2", async () => {
    mocks.search = "thread=t1&history=1";
    render(<ProjectAidt projectId="p1" sub="aidt-3" canWrite />);
    await screen.findByTestId("native-chat");
    expect(mocks.chat).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: "p1", thread: "t1", step: expect.objectContaining({ id: 3 }) }));
    const link = screen.getByTestId("aidt-stage-desktop-4");
    expect(link.getAttribute("href")).not.toContain("thread=");
  });
  it("reuses the recorder only for an explicit writable recording selection", async () => {
    mocks.search = "tool=record&history=1";
    const { rerender } = render(<ProjectAidt projectId="p1" sub="aidt-2" canWrite />);
    await screen.findByTestId("native-rec");
    expect(mocks.rec).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p1", uiState: "default" }));
    await screen.findByTestId("native-chat");
    expect(screen.getByTestId("aidt-tool-panel")).toBeVisible();
    expect(screen.getByTestId("native-rec").closest("[data-aidt-artifact-stage]")).toBeNull();
    rerender(<ProjectAidt projectId="p1" sub="aidt-2" canWrite={false} />);
    expect(screen.queryByTestId("native-rec")).toBeNull();
    expect(screen.getByTestId("aidt-readonly")).toBeVisible();
    expect(screen.getByTestId("native-resources")).toBeVisible();
  });
  it("a failed resource read is an error, never empty or an editable design", async () => {
    mocks.search = "tool=design&resource=d1&history=1";
    mocks.list.mockRejectedValue(new Error("offline"));
    render(<ProjectAidt projectId="p1" sub="aidt-5" canWrite />);
    expect(await screen.findByTestId("aidt-resource-error")).toHaveTextContent("资源加载失败");
    expect(mocks.design).not.toHaveBeenCalled();
  });
  it("checks project association before opening the real design, and rejects foreign resources", async () => {
    mocks.search = "tool=design&resource=d1&history=1";
    const { rerender } = render(<ProjectAidt projectId="p1" sub="aidt-6" canWrite />);
    expect(await screen.findByText(/该资源未关联当前项目/)).toBeVisible();
    mocks.list.mockResolvedValue({ items: [{ id: "d1", kind: "design" }] });
    rerender(<ProjectAidt projectId="p2" sub="aidt-6" canWrite />);
    await screen.findByTestId("native-design");
    expect(mocks.list).toHaveBeenLastCalledWith("p2");
    expect(mocks.design).toHaveBeenCalledWith(expect.objectContaining({ projectId: "d1", teachingProjectId: "p2", stageId: 6, sessionToken: "token-test" }));
  });
  it("retains step and thread when opening a Board, and opens saved transcripts in place", async () => {
    mocks.search = "tool=whiteboard&thread=t1&history=1";
    render(<ProjectAidt projectId="p1" sub="aidt-3" canWrite />);
    await screen.findByTestId("native-resources");
    const props = mocks.resources.mock.calls.at(-1)![0];
    const board = new URL(props.resourceHref("whiteboard", "b1"), "https://local");
    expect(board.searchParams.get("aidtStep")).toBe("3");
    expect(board.searchParams.get("aidtThread")).toBe("t1");
    expect(props.resourceHref("personal_transcription", "s1")).toContain("resource=s1");
  });
  it("does not mount mutating native tools for an archived or non-writing view", async () => {
    mocks.search = "tool=chat&history=1";
    render(<ProjectAidt projectId="p1" sub="aidt-1" canWrite={false} />);
    await waitFor(() => expect(screen.getByTestId("readonly-conversations")).toBeVisible());
    expect(mocks.chat).not.toHaveBeenCalled();
    expect(mocks.rec).not.toHaveBeenCalled();
  });
});

it("keeps the Chat focused on one problem with a link to project overview", async () => {
  mocks.search = "tool=chat&history=1";
  render(<ProjectAidt projectId="p1" sub="aidt-1" canWrite />);
  await screen.findByTestId("native-chat");
  expect(screen.queryByRole("navigation", { name: "设计思维步骤" })).toBeNull();
  expect(screen.getByRole("link", { name: "项目总览" })).toHaveAttribute("href", "/aidt/p1");
  expect(screen.queryByRole("link", { name: "返回本步对话" })).toBeNull();
});

it("keeps the dashboard focused on six steps without the self-review accordion", () => {
  render(<AidtDashboard href={(id) => aidtHref("p1", id)} />);
  expect(screen.queryByTestId("aidt-self-review")).toBeNull();
  expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(6);
  expect(screen.queryByRole("checkbox")).toBeNull();
});
it("lets people choose an iteration destination within the same group", async () => {
  mocks.search = "history=1";
  render(<ProjectAidt projectId="group-a" sub="aidt-6" canWrite />);
  await screen.findByTestId("native-chat");
  const link = screen.getByTestId("aidt-stage-desktop-2");
  expect(link).toHaveAttribute("href", "/aidt/group-a?step=2&history=1");
});

it("keeps first-step output read-only across tools and projects", async () => {
  mocks.search = "tool=outcome&history=1";
  const view = render(<ProjectAidt projectId="group-a" sub="aidt-1" canWrite />);
  await screen.findByTestId("aidt-stage-output");
  expect(screen.queryByLabelText("初始问题")).toBeNull();
  view.rerender(<ProjectAidt projectId="group-b" sub="aidt-1" canWrite />);
  expect(screen.getByTestId("aidt-stage-output").querySelector("input,textarea")).toBeNull();
});
it("the student UI does not surface simulated interviews or deep research as first-edition study evidence", async () => {
  mocks.search = "tool=itv&history=1";
  render(<ProjectAidt projectId="p1" sub="aidt-2" canWrite />);
  await screen.findByTestId("native-chat");
  expect(screen.queryByRole("link", { name: "AI 模拟访谈" })).toBeNull();
  expect(mocks.resources).not.toHaveBeenCalled();
});
it("uses one closed native Inspector host instead of a second assistant or tool wall", async () => {
  mocks.search = "history=1";
  render(<ProjectAidt projectId="p1" sub="aidt-1" canWrite />); await screen.findByTestId("native-chat");
  expect(screen.getByTestId("aidt-assistant-panel")).toBeVisible();
  expect(screen.queryByRole("button", { name: "AI 引导师" })).toBeNull();
  expect(screen.queryByTestId("aidt-shared-stage")).toBeNull();
  expect(screen.getByTestId("aidt-tools")).toBeVisible();
  expect(document.getElementById("aidt-artifact-shelf")).toBeNull();
  expect(document.querySelector("[data-aidt-artifact-stage]")).toBeNull();
});
it("keeps the same Chat mounted while outcomes open and close in its native host panel", async () => {
  mocks.search = "history=1";
  const view = render(<ProjectAidt projectId="p1" sub="aidt-1" canWrite />);
  const chat = await screen.findByTestId("native-chat");
  mocks.search = "tool=outcome&history=1"; view.rerender(<ProjectAidt projectId="p1" sub="aidt-1" canWrite />);
  await screen.findByTestId("aidt-stage-output");
  expect(screen.getByTestId("native-chat")).toBe(chat);
  expect(screen.getByTestId("aidt-tools")).toHaveTextContent("更多工具");
  expect(screen.queryByTestId("aidt-personal-checkpoints")).toBeNull();
  mocks.search = "history=1"; view.rerender(<ProjectAidt projectId="p1" sub="aidt-1" canWrite />);
  expect(screen.getByTestId("native-chat")).toBe(chat);
  expect(screen.queryByTestId("aidt-stage-output")).toBeNull();
});

it("keeps failed shared reads visible and actionable on Chat without restoring the full save toolbar", async () => {
  vi.stubEnv("NEXT_PUBLIC_ENABLE_AIDT", "true"); const client = await import("@/features/aidt/lib/live-aidt-stages"); const read = vi.spyOn(client, "readAidtStage").mockRejectedValue(new Error("offline"));
  try {
    mocks.search = "thread=real-thread&history=1"; render(<ProjectAidt projectId="p1" sub="aidt-1" canWrite />); const alert = await screen.findByTestId("aidt-shared-chat-alert"); expect(alert).toHaveAttribute("role", "alert"); expect(alert).toHaveTextContent("读取失败"); expect(screen.getByRole("link", { name: "进入成果核对" })).toHaveAttribute("href", "/aidt/p1?step=1&tool=outcome&thread=real-thread&history=1"); expect(screen.queryByTestId("aidt-shared-stage")).toBeNull(); expect(screen.getByRole("button", { name: "重试读取" })).toBeVisible();
  } finally { read.mockRestore(); vi.unstubAllEnvs(); }
});
it("keeps the saved learning round across tools and native resources but clears it on manual stage changes", async () => {
  mocks.search = "tool=whiteboard&thread=t1&returnRevision=3&history=1";
  render(<ProjectAidt projectId="p1" sub="aidt-3" canWrite />);
  await screen.findByTestId("native-resources");
  const props = mocks.resources.mock.calls.at(-1)![0];
  for (const value of [props.resourceHref("whiteboard", "b1"), props.transformCreateHref("/studio/board/new?projectId=p1")]) {
    const target = new URL(value, "https://workspace.invalid");
    expect(target.searchParams.get("aidtReturnRevision")).toBe("3");
    expect(target.searchParams.get("aidtStep")).toBe("3");
  }
  expect(new URL(props.resourceHref("personal_transcription", "s1"), "https://workspace.invalid").searchParams.get("returnRevision")).toBe("3");
  expect(mocks.chat.mock.calls.at(-1)![0].returnRevision).toBe("3");
  await waitFor(() => expect(mocks.chat).toHaveBeenLastCalledWith(expect.objectContaining({ returnRevision: "3" })));
  expect(screen.getByTestId("aidt-stage-desktop-4").getAttribute("href")).not.toContain("returnRevision");
});

it("starts with conversation space instead of a workflow wall or a second reference drawer", async () => {
  mocks.search = "history=1";
  render(<ProjectAidt projectId="p1" sub="aidt-1" canWrite />); await screen.findByTestId("native-chat");
  expect(screen.queryByText("本步目标与学习提示")).toBeNull();
  expect(screen.queryByLabelText("当前学习任务")).toBeNull();
  expect(document.getElementById("aidt-artifact-shelf")).toBeNull();
  expect(screen.queryByTestId("aidt-tool-panel")).toBeNull();
  expect(document.querySelector("[data-aidt-artifact-stage]")).toBeNull();
});

it("closes the native tools menu when workspace navigation commits before the menu's bubble handler", async () => {
  const original = window.location.href;
  window.history.replaceState(null, "", "/aidt/p1?step=1&tool=outcome&thread=t1&history=1");
  mocks.search = "step=1&tool=outcome&thread=t1&history=1";
  try {
    render(<ProjectAidt projectId="p1" sub="aidt-1" canWrite />);
    const chat = await screen.findByTestId("native-chat");
    fireEvent.pointerDown(screen.getByTestId("aidt-tools"), { button: 0, ctrlKey: false });
    const board = await screen.findByRole("menuitem", { name: "白板" });
    fireEvent.click(board);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(new URL(window.location.href).searchParams.get("tool")).toBe("whiteboard");
    expect(new URL(window.location.href).searchParams.get("thread")).toBe("t1");
    expect(new URL(window.location.href).searchParams.get("history")).toBe("1");
    expect(screen.getByTestId("native-chat")).toBe(chat);
  } finally { window.history.replaceState(null, "", original); }
});


it("reads the stored workshop problem without teaching or save controls in the inspector", async () => {
  vi.stubEnv("NEXT_PUBLIC_ENABLE_AIDT", "true");
  const stages = await import("@/features/aidt/lib/live-aidt-stages");
  const read = vi.spyOn(stages, "readAidtStage").mockResolvedValue({ stage: null });
  try {
    mocks.search = "tool=outcome&history=1";
    render(<ProjectAidt projectId="p1" sub="aidt-1" canWrite />);
    await screen.findByTestId("native-chat");
    expect(screen.getByTestId("aidt-stage-output").querySelector("input,textarea")).toBeNull();
    expect(screen.queryByTestId("aidt-shared-save")).toBeNull();
    expect(screen.queryByRole("button", { name: "确认本轮成果并保存" })).toBeNull();
    expect(screen.queryByRole("button", { name: "用 AI 追问" })).toBeNull();
  } finally { read.mockRestore(); vi.unstubAllEnvs(); }
});

it.each([1, 2, 3, 4, 5, 6, 7] as const)("mounts only the saved formal output on the right of the stage %i conversation", async step => {
  const entityId = step === 7 ? "group-report" : "1759ccdf-7523-4372-b86f-ea093212b169";
  const stageId = step === 7 ? 6 : step;
  const stages = await import("@/features/aidt/lib/live-aidt-stages");
  const artifacts = await import("@/features/aidt/components/aidt-card-artifact");
  const confirmation = await import("@/features/aidt/lib/aidt-guide-artifact");
  const stage: AidtSharedStage = { projectId: "p1", stageId, revision: 3, updatedBy: "student-test",
    updatedAt: "2026-11-30T00:00:00.000Z", sourceStageRevisions: [], content: { schemaVersion: 1,
      draft: { fields: {}, ideas: [], selectedIdeaId: "" } } };
  const saved = vi.spyOn(stages, "readAidtStage").mockImplementation(async (_, id) => ({ stage: id === stageId ? stage : null }));
  const verified = vi.spyOn(confirmation, "hasAidtGuideArtifact").mockResolvedValue(false);
  const output = vi.spyOn(artifacts, "AidtCardArtifact").mockImplementation(props => <article>已确认 V{props.stage.revision}</article>);
  mocks.search = `step=${stageId}&entity=${entityId}&tool=chat${step === 7 ? "&summary=1" : ""}`;
  try {
    render(<ProjectAidt projectId="p1" sub={`aidt-${stageId}`} canWrite activeEntityId={entityId} />);
    await screen.findByTestId("native-chat");
    await waitFor(() => expect(verified.mock.calls.some(([row, number, id]) => row.revision === 3 && number === step && id === entityId)).toBe(true));
    expect(document.querySelector("[data-aidt-artifact-stage]")).toBeNull();
    expect(screen.queryByRole("button", { name: /查看.*产物/ })).toBeNull();
    expect(output).not.toHaveBeenCalled();
    verified.mockResolvedValue(true);
    const revised = { ...stage, revision: 4 };
    saved.mockImplementation(async (_, id) => ({ stage: id === stageId ? revised : null }));
    act(() => { window.dispatchEvent(new Event("focus")); });
    const product = await screen.findByText("已确认 V4");
    const panel = product.closest("aside");
    expect(panel).toHaveAttribute("data-aidt-artifact-stage", String(step));
    expect(panel?.querySelector("nav,input,select,textarea,[role=tab],button")).toBeNull();
    expect(output.mock.lastCall?.[0]).toMatchObject({ entityId, step, stage: { revision: 4, projectId: "p1" } });
  } finally { saved.mockRestore(); verified.mockRestore(); output.mockRestore(); }
});

it("renders the authorized six-chapter report in the mounted workshop sidebar only while its sources are current", async () => {
  const live = await import("@/features/aidt/lib/live-aidt-stages");
  const edits = await import("@/features/aidt/lib/aidt-output-edits");
  const stages: Record<number, AidtSharedStage> = {};
  for (const [index, revision] of [6, 10, 13, 16, 9, 36].entries()) {
    const stageId = index + 1;
    stages[stageId] = { projectId: "p1", stageId, revision, sourceStageRevisions: [], updatedBy: "student-test",
      updatedAt: "2026-12-02T08:00:00Z", content: { schemaVersion: 1, draft: { fields: {}, ideas: [], selectedIdeaId: "" } } };
  }
  const entityId = "group-report", source = stages[6]!;
  const report = { confirmedAtRevision: 38, sourceStageRevisions: Object.values(stages).map(({ stageId, revision }) => ({ stageId, revision })),
    markdown: AIDT_REPORT_CHAPTERS.map(name => "## " + name + "\n\n学生确认的" + name).join("\n\n") };
  stages[6] = { ...source, revision: 38, content: { ...source.content, reports: { [entityId]: report } } };
  const progress = vi.spyOn(live, "listAidtStages").mockImplementation(async () => ({
    items: Object.values(stages).map(({ stageId, revision, updatedBy, updatedAt }) => ({ stageId, revision, updatedBy, updatedAt, confirmed: true, unlocked: true })),
    reportUnlocked: true,
  }));
  const heads = vi.spyOn(live, "readAidtStage").mockImplementation(async (_, id) => ({ stage: stages[id] ?? null }));
  const history = vi.spyOn(live, "readAidtStageRevision").mockImplementation(async (_, id, rev) => id === 6 && rev === 36 ? source : null);
  const output = vi.spyOn(edits, "readAidtOutputEdits").mockResolvedValue({ revision: 0, fields: {} });
  try {
    mocks.search = "step=6&summary=1&entity=group-report&tool=chat";
    render(<ProjectAidt projectId="p1" sub="aidt-6" activeEntityId={entityId} canWrite />);
    const article = await screen.findByRole("article", { name: "报告正文" });
    expect(article.closest("aside")).toHaveAttribute("data-aidt-artifact-stage", "7");
    expect(article).toHaveAttribute("data-aidt-sheet", "7-1");
    for (const chapter of AIDT_REPORT_CHAPTERS) expect(within(article).getByRole("heading", { name: chapter })).toBeVisible();
    expect(output).toHaveBeenCalledWith({ projectId: "p1", stageId: 6, sourceRevision: 38, entityId, templateId: "7-1" }, "token-test", expect.any(AbortSignal));
    const count = output.mock.calls.length;
    const historyChecks = history.mock.calls.length;
    stages[6] = { ...stages[6]!, revision: 39, content: { ...stages[6]!.content,
      draft: { ...source.content.draft, fields: { reflection: "已变化的第六步研究结果" } } } };
    act(() => { window.dispatchEvent(new Event("focus")); });
    await waitFor(() => expect(history.mock.calls.length).toBeGreaterThan(historyChecks));
    await waitFor(() => expect(screen.queryByRole("article", { name: "报告正文" })).toBeNull());
    await screen.findByTestId("native-chat");
    expect(document.querySelector("[data-aidt-artifact-stage]")).toBeNull();
    expect(output).toHaveBeenCalledTimes(count);
  } finally { output.mockRestore(); history.mockRestore(); heads.mockRestore(); progress.mockRestore(); }
});
