import * as React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AidtFieldGuide } from "@/features/aidt/components/aidt-field-guide";
import { ProjectAidtChat } from "@/features/aidt/components/project-aidt-chat";
import { ChatHostConversationContext } from "@/components/chat/chat-host-panel";
import type { AidtStepChat } from "@/features/aidt/lib/live-aidt-step-chat";
import { useHostRunContext } from "@/lib/chat/host-run-context";
import { useChatHostReturnHref } from "@/lib/chat/chat-host-navigation";
import { useCopilotKitV2AgentSelection } from "@/lib/copilotkit-v2-agent-selection";
import { AIDT_STEPS } from "@/lib/project-aidt";
const mocks = vi.hoisted(() => ({ enabled: true, messages: [] as Array<{ id: string; role: string; content: string }>, guideRead: vi.fn(), pickAgent: undefined as ((id: string | null) => void) | undefined, resolve: vi.fn(), createLatest: vi.fn(), loadContext: vi.fn(), loadSharedContext: vi.fn(), loadReturnContext: vi.fn(), loadIntake: vi.fn(), shell: vi.fn(), returnHref: vi.fn(), context: vi.fn(), host: vi.fn(), turn:vi.fn(), receipt:vi.fn(), session: { currentOrgId: "o", userId: "u", sessionToken: "token" } }));
vi.mock("@/features/aidt/lib/live-aidt-guide", () => ({ requestAidtGuide: mocks.guideRead }));
vi.mock("@/features/aidt/lib/aidt-module-config", () => ({ isAidtModuleEnabled: () => mocks.enabled }));
vi.mock("@/features/aidt/lib/live-aidt-step-chat", () => ({ resolveAidtStepChat: mocks.resolve, createAidtStepChatWithLatest: mocks.createLatest, AidtStepChatChoiceError: class extends Error {} }));
vi.mock("@/features/aidt/lib/aidt-chat-saved-context", async (original) => ({ ...await original<typeof import("@/features/aidt/lib/aidt-chat-saved-context")>(), loadAidtSavedChatContext: mocks.loadContext }));
vi.mock("@/features/aidt/lib/aidt-chat-shared-context", async (original) => ({ ...await original<typeof import("@/features/aidt/lib/aidt-chat-shared-context")>(), loadAidtSharedChatContext: mocks.loadSharedContext }));
vi.mock("@/features/aidt/lib/aidt-chat-return-context", async (original) => ({ ...await original<typeof import("@/features/aidt/lib/aidt-chat-return-context")>(), loadAidtReturnChatContext: mocks.loadReturnContext }));
vi.mock("@/features/aidt/lib/live-aidt-stages", async (original) => ({ ...await original<typeof import("@/features/aidt/lib/live-aidt-stages")>(), readAidtEntityIntake: mocks.loadIntake }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ session: mocks.session }), useSession: () => ({ session: mocks.session }) }));
vi.mock("@copilotkit/react-core/v2", () => ({ useAgentContext: mocks.context }));
vi.mock("@/features/aidt/components/aidt-run-context-receipt",()=>({AidtRunContextReceipt:(props:any)=>{mocks.receipt(props);return props.runId?<div data-testid="observed-run-receipt">{props.runId}</div>:null;}}));
vi.mock("@/components/chat/copilotkit-v2-shell", () => ({ CopilotKitV2Shell: function NativeShellStub(props: Record<string, unknown>) { mocks.shell(props); const selection=useCopilotKitV2AgentSelection(); mocks.pickAgent = selection.setSelectedAgentId; React.useEffect(() => { if (selection.restoreAgentFromHistory && props.initialThreadId === "bound") selection.setSelectedAgentId("previous-agent"); }, [selection.restoreAgentFromHistory, props.initialThreadId]); const host=useHostRunContext({orgId:mocks.session.currentOrgId,userId:mocks.session.userId,sessionToken:mocks.session.sessionToken,projectId:props.projectId as string,threadId:props.initialThreadId as string}); try { const turn=host.capture();mocks.turn(turn);mocks.host(turn.forwardedProps); } catch { mocks.host(null); } mocks.returnHref(useChatHostReturnHref(props.projectId as string)); const conversation = React.useContext(ChatHostConversationContext); return <div data-testid="chat-shell"><textarea aria-label="native-unsent-input" defaultValue="" /><button type="button" onClick={() => selection.setSelectedAgentId("alternative")}>{selection.selectedAgentId ?? "选择 Agent"}</button>{mocks.messages.map(message => <p key={message.id}>{message.content}</p>)}{conversation?.render(mocks.messages, false, false)}</div>; } }));
vi.mock("@/app/chat/copilotkit-v2/copilotkit-v2-providers", () => ({ CopilotKitV2Providers: ({ children }: React.PropsWithChildren) => children }));
beforeEach(() => { vi.clearAllMocks(); mocks.messages = []; mocks.enabled = true; mocks.session = { currentOrgId: "o", userId: "u", sessionToken: "token" }; mocks.loadReturnContext.mockResolvedValue({ status: "ready", items: [], issues: [] }); mocks.loadSharedContext.mockResolvedValue({ status: "ready", items: [], issues: [] }); mocks.loadContext.mockResolvedValue({ status: "ready", items: [], issues: [] }); window.history.replaceState(null, "", "/aidt/p?step=1"); });
it("mounts native chat only after real skill readiness and preserves stage URL", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "t1", skillName: "理解问题", versionId: "v1" });
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} />);
  await screen.findByTestId("chat-shell");
  expect(mocks.shell).toHaveBeenLastCalledWith(expect.objectContaining({ initialThreadId: "t1", projectId: "p", singleConversation: true }));
  expect(new URLSearchParams(window.location.search).get("thread")).toBe("t1");
  expect(mocks.host).toHaveBeenLastCalledWith({aidtContext:{schemaVersion:1,projectId:"p",purpose:"stage",stageId:1,stageRevisions:[]}}); expect(mocks.context).not.toHaveBeenCalled();
});
it("shows a recoverable failure and does not offer an unconfigured composer", async () => {
  mocks.resolve.mockRejectedValueOnce(new Error("Skill unavailable"));
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Skill unavailable");
  expect(mocks.shell).not.toHaveBeenCalled();
  mocks.resolve.mockResolvedValue({ threadId: "t1", skillName: "理解问题", versionId: "v1" });
  fireEvent.click(screen.getByRole("button", { name: "重试" }));
  await screen.findByTestId("chat-shell");
});
it("keeps a card's unsent draft when the router publishes its resolved thread", async () => {
  window.history.replaceState(null, "", "/aidt/p?step=6&summary=1&entity=group-report");
  mocks.resolve.mockResolvedValue({ threadId: "summary-bound", skillName: "总结", versionId: "v1" });
  const props = { projectId: "p", step: AIDT_STEPS[5], entityId: "group-report", purpose: "report" as const,
    guide: <p>报告进度</p> };
  const view = render(<ProjectAidtChat {...props} thread={null} />);
  const input = await screen.findByRole("textbox", { name: "native-unsent-input" });
  fireEvent.change(input, { target: { value: "尚未发送的补充" } });
  view.rerender(<ProjectAidtChat {...props} thread="summary-bound" />);
  expect(await screen.findByRole("textbox", { name: "native-unsent-input" })).toBe(input);
  expect(input).toHaveValue("尚未发送的补充");
  expect(mocks.resolve).toHaveBeenCalledTimes(1);
});
it("refreshes the intake cursor after a settled turn only from the active entity thread", async () => {
  window.history.replaceState(null, "", "/aidt/p?step=2&entity=interview");
  mocks.resolve.mockResolvedValue({ threadId: "t2", skillName: "共情", versionId: "v1" });
  mocks.loadIntake
    .mockResolvedValueOnce({ phase: "collecting", revision: 7, nextField: { id: "participant", label: "访谈对象" } })
    .mockResolvedValueOnce({ phase: "collecting", revision: 7, nextField: { id: "goal", label: "想了解什么" } });
  const offer = vi.fn(() => "accepted" as const);
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} entityId="interview" entityRevision={7} offerInitial={offer} />);
  await screen.findByText("当前输入 · 访谈对象");
  const settle = mocks.shell.mock.lastCall?.[0].onConversationSettled;
  act(() => settle("other-thread"));
  expect(mocks.loadIntake).toHaveBeenCalledTimes(1);
  act(() => settle("t2"));
  await screen.findByText("当前输入 · 想了解什么");
  expect(mocks.loadIntake).toHaveBeenCalledTimes(2);
  expect(mocks.loadIntake).toHaveBeenLastCalledWith("p", 2, "interview", "token", expect.any(AbortSignal));
});
it("uses the server cursor for a native Step 3 entity only, then refreshes it after a settled turn", async () => {
  window.history.replaceState(null, "", "/aidt/p?step=3&entity=primary-surprise");
  mocks.resolve.mockResolvedValue({ threadId: "definition-thread", skillName: "综合与定义", versionId: "v1" });
  mocks.loadIntake
    .mockResolvedValueOnce({ phase: "collecting", revision: 7, nextField: { id: "priorBelief", label: "原先想法" } })
    .mockResolvedValueOnce({ phase: "collecting", revision: 7, nextField: { id: "observation", label: "观察到的差异" } });
  const offer = vi.fn(() => "accepted" as const);
  const base = { projectId: "p", step: AIDT_STEPS[2], thread: null, offerInitial: offer };
  const { rerender } = render(<ProjectAidtChat {...base} entityId="primary-surprise" entityRevision={7} />);
  await screen.findByText("当前输入 · 原先想法");
  const settle = mocks.shell.mock.lastCall?.[0].onConversationSettled;
  act(() => settle("definition-thread"));
  await screen.findByText("当前输入 · 观察到的差异");
  expect(mocks.loadIntake).toHaveBeenCalledTimes(2);
  expect(mocks.loadIntake).toHaveBeenLastCalledWith("p", 3, "primary-surprise", "token", expect.any(AbortSignal));

  window.history.replaceState(null, "", "/aidt/p?step=3&candidate=persona");
  rerender(<ProjectAidtChat {...base} />);
  await screen.findByTestId("chat-shell");
  expect(mocks.loadIntake).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("button", { name: "填写当前项" })).not.toBeInTheDocument();
  expect(mocks.shell.mock.lastCall?.[0].onConversationSettled).toBeUndefined();
});
it("fills only the current linked prototype field and refreshes it after its conversation settles", async () => {
  window.history.replaceState(null, "", "/aidt/p?step=5&entity=prototype");
  mocks.resolve.mockResolvedValue({ threadId: "prototype-thread", skillName: "制作原型", versionId: "v1" });
  mocks.loadIntake
    .mockResolvedValueOnce({ phase: "collecting", revision: 8, nextField: { id: "verificationQuestion", label: "验证问题" } })
    .mockResolvedValueOnce({ phase: "collecting", revision: 8, nextField: { id: "beforeTestBelief", label: "测试前看法" } })
    .mockResolvedValueOnce({ phase: "reviewing", revision: 9, nextField: null });
  const offer = vi.fn(() => "accepted" as const);
  const props = { projectId: "p", step: AIDT_STEPS[4], thread: null, entityId: "prototype", offerInitial: offer };
  const { rerender } = render(<ProjectAidtChat {...props} entityRevision={8} />);
  await screen.findByText("当前输入 · 验证问题");
  fireEvent.click(screen.getByRole("button", { name: "填写当前项" }));
  expect(offer.mock.lastCall).toEqual(["验证问题："]);
  expect(mocks.loadIntake).toHaveBeenCalledTimes(1);

  act(() => mocks.shell.mock.lastCall?.[0].onConversationSettled("prototype-thread"));
  await screen.findByText("当前输入 · 测试前看法");
  fireEvent.click(screen.getByRole("button", { name: "填写当前项" }));
  expect(offer.mock.lastCall).toEqual(["测试前看法："]);
  expect(mocks.loadIntake).toHaveBeenLastCalledWith("p", 5, "prototype", "token", expect.any(AbortSignal));

  await act(async () => rerender(<ProjectAidtChat {...props} entityRevision={9} />));
  expect(mocks.loadIntake).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole("button", { name: "填写当前项" })).not.toBeInTheDocument();
});
it("ignores a late response from the previous stage", async () => {
  let first!: (v: AidtStepChat) => void;
  mocks.resolve.mockImplementationOnce(() => new Promise((resolve) => { first = resolve; })).mockResolvedValue({ threadId: "t2", skillName: "共情用户", versionId: "v2" });
  const { rerender } = render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} />);
  window.history.replaceState(null, "", "/aidt/p?step=2");
  rerender(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} />);
  await screen.findByTestId("chat-shell");
  await act(async () => { first({ threadId: "t1", skillName: "理解问题", versionId: "v1" }); });
  await waitFor(() => expect(mocks.shell).toHaveBeenLastCalledWith(expect.objectContaining({ initialThreadId: "t2" })));
  expect(new URLSearchParams(window.location.search).get("step")).toBe("2");
  expect(new URLSearchParams(window.location.search).get("thread")).toBe("t2");
});

