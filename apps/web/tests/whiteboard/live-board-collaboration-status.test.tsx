import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WhiteboardConnectionState } from "@/lib/whiteboard-provider";
import { BoardSyncIndicator, type BoardSyncVisualState, type BoardSyncPhase } from "@/components/whiteboard/board-sync-indicator";

const harness = vi.hoisted(() => ({ push: vi.fn(), query: "", state: null as ((value: WhiteboardConnectionState) => void) | null, retry: vi.fn(), close: vi.fn(), update:vi.fn(), confirm:vi.fn(), readUndo:vi.fn(), clearUndo:vi.fn(), recordUndo:vi.fn(), organizeUndo:null as unknown, organizeOnUndone:null as null|(()=>void), editor:null as null|{organizeFitRequest?:unknown;followViewport:unknown;onViewportObserved?:(viewport:{x:number;y:number;zoom:number})=>void;onManualViewportChange:()=>void} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: harness.push }), useSearchParams:()=>new URLSearchParams(harness.query) }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ session: { userId: "owner-1" } }) }));
vi.mock("@/lib/live-whiteboard", () => ({ updateBoard: vi.fn(async (_id:string,input:{name:string}) => ({id:_id,name:input.name})), getBoard: vi.fn(async () => ({ id: "00000000-0000-4000-8000-000000000007", name: "协作板", ownerId: "owner-1", role: "owner", archived: false, createdAt: "2026-09-26T00:00:00.000Z", updatedAt: "2026-09-26T00:00:00.000Z" })) }));
vi.mock("@/lib/whiteboard-provider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/whiteboard-provider")>();
  return {
    ...actual,
    WhiteboardProvider: class { constructor(_doc: unknown, _id: string, callback: (value: WhiteboardConnectionState) => void) { harness.state = callback; } awareness() {} retryNow = harness.retry; close = harness.close; },
  };
});
vi.mock("@/components/whiteboard/collaborative-editor", () => ({ CollaborativeEditor: (props: { dockExtension?:React.ReactNode;backLabel?:string;onBack?:()=>void;status:string;syncState?:BoardSyncVisualState;syncPhase?:BoardSyncPhase;syncDetails?:string;onRetrySync?:()=>void;readOnly:boolean;commentsReadOnly:boolean;organizeFitRequest?:unknown;followViewport:unknown;onViewportObserved?:(viewport:{x:number;y:number;zoom:number})=>void;onManualViewportChange:()=>void }) => {harness.editor=props;return <div data-testid="editor-status" data-comments-readonly={String(props.commentsReadOnly)} data-sync-phase={props.syncPhase}>{props.status}<button onClick={props.onBack}>{props.backLabel ?? "返回白板列表"}</button><BoardSyncIndicator status={props.status} syncState={props.syncState} syncPhase={props.syncPhase} syncDetails={props.syncDetails} readOnly={props.readOnly} onRetry={props.onRetrySync}/>{props.dockExtension}</div>;} }));
vi.mock("@/components/whiteboard/board-organize-controls",()=>({BoardOrganizeControls:({onProposal,undo,onUndone}:{onProposal:(value:unknown)=>void;undo:unknown;onUndone:()=>void})=>{harness.organizeUndo=undo;harness.organizeOnUndone=onUndone;return <button onClick={()=>onProposal({proposalId:'local-proposal'})}>Generate test proposal</button>;}}));
vi.mock("@/components/whiteboard/board-presentation-controls",()=>({BoardPresentationControls:()=>null}));
vi.mock("@/lib/whiteboard-operation-client",()=>({readPresentation:vi.fn(async()=>({revision:3,presenterId:'presenter',followers:['owner-1'],viewport:{x:300,y:200,zoom:2}})),updatePresentation:(...args:unknown[])=>harness.update(...args),readAIProposal:vi.fn(),joinBoardRoom:vi.fn(),readBoardUndoReceipt:(...args:unknown[])=>harness.readUndo(...args),clearBoardUndoReceipt:(...args:unknown[])=>harness.clearUndo(...args),recordBoardUndoReceipt:(...args:unknown[])=>harness.recordUndo(...args),confirmAIProposal:(...args:unknown[])=>harness.confirm(...args),cancelAIProposal:vi.fn()}));

vi.mock("@/components/whiteboard/board-ai-proposal-panel",()=>({BoardAIProposalPanel:({onConfirm}:{onConfirm:()=>void})=><button onClick={onConfirm}>Confirm test proposal</button>}));
import { LiveBoard } from "@/components/whiteboard/live-board";
import { getBoard, updateBoard } from "@/lib/live-whiteboard";
import { readPresentation } from "@/lib/whiteboard-operation-client";
const online: WhiteboardConnectionState = { phase: "online", pending: 0, role: "owner", archived: false, peers: [], reason: null, epoch:1, retryAttempt: 0, duplicateAcks: 0, lastAckSequence: 12, lastAckReceipt:null };

