import * as React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ProjectAidtChat } from "@/features/aidt/components/project-aidt-chat";
import type { AidtStepChat } from "@/features/aidt/lib/live-aidt-step-chat";
import { useHostRunContext } from "@/lib/chat/host-run-context";
import { useChatHostReturnHref } from "@/lib/chat/chat-host-navigation";
import { AIDT_STEPS } from "@/lib/project-aidt";
const mocks = vi.hoisted(() => ({ enabled: true, resolve: vi.fn(), createLatest: vi.fn(), loadContext: vi.fn(), loadSharedContext: vi.fn(), loadReturnContext: vi.fn(), shell: vi.fn(), returnHref: vi.fn(), context: vi.fn(), host: vi.fn(), turn:vi.fn(), receipt:vi.fn(), session: { currentOrgId: "o", userId: "u", sessionToken: "token" } }));
vi.mock("@/features/aidt/lib/aidt-module-config", () => ({ isAidtModuleEnabled: () => mocks.enabled }));
vi.mock("@/features/aidt/lib/live-aidt-step-chat", () => ({ resolveAidtStepChat: mocks.resolve, createAidtStepChatWithLatest: mocks.createLatest, AidtStepChatChoiceError: class extends Error {} }));
vi.mock("@/features/aidt/lib/aidt-chat-saved-context", async (original) => ({ ...await original<typeof import("@/features/aidt/lib/aidt-chat-saved-context")>(), loadAidtSavedChatContext: mocks.loadContext }));
vi.mock("@/features/aidt/lib/aidt-chat-shared-context", async (original) => ({ ...await original<typeof import("@/features/aidt/lib/aidt-chat-shared-context")>(), loadAidtSharedChatContext: mocks.loadSharedContext }));
vi.mock("@/features/aidt/lib/aidt-chat-return-context", async (original) => ({ ...await original<typeof import("@/features/aidt/lib/aidt-chat-return-context")>(), loadAidtReturnChatContext: mocks.loadReturnContext }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ session: mocks.session }), useSession: () => ({ session: mocks.session }) }));
vi.mock("@copilotkit/react-core/v2", () => ({ useAgentContext: mocks.context }));
vi.mock("@/features/aidt/components/aidt-run-context-receipt",()=>({AidtRunContextReceipt:(props:any)=>{mocks.receipt(props);return props.runId?<div data-testid="observed-run-receipt">{props.runId}</div>:null;}}));
vi.mock("@/components/chat/copilotkit-v2-shell", () => ({ CopilotKitV2Shell: function NativeShellStub(props: Record<string, unknown>) { mocks.shell(props); const host=useHostRunContext({orgId:mocks.session.currentOrgId,userId:mocks.session.userId,sessionToken:mocks.session.sessionToken,projectId:props.projectId as string,threadId:props.initialThreadId as string}); try { const turn=host.capture();mocks.turn(turn);mocks.host(turn.forwardedProps); } catch { mocks.host(null); } mocks.returnHref(useChatHostReturnHref(props.projectId as string)); return <div data-testid="chat-shell"><textarea aria-label="native-unsent-input" defaultValue="" /></div>; } }));
vi.mock("@/app/chat/copilotkit-v2/copilotkit-v2-providers", () => ({ CopilotKitV2Providers: ({ children }: React.PropsWithChildren) => children }));

beforeEach(() => { vi.clearAllMocks(); mocks.enabled = true; mocks.session = { currentOrgId: "o", userId: "u", sessionToken: "token" }; mocks.loadReturnContext.mockResolvedValue({ status: "ready", items: [], issues: [] }); mocks.loadSharedContext.mockResolvedValue({ status: "ready", items: [], issues: [] }); mocks.loadContext.mockResolvedValue({ status: "ready", items: [], issues: [] }); window.history.replaceState(null, "", "/aidt/p?step=1"); });

// Independent QA: the real host provider must refuse capture while owner proof is pending.
it("blocks native host capture until exact owning return proof is ready, then preserves both coordinates", async () => {
  let finish!: (value: {status: string; items: readonly object[]; issues: readonly object[]}) => void;
  mocks.resolve.mockResolvedValue({threadId:"entity-thread",skillName:"共情用户",versionId:"pin-v1"});
  mocks.loadReturnContext.mockImplementationOnce(() => new Promise(resolve => {finish=resolve;}));
  window.history.replaceState(null,"","/aidt/p?step=2&entity=interview-A&returnEntity=test-A&returnRevision=9");
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} entityId="interview-A" entityRevision={4} returnEntity="test-A" returnRevision="9" />);
  await screen.findByTestId("chat-shell");
  expect(mocks.host).toHaveBeenLastCalledWith(null);
  expect(mocks.turn).not.toHaveBeenCalled();
  expect(mocks.loadReturnContext).toHaveBeenCalledWith(expect.objectContaining({projectId:"p",currentStage:2,returnEntity:"test-A",returnRevision:"9",sessionToken:"token"}));
  await act(async () => {finish({status:"ready",items:[],issues:[]});});
  await waitFor(() => expect(mocks.host).toHaveBeenLastCalledWith({aidtContext:{schemaVersion:1,projectId:"p",purpose:"stage",stageId:2,entityId:"interview-A",stageRevisions:[{stageId:2,revision:4}],returnRevision:9}}));
  expect(mocks.turn).toHaveBeenCalled();
  const threadPath=mocks.shell.mock.calls.at(-1)![0].threadPath as (thread:string|null)=>string;
  const next=new URL(threadPath("entity-thread"),"https://workspace.invalid");
  expect(next.searchParams.get("returnEntity")).toBe("test-A");
  expect(next.searchParams.get("returnRevision")).toBe("9");
  expect(next.searchParams.get("entity")).toBe("interview-A");
});
it("keeps failed return ownership proof blocked rather than downgrading to ordinary Chat", async () => {
  mocks.resolve.mockResolvedValue({threadId:"entity-thread",skillName:"共情用户",versionId:"pin-v1"});
  mocks.loadReturnContext.mockResolvedValue({status:"failed",items:[],issues:[{stageNumber:6,reason:"reflection-mismatch"}]});
  window.history.replaceState(null,"","/aidt/p?step=2&entity=interview-A&returnEntity=test-B&returnRevision=9");
  render(<ProjectAidtChat projectId="p" step={AIDT_STEPS[1]} thread={null} entityId="interview-A" returnEntity="test-B" returnRevision="9" />);
  await screen.findByTestId("chat-shell");
  await waitFor(() => expect(mocks.loadReturnContext).toHaveBeenCalled());
  expect(mocks.host).toHaveBeenLastCalledWith(null);
  expect(mocks.turn).not.toHaveBeenCalled();
});