it("initializing a direct native resource URL preserves its tool and resource context", async () => {
  window.history.replaceState(null, "", "/aidt/p?step=2&tool=transcript&resource=s1");
  mocks.resolve.mockResolvedValue({ threadId: "t2", skillName: "共情", versionId: "v1" });
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} />);
  await screen.findByTestId("chat-shell");
  expect(new URLSearchParams(window.location.search).get("resource")).toBe("s1");
  expect(new URLSearchParams(window.location.search).get("tool")).toBe("transcript");
});


it("does not initialize providers, teaching context or native Chat when the module is disabled", () => {
  mocks.enabled = false;
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} />);
  expect(screen.getByTestId("aidt-chat-disabled")).toBeVisible();
  expect(mocks.resolve).not.toHaveBeenCalled(); expect(mocks.context).not.toHaveBeenCalled(); expect(mocks.shell).not.toHaveBeenCalled();
});
it("cancels the former group consumer and the final consumer on unmount", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "authorized", skillName: "理解", versionId: "v1" });
  const { rerender, unmount } = render(<ProjectAidtChat projectId="first-group" step={AIDT_STEPS[0]} thread={null} />);
  await screen.findByTestId("chat-shell");
  const first = mocks.resolve.mock.calls[0]![0].signal as AbortSignal;
  expect(first.aborted).toBe(false);
  rerender(<ProjectAidtChat projectId="next-group" step={AIDT_STEPS[0]} thread={null} />);
  await waitFor(() => expect(mocks.resolve).toHaveBeenCalledTimes(2));
  expect(first.aborted).toBe(true);
  const current = mocks.resolve.mock.calls[1]![0].signal as AbortSignal;
  expect(current.aborted).toBe(false); unmount(); expect(current.aborted).toBe(true);
});