beforeEach(() => { const undo={boardId:'00000000-0000-4000-8000-000000000007',proposalId:'00000000-0000-4000-8000-000000000008',operationId:'00000000-0000-4000-8000-000000000009',expectedRevision:{epoch:1,seq:13},createdAt:'2026-09-26T00:00:00.000Z'};harness.state = null; harness.retry.mockClear(); harness.close.mockClear();harness.update.mockReset().mockResolvedValue({revision:4,presenterId:"presenter",followers:[],viewport:{x:300,y:200,zoom:2}});harness.readUndo.mockReset().mockReturnValue(null);harness.clearUndo.mockReset();harness.recordUndo.mockReset().mockReturnValue(undo);harness.organizeUndo=null;harness.organizeOnUndone=null;harness.editor=null; });

it.each([
  ["projectId=project-1", "返回项目", "/projects/project-1?tab=research&sub=whiteboard"],
  ["", "返回白板列表", "/studio/board"],
])("returns to the correct destination with search %j", async (query, label, href) => {
  harness.query = query;
  render(<LiveBoard boardId="00000000-0000-4000-8000-000000000007" />);

  await screen.findByTestId("editor-status");
  fireEvent.click(screen.getByRole("button", { name: label }));
  expect(harness.push).toHaveBeenLastCalledWith(href);

  act(() => harness.state?.({ ...online, phase: "blocked", reason: "PROTOCOL_ERROR" }));
  await screen.findByTestId("denied");
  fireEvent.click(screen.getByRole("button", { name: label }));
  expect(harness.push).toHaveBeenCalledTimes(2);
  expect(harness.push).toHaveBeenLastCalledWith(href);
});

it.each(["", "guest=1"])("preserves provider-authoritative cloud sync through reconnect with search %j", async query => {
  harness.query = query;
  render(<LiveBoard boardId="00000000-0000-4000-8000-000000000007" />);
  await waitFor(() => expect(harness.state).not.toBeNull());
  expect(screen.queryByTestId("board-sync-banner")).toBeNull();
  expect(screen.getByTestId("board-sync-status")).toHaveAttribute("data-sync-state","connecting");
  expect(screen.getByTestId("board-editor-region")).toHaveClass("relative","overflow-hidden");
  expect(screen.getByTestId("editor-status")).toHaveTextContent("待确认修改会排队写入加密的本地存储，并按原操作 ID 重放。");
  act(()=>harness.state?.(online));
  await waitFor(()=>expect(screen.queryByTestId("board-sync-banner")).toBeNull());
  act(()=>harness.state?.({...online,pending:2}));
  expect(screen.getByTestId("board-sync-status")).toHaveAccessibleName("2 项修改等待服务器确认");
  expect(screen.getByTestId("board-sync-spinner")).toHaveClass("animate-spin");
  expect(screen.queryByTestId("board-sync-banner")).toBeNull();
  expect(screen.queryByTestId("board-retry-sync")).toBeNull();
  act(()=>harness.state?.({ ...online, phase: "offline", pending: 3, reason: "CONNECTION_LOST", retryAttempt: 2, duplicateAcks: 1 }));
  expect(await screen.findByTestId("editor-status")).toHaveTextContent("第 2 次重连 · 3 项修改待确认");
  expect(screen.getByTestId("board-sync-status")).toHaveAttribute("data-sync-state","offline");
  expect(screen.getByTestId("editor-status")).toHaveTextContent("已忽略 1 个重复确认");
  fireEvent.click(screen.getByTestId("board-retry-sync")); expect(harness.retry).toHaveBeenCalledOnce();
  expect(screen.getByTestId("editor-status")).toHaveAttribute("data-comments-readonly","true");
  act(()=>harness.state?.({ ...online, role:"commenter", pending: 0, appliedRevision: { epoch: 1, seq: 12 } }));
  expect(await screen.findByTestId("editor-status")).toHaveTextContent("已同步 · 序列 12");
  expect(screen.getByTestId("editor-status")).toHaveAttribute("data-comments-readonly","false");
  expect(screen.queryByTestId("board-sync-banner")).toBeNull();
});

it("ignores provider callbacks after unmount and closes only its provider", async () => {
  const { unmount } = render(<LiveBoard boardId="00000000-0000-4000-8000-000000000007" />);
  await waitFor(() => expect(harness.state).not.toBeNull());
  const callback = harness.state; unmount();
  act(() => callback?.({ ...online, pending: 1 }));
  expect(harness.close).toHaveBeenCalledOnce(); expect(screen.queryByTestId("editor-status")).toBeNull();
});