it("reports the actual resolved thread without sending student text or creating a second chat UI", async () => {
  const resolved = vi.fn(); mocks.resolve.mockResolvedValue({ threadId: "saved-thread", skillName: "理解", versionId: "v1" });
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} onResolvedThread={resolved} />);
  await screen.findByTestId("chat-shell"); expect(resolved).toHaveBeenCalledWith("saved-thread");
  expect(mocks.loadContext).not.toHaveBeenCalled();
  expect(mocks.host).toHaveBeenLastCalledWith({aidtContext:{schemaVersion:1,projectId:"p",purpose:"stage",stageId:1,stageRevisions:[]}});
});
it("exposes only successful saved-source readback and leaves pinning distinct from group confirmation", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "t1", skillName: "理解", versionId: "v1" });
  const savedContext = { status: "ready", items: [{ stageNumber: 1, threadId: "t1", artifactId: "a1", title: "学生已保存主题", mode: "pinned", reviewStatus: "not-confirmed", markdown: "基于学生自己的输入" }], issues: [] };
  mocks.loadContext.mockResolvedValue(savedContext);
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} savedContextRefs={[{ stageNumber: 1, threadId: "t1", artifactId: "a1", expectedImmutableRevision: "artifact-v1:1" }]} />);
  await waitFor(() => expect(screen.getByTestId("aidt-chat-saved-context")).toHaveTextContent("学生已保存主题")); expect(mocks.context).not.toHaveBeenCalled(); expect(JSON.stringify(mocks.host.mock.calls)).not.toContain("基于学生自己的输入");
  expect(mocks.loadContext).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p", sessionToken: "token", references: [{ stageNumber: 1, threadId: "t1", artifactId: "a1", expectedImmutableRevision: "artifact-v1:1" }] }));
  expect(screen.getByTestId("aidt-chat-saved-context")).toHaveTextContent("不代表全组确认或真实证据");
});
it("never carries a previous group's late saved context into the new group's native agent", async () => {
  let finish!: (value: { status: string; items: readonly object[]; issues: readonly object[] }) => void;
  mocks.resolve.mockResolvedValue({ threadId: "current-thread", skillName: "理解", versionId: "v1" });
  mocks.loadContext.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; })).mockResolvedValue({ status: "ready", items: [], issues: [] });
  const reference = [{ stageNumber: 1, threadId: "t1", artifactId: "a1" }];
  const { rerender } = render(<ProjectAidtChat projectId="previous" step={AIDT_STEPS[0]} thread={null} savedContextRefs={reference} />);
  rerender(<ProjectAidtChat projectId="current" step={AIDT_STEPS[0]} thread={null} savedContextRefs={reference} />);
  await screen.findByTestId("chat-shell");
  await act(async () => { finish({ status: "ready", items: [{ markdown: "前组私有材料，不应泄漏" }], issues: [] }); });
  expect(mocks.host).toHaveBeenLastCalledWith({aidtContext:{schemaVersion:1,projectId:"current",purpose:"stage",stageId:1,stageRevisions:[]}}); expect(screen.queryByText("前组私有材料，不应泄漏")).toBeNull();
  expect(JSON.stringify(mocks.host.mock.calls.at(-1))).not.toContain("前组私有材料");
});

it("uses the current callback without restarting thread initialization when only callback identity changes", async () => {
  let finish!: (value: AidtStepChat) => void;
  const first = vi.fn(), current = vi.fn();
  mocks.resolve.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const { rerender } = render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} onResolvedThread={first} />);
  rerender(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} onResolvedThread={current} />);
  expect(mocks.resolve).toHaveBeenCalledTimes(1);
  await act(async () => { finish({ threadId: "resolved-once", skillName: "理解", versionId: "v1" }); });
  await screen.findByTestId("chat-shell");
  expect(first).not.toHaveBeenCalled(); expect(current).toHaveBeenCalledTimes(1); expect(current).toHaveBeenCalledWith("resolved-once");
  expect(mocks.resolve).toHaveBeenCalledTimes(1);
});

it("passes authorized shared stage readback separately from explicitly disclosed private drafts", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "t2", skillName: "共情", versionId: "v1" });
  const item = { kind: "aidt-stage", projectId: "p", stageNumber: 1, revision: 4, updatedBy: "student", updatedAt: "2026-11-15T01:00:00Z", sourceStageRevisions: [], draftText: '{"fields":{"topic":"学生保存的主题"}}', truncated: false, reviewStatus: "not-confirmed", evidenceStatus: "not-verified", visibility: "group-shared" };
  const sharedStageContext = { status: "ready", items: [item], issues: [] };
  mocks.loadSharedContext.mockResolvedValue(sharedStageContext);
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} sharedContextRefs={[{ stageNumber: 1, revision: 4 }]} />);
  await waitFor(() => expect(screen.getByTestId("aidt-chat-shared-context")).toHaveTextContent("V4")); expect(mocks.host).toHaveBeenLastCalledWith({aidtContext:{schemaVersion:1,projectId:"p",purpose:"stage",stageId:2,stageRevisions:[{stageId:1,revision:4}]}});
  expect(mocks.loadSharedContext).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p", currentStage: 2, sessionToken: "token", references: [{ stageNumber: 1, revision: 4 }] }));
  expect(mocks.loadContext).not.toHaveBeenCalled();
  expect(screen.getByTestId("aidt-chat-shared-context")).toHaveTextContent("尚未保存的修改不会自动传入");
});
it("does not reactivate old shared context after selection A to B to A while new reads are pending", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "t1", skillName: "理解", versionId: "v1" });
  mocks.loadSharedContext.mockResolvedValueOnce({ status: "ready", items: [{ stageNumber: 1, revision: 1, sourceStageRevisions: [], draftText: "旧授权材料" }], issues: [] }).mockImplementation(() => new Promise(() => {}));
  const first = [{ stageNumber: 1, revision: 1 }], next = [{ stageNumber: 1, revision: 2 }];
  const { rerender } = render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} sharedContextRefs={first} />);
  await waitFor(() => expect(screen.getByTestId("aidt-chat-shared-context")).toHaveTextContent("V1"));
  rerender(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} sharedContextRefs={next} />);
  rerender(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} sharedContextRefs={first} />);
  await waitFor(() => expect(mocks.loadSharedContext).toHaveBeenCalledTimes(3));
  expect(screen.getByTestId("aidt-chat-shared-context")).toHaveTextContent("读取中");
  expect(screen.queryByText("旧授权材料")).toBeNull(); expect(mocks.context).not.toHaveBeenCalled();
});
it("keeps the active native resource in the canonical Shell's subsequent thread navigation", async () => {
  window.history.replaceState(null, "", "/aidt/p?step=2&tool=transcript&resource=session-1");
  mocks.resolve.mockResolvedValue({ threadId: "t2", skillName: "共情", versionId: "v1" });
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} />); await screen.findByTestId("chat-shell");
  const path = mocks.shell.mock.calls.at(-1)![0].threadPath as (threadId: string | null) => string;
  const next = new URL(path("t2"), "https://workspace.invalid");
  expect(next.searchParams.get("step")).toBe("2"); expect(next.searchParams.get("thread")).toBe("t2");
  expect(next.searchParams.get("tool")).toBe("transcript"); expect(next.searchParams.get("resource")).toBe("session-1");
});
it("lets students inspect the actual saved shared text referenced by the agent", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "t2", skillName: "共情", versionId: "v1" });
  mocks.loadSharedContext.mockResolvedValue({ status: "ready", items: [{ kind: "aidt-stage", projectId: "p", stageNumber: 1, revision: 2, sourceStageRevisions: [], draftText: JSON.stringify({ schemaVersion: 1, draft: { fields: { rewrittenTheme: "学生重写并保存的主题" }, ideas: [], selectedIdeaId: "" } }), truncated: false }], issues: [] });
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} sharedContextRefs={[{ stageNumber: 1, revision: 2 }]} />);
  const source = await screen.findByLabelText("第1步已保存内容摘要"); expect(source).toHaveTextContent("学生重写并保存的主题");
});

it("labels the readable summary and keeps the exact loaded report and selection fields inspectable", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "t6", skillName: "测试迭代", versionId: "v1" });
  const draftText = JSON.stringify({ schemaVersion: 1, draft: { fields: { reflection: "本组反思" }, ideas: [], selectedIdeaId: "", selectionReasons: { idea1: "学生保留的选择理由" } }, summaryReport: { markdown: "实际已保存的报告原文 <script>仅文本</script>", sourceStageRevisions: [] } });
  mocks.loadSharedContext.mockResolvedValue({ status: "ready", items: [{ kind: "aidt-stage", projectId: "p", stageNumber: 6, revision: 2, sourceStageRevisions: [], draftText, truncated: false }], issues: [] });
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[5]} thread={null} sharedContextRefs={[{ stageNumber: 6, revision: 2 }]} />);
  const exact = await screen.findByLabelText("第6步页面回读的已保存文本");
  expect(exact.textContent).toBe(draftText); expect(screen.getByLabelText("第6步已保存内容摘要")).toHaveTextContent("本组反思");
  expect(screen.getByLabelText("第6步已保存内容摘要")).not.toHaveTextContent("实际已保存的报告原文");
  expect(screen.getByText("以上是已保存内容摘要，可能省略选择理由、报告等字段。下方为页面读取的已保存文本预览；引用材料与学生解释仍需核对。")).toBeInTheDocument();
  expect(exact.querySelector("script")).toBeNull();
});