it("a failed initial HTTP503 read cannot show a saved cloud or start a writable provider", async () => {
  vi.mocked(getBoard).mockRejectedValueOnce(new Error("http_503"));
  render(<LiveBoard boardId="00000000-0000-4000-8000-000000000007" />);
  await screen.findByTestId("denied");
  expect(harness.state).toBeNull(); expect(screen.queryByTestId("editor-status")).toBeNull();
  expect(screen.queryByTestId("board-sync-status")).toBeNull();
});

it("rechecks access after a blocked session before letting the owner edit again", async () => {
  render(<LiveBoard boardId="00000000-0000-4000-8000-000000000007" />);
  await screen.findByTestId("editor-status");
  act(() => harness.state?.({ ...online, phase: "blocked", reason: "PROTOCOL_ERROR" }));
  vi.mocked(getBoard).mockRejectedValueOnce(new Error("http_403"));
  fireEvent.click(screen.getByRole("button", { name: "重新打开白板" }));
  await screen.findByTestId("denied");
  expect(screen.queryByTestId("editor-status")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "重新打开白板" }));
  await screen.findByTestId("editor-status");
  act(() => harness.state?.(online));
  expect(screen.getByTestId("editor-status")).toHaveAttribute("data-comments-readonly", "false");
});

afterEach(() => { cleanup(); harness.query = ""; harness.push.mockClear(); });
const pollingState={boardId:'00000000-0000-4000-8000-000000000007',roomId:'default',revision:3,presenterId:'presenter',followers:['owner-1'],viewport:{x:300,y:200,zoom:2},updatedAt:'2026-10-03T00:00:00.000Z'};
it('does not overlap presentation reads and aborts the owned read on unmount',async()=>{
 vi.useFakeTimers();let resolveRead!:(value:typeof pollingState)=>void;
 const original=vi.mocked(readPresentation).getMockImplementation();
 vi.mocked(readPresentation).mockClear().mockImplementation(()=>new Promise(resolve=>{resolveRead=resolve;}));
 try{
  const view=render(<LiveBoard boardId={pollingState.boardId}/>);
  await act(async()=>{await Promise.resolve();});
  const signal=vi.mocked(readPresentation).mock.calls[0]?.[2];expect(signal).toBeInstanceOf(AbortSignal);
  await act(async()=>{await vi.advanceTimersByTimeAsync(6000);});
  expect(readPresentation).toHaveBeenCalledTimes(1);
  view.unmount();expect(signal?.aborted).toBe(true);
  await act(async()=>{resolveRead(pollingState);await Promise.resolve();await vi.advanceTimersByTimeAsync(6000);});
  expect(readPresentation).toHaveBeenCalledTimes(1);expect(screen.queryByTestId('editor-status')).toBeNull();
 }finally{cleanup();if(original)vi.mocked(readPresentation).mockImplementation(original);vi.useRealTimers();}
});
it('aborts the old board read and cannot publish its late state after a board change',async()=>{
 const original=vi.mocked(readPresentation).getMockImplementation();let resolveOld!:(value:typeof pollingState)=>void;
 vi.mocked(readPresentation).mockClear().mockImplementationOnce(()=>new Promise(resolve=>{resolveOld=resolve;})).mockResolvedValue({...pollingState,followers:[]});
 try{
  const view=render(<LiveBoard boardId={pollingState.boardId}/>);await screen.findByTestId('editor-status');
  const oldSignal=vi.mocked(readPresentation).mock.calls[0]?.[2];
  view.rerender(<LiveBoard boardId="00000000-0000-4000-8000-000000000008"/>);
  await waitFor(()=>expect(readPresentation).toHaveBeenCalledTimes(2));expect(oldSignal?.aborted).toBe(true);
  await act(async()=>{resolveOld(pollingState);await Promise.resolve();});
  expect(harness.editor?.followViewport).toBeNull();
 }finally{cleanup();if(original)vi.mocked(readPresentation).mockImplementation(original);}
});
it('keeps abort quiet but marks a real failed presentation read unavailable',async()=>{
 vi.useFakeTimers();const original=vi.mocked(readPresentation).getMockImplementation();
 vi.mocked(readPresentation).mockClear().mockResolvedValue(pollingState);
 try{
  render(<LiveBoard boardId={pollingState.boardId}/>);await act(async()=>{await Promise.resolve();await Promise.resolve();});
  expect(harness.editor?.followViewport).toEqual(pollingState.viewport);
  vi.mocked(readPresentation).mockRejectedValueOnce(new DOMException('Aborted','AbortError'));
  await act(async()=>{await vi.advanceTimersByTimeAsync(2000);});expect(harness.editor?.followViewport).toEqual(pollingState.viewport);
  vi.mocked(readPresentation).mockRejectedValueOnce(new Error('read failed'));
  await act(async()=>{await vi.advanceTimersByTimeAsync(2000);});expect(harness.editor?.followViewport).toBeNull();
 }finally{cleanup();if(original)vi.mocked(readPresentation).mockImplementation(original);vi.useRealTimers();}
});
it('manual navigation suppresses followed viewport immediately and sends authoritative leave-follow',async()=>{
 render(<LiveBoard boardId="00000000-0000-4000-8000-000000000007"/>);
 await waitFor(()=>expect(harness.editor?.followViewport).toEqual({x:300,y:200,zoom:2}));
 act(()=>harness.editor?.onManualViewportChange());
 expect(harness.editor?.followViewport).toBeNull();
 await waitFor(()=>expect(harness.update).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000007','default',{type:'leave-follow',actorId:'owner-1',expectedRevision:3},null));
});

it('only schedules local viewport fit after successful confirmation, never when preview arrives',async()=>{
 harness.confirm.mockResolvedValue({undoReceipt:{expectedRevision:{epoch:1,seq:13}}});
 render(<LiveBoard boardId="00000000-0000-4000-8000-000000000007"/>);
 await screen.findByText('Generate test proposal');
 expect(harness.editor?.organizeFitRequest).toBeNull();
 fireEvent.click(screen.getByText('Generate test proposal'));
 expect(harness.editor?.organizeFitRequest).toBeNull();
 fireEvent.click(screen.getByText('Confirm test proposal'));
 await waitFor(()=>expect(harness.editor?.organizeFitRequest).toEqual({id:expect.any(String),proposal:{proposalId:'local-proposal'}}));
});

it('restores the last server-authorized AI undo target after the board remounts',async()=>{
 const undo={boardId:'00000000-0000-4000-8000-000000000007',proposalId:'00000000-0000-4000-8000-000000000008',operationId:'00000000-0000-4000-8000-000000000009',expectedRevision:{epoch:1,seq:13},createdAt:'2026-09-26T00:00:00.000Z'};
 harness.readUndo.mockReturnValue(undo);
 render(<LiveBoard boardId="00000000-0000-4000-8000-000000000007"/>);
 await screen.findByText('Generate test proposal');
 await waitFor(()=>expect(harness.organizeUndo).toEqual(undo));
 expect(harness.readUndo).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000007');
 act(()=>harness.organizeOnUndone?.());
 expect(harness.clearUndo).toHaveBeenCalledWith(undo.boardId,undo.operationId);
 await waitFor(()=>expect(harness.organizeUndo).toBeNull());
});

it('acknowledges a delayed presentation before publishing viewport under the committed role',async()=>{
 vi.useFakeTimers();const original=vi.mocked(readPresentation).getMockImplementation();
 let resolveRead!:(value:typeof pollingState)=>void;
 vi.mocked(readPresentation).mockImplementationOnce(()=>new Promise(resolve=>{resolveRead=resolve;}));
 try{
  render(<LiveBoard boardId={pollingState.boardId}/>);
  await act(async()=>{await Promise.resolve();await Promise.resolve();});
  const region=screen.getByTestId('board-editor-region');
  act(()=>harness.editor?.onViewportObserved?.({x:0,y:0,zoom:1.1}));
  await act(async()=>{await vi.advanceTimersByTimeAsync(100);});expect(harness.update).not.toHaveBeenCalled();
  expect(region).toHaveAttribute('data-presentation-revision','');
  await act(async()=>{resolveRead({...pollingState,revision:7,presenterId:'owner-1',followers:[]});await Promise.resolve();});
  expect(region).toHaveAttribute('data-presentation-revision','7');
  expect(region).toHaveAttribute('data-presentation-presenter','owner-1');
  expect(region).toHaveAttribute('data-presentation-following','false');
  act(()=>harness.editor?.onViewportObserved?.({x:0,y:0,zoom:1.2}));
  await act(async()=>{await vi.advanceTimersByTimeAsync(100);});
  expect(harness.update).toHaveBeenCalledWith(pollingState.boardId,'default',{type:'viewport',actorId:'owner-1',expectedRevision:7,viewport:{x:0,y:0,zoom:1.2}},null);
 }finally{cleanup();if(original)vi.mocked(readPresentation).mockImplementation(original);vi.useRealTimers();}
});

it("persists an editor title change through the board API",async()=>{
 render(<LiveBoard boardId="00000000-0000-4000-8000-000000000007"/>);
 await waitFor(()=>expect(harness.state).not.toBeNull());
 act(()=>harness.state?.(online));
 const editor=harness.editor as unknown as {onTitleChange?:(name:string)=>void};
 expect(editor.onTitleChange).toBeTypeOf('function');
 await act(async()=>editor.onTitleChange?.('新白板名称'));
 expect(updateBoard).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000007',{name:'新白板名称'});
});