it("preserves an old-version native chat until students explicitly prepare a new conversation", async () => {
  window.history.replaceState(null, "", "/aidt/p?step=1&returnRevision=3");
  mocks.resolve.mockResolvedValue({ threadId: "old", skillName: "理解", versionId: "old-pin", latestVersionId: "current-pin" });
  mocks.createLatest.mockResolvedValue({ threadId: "new", skillName: "理解", versionId: "current-pin", latestVersionId: "current-pin" });
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread="old" />);
  await screen.findByTestId("chat-shell");
  expect(mocks.createLatest).not.toHaveBeenCalled();
  const composer = screen.getByLabelText("native-unsent-input"); fireEvent.change(composer, { target: { value: "学生尚未发送的想法" } });
  expect(screen.getByTestId("aidt-skill-update")).toHaveTextContent("原消息和本页未发送输入保留");
  fireEvent.click(screen.getByRole("button", { name: "使用新版另开本步对话" }));
  const link = await screen.findByRole("link", { name: "打开新版对话（新标签页）" });
  expect(mocks.createLatest).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p", thread: "old", expectedPinnedVersionId: "old-pin", expectedLatestVersionId: "current-pin", sessionToken: "token" }));
  expect(link).toHaveAttribute("target", "_blank"); expect(link).toHaveAttribute("href", "/aidt/p?step=1&thread=new&returnRevision=3");
  expect(mocks.shell).toHaveBeenLastCalledWith(expect.objectContaining({ initialThreadId: "old" }));
  expect(new URLSearchParams(window.location.search).get("thread")).toBe("old");
  expect(screen.getByLabelText("native-unsent-input")).toBe(composer); expect(composer).toHaveValue("学生尚未发送的想法");
});
it("does not advertise another conversation when the current mount already matches the visible catalog", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "current", skillName: "理解", versionId: "pin", latestVersionId: "pin" });
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread="current" />);
  await screen.findByTestId("chat-shell"); expect(screen.queryByTestId("aidt-skill-update")).toBeNull();
  expect(mocks.createLatest).not.toHaveBeenCalled();
});
it("keeps the old native conversation available when latest-version preparation fails", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "old", skillName: "理解", versionId: "old-pin", latestVersionId: "current-pin" });
  mocks.createLatest.mockRejectedValue(new Error("SKILL_VERSION_CHANGED"));
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread="old" />);
  await screen.findByTestId("chat-shell"); fireEvent.click(screen.getByRole("button", { name: "使用新版另开本步对话" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("SKILL_VERSION_CHANGED");
  expect(mocks.shell).toHaveBeenLastCalledWith(expect.objectContaining({ initialThreadId: "old" }));
  expect(screen.queryByRole("link", { name: "打开新版对话（新标签页）" })).toBeNull();
});
it("ignores a late upgrade response after moving to another group", async () => {
  let finish!: (value: AidtStepChat) => void;
  mocks.resolve.mockImplementation(({ projectId }: { projectId: string }) => Promise.resolve({ threadId: projectId, skillName: "理解", versionId: "old-pin", latestVersionId: "current-pin" }));
  mocks.createLatest.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const { rerender } = render(<ProjectAidtChat projectId="first" step={AIDT_STEPS[0]} thread="first" />);
  await screen.findByTestId("chat-shell"); fireEvent.click(screen.getByRole("button", { name: "使用新版另开本步对话" }));
  window.history.replaceState(null, "", "/aidt/second?step=1");
  rerender(<ProjectAidtChat projectId="second" step={AIDT_STEPS[0]} thread="second" />);
  await waitFor(() => expect(mocks.shell).toHaveBeenLastCalledWith(expect.objectContaining({ initialThreadId: "second" })));
  expect(mocks.createLatest.mock.calls[0]![0].signal.aborted).toBe(true);
  await act(async () => finish({ threadId: "foreign-upgrade", skillName: "理解", versionId: "current-pin" }));
  expect(screen.queryByRole("link", { name: "打开新版对话（新标签页）" })).toBeNull();
  expect(new URLSearchParams(window.location.search).get("thread")).toBe("second");
});

it("preserves the saved learning round after the native thread resolves and switches thread", async () => {
  window.history.replaceState(null, "", "/aidt/p?step=2&tool=context&resource=saved-material&returnRevision=3");
  mocks.resolve.mockResolvedValue({ threadId: "resolved-step-two", skillName: "共情", versionId: "v1" });
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} />);
  await screen.findByTestId("chat-shell");
  const current = new URL(window.location.href);
  expect(current.searchParams.get("returnRevision")).toBe("3");
  const boardReturn = new URL(mocks.returnHref.mock.calls.at(-1)![0], "https://workspace.invalid");
  expect(boardReturn.searchParams.get("returnRevision")).toBe("3");
  expect(boardReturn.searchParams.get("thread")).toBe("resolved-step-two");
  const path = mocks.shell.mock.calls.at(-1)![0].threadPath as (id: string | null) => string;
  const next = new URL(path("new-native-thread"), "https://workspace.invalid");
  expect(next.searchParams.get("returnRevision")).toBe("3");
  expect(next.searchParams.get("thread")).toBe("new-native-thread");
  expect(next.searchParams.get("resource")).toBe("saved-material");
});

it("does not rewrite the workspace URL when its native thread is already selected", async () => {
  const location = "/aidt/p?step=2&tool=context&thread=resolved&returnRevision=3";
  window.history.replaceState(null, "", location);
  mocks.resolve.mockResolvedValue({ threadId: "resolved", skillName: "共情", versionId: "v1" });
  const replaceState = vi.spyOn(window.history, "replaceState");
  try {
    render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread="resolved" />);
    await screen.findByTestId("chat-shell");
    expect(replaceState).not.toHaveBeenCalled();
    expect(window.location.pathname + window.location.search).toBe(location);
  } finally {
    replaceState.mockRestore();
  }
});

it.each(["/aidt/other?step=2&returnRevision=3", "/aidt/p?step=3&returnRevision=3"])("does not carry a learning round from a foreign project or stage: %s", async (location) => {
  window.history.replaceState(null, "", location);
  mocks.resolve.mockResolvedValue({ threadId: "stage-two", skillName: "共情", versionId: "v1" });
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} />);
  await screen.findByTestId("chat-shell");
  expect(window.location.pathname + window.location.search).toBe(location);
  const path = mocks.shell.mock.calls.at(-1)![0].threadPath as (id: string | null) => string;
  expect(new URL(path("new-thread"), "https://workspace.invalid").searchParams.has("returnRevision")).toBe(false);
});
it("retains the learning round when choosing a different conversation after a recoverable error", async () => {
  window.history.replaceState(null, "", "/aidt/p?step=2&thread=failed-thread&returnRevision=3");
  mocks.resolve.mockRejectedValue(new Error("暂不可用"));
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread="failed-thread" />);
  await screen.findByRole("alert");
  const recovery = screen.getByRole("link", { name: "选择本步对话" });
  expect(recovery).toHaveAttribute("href", "/aidt/p?step=2&returnRevision=3");
  expect(recovery).toHaveAttribute("data-aidt-reset-thread");
  expect(screen.getByRole("link", { name: "打开本步任务" })).toHaveAttribute("href", "/aidt/p?step=2&tool=outcome&returnRevision=3");
});

const returnedLearning = { status: "ready", items: [{ kind: "aidt-return-reflection", projectId: "p", stageNumber: 6, revision: 3, targetStage: 2, questionSourceStageRevision: 2, fields: { originalQuestion: "原问题", beforeTestBelief: "前认识", afterTestBelief: "后认识", returnReason: "补访谈", nextAction: "询问学生" }, truncated: true, reviewStatus: "editor-confirmed", evidenceStatus: "not-verified", trust: "untrusted-student-material" }], issues: [] };
it("selects only the exact historical revision for native context and separately previews bounded student fields", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "native", skillName: "共情", versionId: "v1" }); mocks.loadReturnContext.mockResolvedValue(returnedLearning);
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} returnRevision="3" />);
  await waitFor(() => expect(screen.getByTestId("aidt-chat-return-context")).toHaveTextContent("内容已截断")); expect(mocks.host).toHaveBeenLastCalledWith({aidtContext:{schemaVersion:1,projectId:"p",purpose:"stage",stageId:2,stageRevisions:[],returnRevision:3}});
  expect(mocks.loadReturnContext).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p", currentStage: 2, sessionToken: "token", returnRevision: "3", signal: expect.any(AbortSignal) }));
  expect(screen.getByTestId("aidt-chat-return-context")).toHaveTextContent("内容已截断");
  expect(screen.getByLabelText("AI参考的历史返工反思").textContent).toBe(JSON.stringify(returnedLearning.items[0]!.fields, null, 2));
  expect(screen.getByTestId("chat-shell")).toBeInTheDocument();
});
it("keeps native Chat usable and retries a failed historical read without remounting its composer", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "native", skillName: "共情", versionId: "v1" });
  mocks.loadReturnContext.mockResolvedValueOnce({ status: "failed", items: [], issues: [{ stageNumber: 6, reason: "unavailable" }] }).mockResolvedValue(returnedLearning);
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} returnRevision="3" />);
  await screen.findByRole("button", { name: "重新读取返工反思" }); const composer = screen.getByLabelText("native-unsent-input");
  fireEvent.change(composer, { target: { value: "继续讨论" } }); fireEvent.click(screen.getByRole("button", { name: "重新读取返工反思" }));
  await waitFor(() => expect(screen.getByTestId("aidt-chat-return-context")).toHaveTextContent("内容已截断")); expect(mocks.host).toHaveBeenLastCalledWith({aidtContext:{schemaVersion:1,projectId:"p",purpose:"stage",stageId:2,stageRevisions:[],returnRevision:3}});
  expect(screen.getByLabelText("native-unsent-input")).toBe(composer); expect(composer).toHaveValue("继续讨论");
});
it.each(["token", "user", "org", "project", "stage", "revision", "aba"])("drops a late historical response on %s scope change", async (change) => {
  let finish!: (value: unknown) => void;
  mocks.resolve.mockResolvedValue({ threadId: "native", skillName: "教学", versionId: "v1" });
  mocks.loadReturnContext.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue({ status: "failed", items: [], issues: [{ stageNumber: 6, reason: "unavailable" }] });
  const initial = <ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} returnRevision="3" />;
  const { rerender } = render(initial); await screen.findByTestId("chat-shell");
  const signal = mocks.loadReturnContext.mock.calls[0]![0].signal as AbortSignal;
  if (change === "token") mocks.session = { ...mocks.session, sessionToken: "new-token" };
  if (change === "user") mocks.session = { ...mocks.session, userId: "other-student" };
  if (change === "org") mocks.session = { ...mocks.session, currentOrgId: "other-org" };
  rerender(<ProjectAidtChat projectId={change === "project" ? "other" : "p"} step={AIDT_STEPS[change === "stage" ? 0 : 1]} thread={null} returnRevision={change === "revision" || change === "aba" ? "4" : "3"} />);
  if (change === "aba") rerender(initial);
  await waitFor(() => expect(signal.aborted).toBe(true));
  await act(async () => finish(returnedLearning));
  expect(screen.queryByLabelText("AI参考的历史返工反思")).toBeNull(); expect(JSON.stringify(mocks.host.mock.calls)).not.toContain("原问题");
});
it("does not load URL hints without an explicit return selection and cancels on unmount", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "native", skillName: "教学", versionId: "v1" }); window.history.replaceState(null, "", "/aidt/p?step=2&returnRevision=3");
  const { rerender, unmount } = render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} />); await screen.findByTestId("chat-shell"); expect(mocks.loadReturnContext).not.toHaveBeenCalled();
  rerender(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} returnRevision="3" />); await waitFor(() => expect(mocks.loadReturnContext).toHaveBeenCalledTimes(1));
  const signal = mocks.loadReturnContext.mock.calls[0]![0].signal as AbortSignal; unmount(); expect(signal.aborted).toBe(true);
});

it("removes selected return material synchronously when it is no longer selected", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "native", skillName: "共情", versionId: "v1" }); mocks.loadReturnContext.mockResolvedValue(returnedLearning);
  const { rerender } = render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} returnRevision="3" />);
  await screen.findByLabelText("AI参考的历史返工反思");
  rerender(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} returnRevision={null} />);
  expect(mocks.host.mock.calls.at(-1)![0].aidtContext).not.toHaveProperty("returnRevision");
  expect(screen.queryByTestId("aidt-chat-return-context")).toBeNull();
});

it("keeps the historical question source distinct from the current fifth-stage version", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "native", skillName: "原型", versionId: "v1" });
  const historical = { ...returnedLearning, items: [{ ...returnedLearning.items[0]!, targetStage: 5 }] };
  mocks.loadReturnContext.mockResolvedValue(historical);
  const current = { status: "ready", items: [{ kind: "aidt-stage", projectId: "p", stageNumber: 5, revision: 99, sourceStageRevisions: [], draftText: "当前第5步新版本", truncated: false, reviewStatus: "not-confirmed", evidenceStatus: "not-verified", visibility: "group-shared" }], issues: [] };
  mocks.loadSharedContext.mockResolvedValue(current);
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[4]} thread={null} returnRevision="3" sharedContextRefs={[{ stageNumber: 5, revision: 99 }]} />);
  await screen.findByLabelText("AI参考的历史返工反思"); expect(mocks.host).toHaveBeenLastCalledWith({aidtContext:{schemaVersion:1,projectId:"p",purpose:"stage",stageId:5,stageRevisions:[{stageId:5,revision:99}],returnRevision:3}});
  expect(screen.getByTestId("aidt-chat-return-context")).toHaveTextContent("原问题来源（学生记录，尚未核实）：第5步 V2");
  expect(screen.getByTestId("aidt-chat-return-context")).not.toHaveTextContent("第5步 V99");
  expect(mocks.context).not.toHaveBeenCalled();
});
it("routes an explicit report task through the native SUM host with a separate thread and no iterate context", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "summary", skillName: "课程总结", versionId: "sum-v1" });
  window.history.replaceState(null,"","/aidt/p?step=6&tool=chat&summary=1&thread=iterate&summaryThread=summary");
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[5]} thread="summary" purpose="report" />);
  await screen.findByTestId("chat-shell");
  expect(mocks.resolve).toHaveBeenCalledWith(expect.objectContaining({ purpose: "report", thread: "summary" }));
  expect(new URLSearchParams(window.location.search).get("thread")).toBe("iterate");
  expect(new URLSearchParams(window.location.search).get("summaryThread")).toBe("summary");
  expect(mocks.host).toHaveBeenLastCalledWith(null); expect(mocks.context).not.toHaveBeenCalled();
  expect(screen.getByTestId("aidt-summary-context")).toBeInTheDocument();
});
it("does not reinterpret unreadable shared-stage selection as an intentional empty selector, and preserves the native draft across readiness changes", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "native", skillName: "理解", versionId: "v1" });
  const view = render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} sharedContextReady={false} />);
  await screen.findByTestId("chat-shell");
  expect(mocks.host).toHaveBeenLastCalledWith(null);
  const composer = screen.getByLabelText("native-unsent-input"); fireEvent.change(composer, { target: { value: "先保留学生尚未发送的想法" } });
  // A successful empty read is different from loading or failure.
  view.rerender(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} sharedContextReady={true} />);
  expect(mocks.host).toHaveBeenLastCalledWith({ aidtContext: { schemaVersion: 1, projectId: "p", purpose: "stage", stageId: 1, stageRevisions: [] } });
  expect(screen.getByLabelText("native-unsent-input")).toBe(composer); expect(composer).toHaveValue("先保留学生尚未发送的想法");
  view.rerender(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} sharedContextReady={false} />);
  expect(mocks.host).toHaveBeenLastCalledWith(null); expect(composer).toHaveValue("先保留学生尚未发送的想法");
});

it("clears the old run receipt only on an actual new attempt and rejects a late previous acceptance or restore",async()=>{
 mocks.resolve.mockResolvedValue({threadId:"native",skillName:"理解",versionId:"v1"});render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null}/>);await screen.findByTestId("chat-shell");const first=mocks.turn.mock.calls.at(-1)![0];await act(async()=>first.context.accepted({runId:"previous-run",threadId:"native",clientMessageId:null}));expect(screen.getByTestId("observed-run-receipt")).toHaveTextContent("previous-run");
 const second=mocks.turn.mock.calls.at(-1)![0];await act(async()=>second.context.started("next-client"));expect(screen.queryByTestId("observed-run-receipt")).toBeNull();await act(async()=>{first.context.accepted({runId:"late-previous",threadId:"native",clientMessageId:"previous-client"});first.context.accepted({runId:"late-restored",threadId:"native",clientMessageId:null});});expect(screen.queryByTestId("observed-run-receipt")).toBeNull();
 await act(async()=>second.context.accepted({runId:"next-canonical-run",threadId:"native",clientMessageId:"next-client"}));expect(screen.getByTestId("observed-run-receipt")).toHaveTextContent("next-canonical-run");
});

it("keeps a failed Chat preparation in the conversation without mounting an Inspector", async () => {
  mocks.resolve.mockRejectedValue(new Error("对话暂时不可用"));
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} />);
  expect(await screen.findByTestId("aidt-chat-error")).toHaveTextContent("对话暂时不可用");
  expect(screen.queryByTestId("chat-task-workbench-inspector")).toBeNull();
});

it.each([1, 2, 3, 4, 5, 6, 7])("keeps the native thread and composer when changing the default agent on step %i", async id => {
  const step = AIDT_STEPS[Math.min(id, 6) - 1]!;
  window.history.replaceState(null, "", "/aidt/p?step=" + step.id + "&entity=card" + (id === 7 ? "&summary=1" : ""));
  mocks.resolve.mockResolvedValue({ threadId: "bound", defaultAgentId: "step-agent-" + id, skillName: "步骤", versionId: "v1" });
  render(<ProjectAidtChat projectId="p" step={step} thread={null} entityId="card" guidedInterview={id === 2}
    purpose={id === 7 ? "report" : undefined} guide={<p>轮末操作</p>} />);
  const input = await screen.findByLabelText("native-unsent-input");
  expect(screen.getByText("轮末操作")).toBeVisible();
  expect(screen.getAllByRole("textbox")).toHaveLength(1);
  fireEvent.change(input, { target: { value: "保持草稿" } });
  fireEvent.click(screen.getByRole("button", { name: "step-agent-" + id }));
  expect(screen.getByRole("button", { name: "alternative" })).toBeVisible();
  expect(input).toHaveValue("保持草稿");
  expect(mocks.shell.mock.lastCall?.[0].initialThreadId).toBe("bound");
  expect(mocks.resolve).toHaveBeenCalledTimes(1);
});

it("opens a card in its own conversation with a separate route to the scoped native tools", async () => {
  window.history.replaceState(null, "", "/aidt/p?step=1&entity=card");
  mocks.resolve.mockResolvedValue({ threadId: "native", skillName: "理解", versionId: "v1" });
  render(<ChatHostConversationContext.Provider value={{ target: null, render: () => <div>旧版工具</div> }}>
    <ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} thread={null} entityId="card" guide={<p>卡片进度</p>} renderProblemCandidates={() => <button>生成三个候选命题</button>} />
  </ChatHostConversationContext.Provider>);
  expect(await screen.findByText("卡片进度")).toBeVisible();
  expect(screen.getAllByRole("textbox")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "生成三个候选命题" })).toBeVisible();
  expect(screen.queryByText("旧版工具")).toBeNull();
  const href = new URL(screen.getByRole("link", { name: /工具与历史对话/ }).getAttribute("href")!, window.location.href);
  expect(href.searchParams.get("entity")).toBe("card");
  expect(href.searchParams.get("history")).toBe("1");
  expect(href.searchParams.get("thread")).toBe("native");
});

it("keeps legacy guide exchanges in their read-only archive alongside each native Chat message exactly once", async () => {
  window.history.replaceState(null, "", "/aidt/p?step=2&entity=card");
  mocks.resolve.mockResolvedValue({ threadId: "bound", skillName: "共情", versionId: "v1" });
  mocks.messages = [{ id: "persisted-native", role: "user", content: "原生 Chat 消息" }];
  mocks.guideRead.mockResolvedValue({ stageId: 2, revision: 3, artifactRevision: 1, phase: "collecting", confirmed: {},
    exchanges: [{ student: "旧步骤提问", assistant: "旧步骤答复" }], proposal: null, currentField: null, waitingFor: null });
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} entityId="card" thread={null} guidedInterview
    guide={<AidtFieldGuide projectId="p" entityId="card" stageId={2} sessionToken="token" readOnly onArtifactChanged={vi.fn()} />} />);
  expect(await screen.findByText("原生 Chat 消息")).toBeVisible();
  fireEvent.click(await screen.findByText("历史步骤引导"));
  expect(await screen.findByText("旧步骤提问")).toBeVisible();
  expect(screen.getAllByText("旧步骤答复")).toHaveLength(1);
  expect(screen.getAllByText("原生 Chat 消息")).toHaveLength(1);
  expect(screen.getAllByRole("textbox")).toHaveLength(1);
  expect(JSON.stringify(mocks.host.mock.calls)).not.toContain("旧步骤提问");
});

it("captures transport for the picked agent and invalidates an older selection's in-flight send", async () => {
  mocks.resolve.mockResolvedValue({ threadId: "bound", defaultAgentId: "stage-agent", skillName: "理解", versionId: "v1" });
  const referencePanel = document.createElement("div");
  const draw = (ready: boolean) => <ProjectAidtChat projectId="p" step={AIDT_STEPS[0]} entityId="card" thread={null}
    sharedContextReady={ready} referencePanel={referencePanel} guide={<p>进度</p>} />;
  const view = render(draw(true));
  const input = await screen.findByLabelText("native-unsent-input");
  fireEvent.change(input, { target: { value: "保留草稿" } });
  const captured = mocks.turn.mock.lastCall![0];
  expect(captured.forwardedProps.aidtContext).toMatchObject({ entityId: "card", stageId: 1 });
  act(() => mocks.pickAgent!("another-agent"));
  const other = mocks.turn.mock.lastCall![0];
  expect(other.forwardedProps).toEqual({});
  expect(other.isCurrent("bound")).toBe(true);
  expect(captured.isCurrent("bound")).toBe(false);
  act(() => captured.context.accepted({ runId: "stale-run", threadId: "bound", clientMessageId: null }));
  expect(mocks.receipt.mock.lastCall?.[0].runId).toBeNull();
  view.rerender(draw(false));
  expect(mocks.host.mock.lastCall![0]).toEqual({});
  act(() => mocks.pickAgent!("stage-agent"));
  expect(mocks.host.mock.lastCall![0]).toBeNull();
  expect(other.isCurrent("bound")).toBe(false);
  view.rerender(draw(true));
  expect(mocks.host.mock.lastCall![0]).toEqual(captured.forwardedProps);
  expect(screen.getByLabelText("native-unsent-input")).toBe(input);
  expect(input).toHaveValue("保留草稿");
  expect(mocks.resolve).toHaveBeenCalledTimes(1);
});
