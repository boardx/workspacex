'use client';
import { useI18n } from '@/lib/i18n/provider';
import { useBrowserTitle } from "@/components/system/browser-title";
import {createWhiteboardReceiptObserver} from '../../lib/whiteboard-provider-observer';
import {readBoardArtifactFocus} from './use-board-artifact-focus';
import type {BoardOrganizeFitRequest} from './use-board-organize-fit';
import {BoardOrganizeControls} from './board-organize-controls';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter,useSearchParams } from 'next/navigation';
import type {WhiteboardAIProposal,WhiteboardPresentationState} from '@repo/contracts/whiteboard-operation';
import type * as Y from 'yjs';
import { createWhiteboardDocument } from '@repo/whiteboard-core';
import { getBoard, updateBoard, type Board } from '@/lib/live-whiteboard';
import {
  applyYDocUpdateBase64,
  getGuestWhiteboard,
  isGuestBoardId,
  renameGuestWhiteboard,
  saveGuestWhiteboardYDoc,
  toGuestBoardSummary,
} from '@/lib/guest-whiteboard-persistence';
import { WhiteboardProvider, whiteboardCommandRevision, type WhiteboardConnectionState } from '@/lib/whiteboard-provider';
import { CollaborativeEditor } from './collaborative-editor';
import { useOptionalSession } from '@/components/session/session-provider';
import { projectResearchHref } from "@/components/project/project-links";
import { Button } from '@/components/ui/button';
import {BoardAIProposalPanel} from './board-ai-proposal-panel';import{BoardPresentationControls}from'./board-presentation-controls';import{cancelAIProposal,clearBoardUndoReceipt,confirmAIProposal,joinBoardRoom,readAIProposal,readBoardUndoReceipt,readPresentation,recordBoardUndoReceipt,updatePresentation,type BoardAIUndoTarget}from'@/lib/whiteboard-operation-client';
import { BoardImportPanel } from './board-import-panel';
const initial: WhiteboardConnectionState = { phase: 'connecting', pending: 0, role: 'viewer', archived: false, epoch: null, peers: [], reason: null, retryAttempt: 0, duplicateAcks: 0, lastAckSequence: null, lastAckReceipt:null };
export function LiveBoard({ boardId, stickyDraft, onSelectionChange, onExit }: {
  boardId: string;
  stickyDraft?: { id: string; text: string };
  onSelectionChange?: (ids: string[]) => void;
  /** Embedded hosts own navigation and keep their document title. */
  onExit?: () => void;
}) {
  const { locale, t } = useI18n();
  const english = locale === "en";
  const router = useRouter();
  const search=useSearchParams();
  const artifactFocus=onExit ? null : readBoardArtifactFocus(search);
  const session = useOptionalSession();
  const isGuestMode =
    isGuestBoardId(boardId) ||
    session?.session?.sessionToken === 'guest-local-offline' ||
    search.get('guest') === '1';
  const providerRef = useRef<WhiteboardProvider | null>(null);
  const readCommandRevision = useCallback(() => providerRef.current?.commandRevision() ?? null, []);
  const awareness = useCallback((cursor: {x:number;y:number}|null, selected:string[], editingObjectId: string | null,collaboration:{viewport:{centerX:number;centerY:number;zoom:number;revision:number};presenting:boolean;followingActorId:string|null},pointer?:Parameters<WhiteboardProvider["awareness"]>[4]) => providerRef.current?.awareness(cursor,selected,editingObjectId,collaboration,pointer), []);
  const handleSelectionChange = useCallback((ids: string[]) => { setSelectedIds(ids); onSelectionChange?.(ids); }, [onSelectionChange]);
  const [organizeFitRequest,setOrganizeFitRequest]=useState<BoardOrganizeFitRequest|null>(null);
  const renamePending = useRef(false);
  const renameBoard = async (name: string) => {
    if (isGuestMode) {
      if (!name.trim() || name.trim() === board?.name) return;
      const updated = renameGuestWhiteboard(window.localStorage, boardId, name.trim());
      if (updated) setBoard(toGuestBoardSummary(updated));
      return;
    }
    if (renamePending.current || state.phase !== "online" || !["owner", "editor"].includes(state.role) || state.archived || !name.trim() || name.trim() === board?.name) return;
    renamePending.current = true;
    try { setBoard(await updateBoard(boardId, { name: name.trim() })); setProposalError(""); }
    catch { setProposalError("白板重命名失败，请重试。"); }
    finally { renamePending.current = false; }
  };
  const [importOpen,setImportOpen]=useState(false);
  const [followSuppressed,setFollowSuppressed]=useState(false);
  const [proposalError,setProposalError]=useState('');
  const [selectedIds,setSelectedIds]=useState<string[]>([]),[aiUndo,setAIUndo]=useState<BoardAIUndoTarget|null>(null);
  const [board, setBoard] = useState<Board | null>(null), [doc, setDoc] = useState<Y.Doc | null>(null);
  const [state, setState] = useState(initial), [failed, setFailed] = useState(false);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  useBrowserTitle(onExit || failed || state.phase === "blocked" ? null : board?.name);
  const [proposal,setProposal]=useState<WhiteboardAIProposal|null>(null),[proposalBusy,setProposalBusy]=useState(false),[presentation,setPresentation]=useState<WhiteboardPresentationState|null>(null),[roomActorId,setRoomActorId]=useState<string|null>(null),[roomReconnectToken,setRoomReconnectToken]=useState<string|null>(null);
  const presentationRef=useRef<WhiteboardPresentationState|null>(null),dispatchTail=useRef(Promise.resolve()),viewportTimer=useRef<ReturnType<typeof setTimeout>|null>(null),pendingViewport=useRef<{x:number;y:number;zoom:number}|null>(null);
  const roomId=onExit ? 'default' : search.get('room')??'default';
  const proposalId=onExit ? null : search.get('proposal'),deviceId=onExit ? null : search.get('device');
  useEffect(()=>{let active=true;if(!isGuestMode&&proposalId)void readAIProposal(boardId,proposalId).then(value=>{if(active)setProposal(value)}).catch(()=>{});return()=>{active=false};},[boardId,isGuestMode,proposalId]);
  useEffect(()=>{
    if(isGuestMode){setPresentation(null);return;}
    const controller=new AbortController();let inFlight=false;
    const refresh=async()=>{
      if(controller.signal.aborted||inFlight)return;
      inFlight=true;
      try{const value=await readPresentation(boardId,roomId,controller.signal);if(!controller.signal.aborted)setPresentation(value);}
      catch(error){if(!controller.signal.aborted&&!(error instanceof DOMException&&error.name==='AbortError'))setPresentation(null);}
      finally{inFlight=false;}
    };
    void refresh();const timer=setInterval(()=>void refresh(),2000);
    return()=>{clearInterval(timer);controller.abort();};
  },[boardId,isGuestMode,roomId]);
  useEffect(()=>{let active=true;if(isGuestMode||!deviceId){setRoomReconnectToken(null);return;}const key=`board-room:${boardId}:${roomId}:${deviceId}`,reconnectToken=sessionStorage.getItem(key)??undefined;void joinBoardRoom(boardId,{roomId,deviceId,deviceKind:'meeting-display',...(reconnectToken?{reconnectToken}:{})}).then(identity=>{if(!active)return;sessionStorage.setItem(key,identity.reconnectToken);setRoomActorId(identity.actorId);setRoomReconnectToken(identity.reconnectToken)}).catch(()=>{if(active){setRoomActorId(null);setRoomReconnectToken(null)}});return()=>{active=false};},[boardId,isGuestMode,roomId,deviceId]);
  useEffect(() => {
    let active = true; const document = createWhiteboardDocument(); let provider: WhiteboardProvider | undefined;
    setOrganizeFitRequest(null); setDoc(null); setBoard(null); setFailed(false); setState(initial); setAIUndo(isGuestMode ? null : readBoardUndoReceipt(boardId)); setSelectedIds([]); setProposal(null); setProposalError('');setImportOpen(false);setFollowSuppressed(false);
    if (isGuestMode) {
      const existing = getGuestWhiteboard(window.localStorage, boardId);
      if (existing?.ydocUpdateBase64) {
        applyYDocUpdateBase64(document, existing.ydocUpdateBase64);
      }
      const saved = existing ?? saveGuestWhiteboardYDoc(window.localStorage, boardId, document, '本地离线白板');
      setBoard(toGuestBoardSummary(saved));
      setDoc(document);
      setState({
        ...initial,
        phase: 'online',
        role: 'editor',
        archived: false,
      });
      const persistUpdate = () => {
        if (!active) return;
        saveGuestWhiteboardYDoc(window.localStorage, boardId, document);
      };
      document.on('update', persistUpdate);
      return () => {
        active = false;
        document.off('update', persistUpdate);
        saveGuestWhiteboardYDoc(window.localStorage, boardId, document);
        document.destroy();
      };
    }
    void getBoard(boardId).then(resource => {
      if (!active) return; setBoard(resource); setDoc(document);
      provider = new WhiteboardProvider(document, boardId, value => { if (active) setState(value); },undefined,createWhiteboardReceiptObserver());
      providerRef.current = provider;
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; provider?.close(); if(providerRef.current===provider)providerRef.current=null; document.destroy(); };
  }, [boardId, connectionAttempt, isGuestMode]);
  const projectId = search.get('projectId');
  const backHref = projectId ? projectResearchHref(projectId, 'whiteboard') : '/studio/board';
  const backLabel = onExit ? (english ? 'Close board' : '收起白板') : projectId ? t('workflows.back') : english ? 'Back to boards' : '返回白板列表';
  const back = onExit ?? (() => router.push(backHref));
  const serverRevision = whiteboardCommandRevision(state);
  const status = isGuestMode ? '本地离线已保存' : state.phase === 'connecting' ? '正在连接' : state.phase === 'offline' ? `连接中断 · 第 ${state.retryAttempt} 次重连 · ${state.pending} 项修改待确认` : state.pending ? `${state.pending} 项修改等待服务器确认` : !serverRevision ? '正在同步服务器已确认的修改' : `已同步${state.lastAckSequence === null ? '' : ` · 序列 ${state.lastAckSequence}`}`;
  // Commit the input guard before the presentation readiness attributes become observable.
  useLayoutEffect(()=>{presentationRef.current=presentation;},[presentation]);
  const actorId=roomActorId??session?.session?.userId??'',displayActorId=`room:${roomId}:meeting-room-display`;
  const dispatchPresentation=useCallback((command:Record<string,unknown>)=>{dispatchTail.current=dispatchTail.current.then(async()=>{let current=presentationRef.current;if(!current||!actorId)return;try{const next=await updatePresentation(boardId,roomId,{...command,actorId,expectedRevision:current.revision},roomReconnectToken);presentationRef.current=next;setPresentation(next);}catch{current=await readPresentation(boardId,roomId);presentationRef.current=current;setPresentation(current);const next=await updatePresentation(boardId,roomId,{...command,actorId,expectedRevision:current.revision},roomReconnectToken);presentationRef.current=next;setPresentation(next);}}).catch(()=>undefined);},[actorId,boardId,roomId,roomReconnectToken]);
  const leaveRoomFollow=useCallback(()=>{if(presentationRef.current?.followers.includes(actorId)){setFollowSuppressed(true);dispatchPresentation({type:'leave-follow'});}},[actorId,dispatchPresentation]);
  const observeViewport=useCallback((viewport:{x:number;y:number;zoom:number})=>{if(presentationRef.current?.presenterId!==actorId)return;pendingViewport.current=viewport;if(viewportTimer.current)return;viewportTimer.current=setTimeout(()=>{viewportTimer.current=null;const next=pendingViewport.current;pendingViewport.current=null;if(next)dispatchPresentation({type:'viewport',viewport:next});},100);},[actorId,dispatchPresentation]);
  useEffect(()=>()=>{if(viewportTimer.current)clearTimeout(viewportTimer.current);},[]);
  const applyProposal=async()=>{if(!proposal)return;setProposalBusy(true);try{const receipt=await confirmAIProposal(proposal,crypto.randomUUID()),undo=recordBoardUndoReceipt(proposal,receipt);setOrganizeFitRequest({id:crypto.randomUUID(),proposal});setAIUndo(undo);setProposal(null);setProposalError('');}catch(error){setProposalError(error instanceof Error&&error.message==='BOARD_OPERATION_CONFLICT'?'白板已变化，未应用 AI 修改，请重新生成。':'AI 修改尚未确认，请重试。');}finally{setProposalBusy(false);}};const rejectProposal=async()=>{if(!proposal)return;setProposalBusy(true);try{await cancelAIProposal(proposal);setProposal(null);setProposalError('');}catch{setProposalError('取消尚未确认，请重试。');}finally{setProposalBusy(false);}};
  if (failed || state.phase === 'blocked') return <section data-testid="denied" className="p-6"><h1 className="text-20 font-semibold">{english ? "Board unavailable" : "无法继续访问白板"}</h1><p className="my-3 text-14">{english ? "Your access, session, or sync state changed. Reopen the board to check your current access. Unconfirmed changes may not have been saved." : "权限、会话或同步状态已改变。请重新打开白板以确认当前权限。未确认的修改不能视为已保存。"}</p><Button onClick={() => setConnectionAttempt(attempt => attempt + 1)}>{english ? "Reopen board" : "重新打开白板"}</Button> <Button variant="outline" onClick={back}>{backLabel}</Button></section>;
  if (!doc || !board) return <p data-testid="loading" role="status" className="p-6">{english ? "Loading board…" : "正在读取白板…"}</p>;
  const syncPhase = isGuestMode ? 'synced' : state.phase !== 'online' ? state.phase : serverRevision ? 'synced' : 'pending';
  const pendingStorage = isGuestMode
    ? '本地离线模式：所有白板绘制与修改自动保存至本地存储，登录后可一键认领上云。'
    : state.durableOutbox === false
      ? '此浏览器无法保留离线队列。请保持白板打开，直到修改同步。'
      : '待确认修改会排队写入加密的本地存储，并按原操作 ID 重放。';
  const syncDetails = `${pendingStorage} 在线成员 ${state.peers.length}${state.duplicateAcks ? ` · 已忽略 ${state.duplicateAcks} 个重复确认` : ''}`;
  const queueLimitNotice = english
    ? 'The offline edit queue is full. Reconnect and wait for pending edits to sync before retrying.'
    : '离线修改队列已满。请重新连接，等待待确认的修改同步后再试。';
  return <div className="relative flex h-full min-h-0 flex-col">{state.localWriteLimited ? <p role="status" data-testid="board-queue-limit" className="shrink-0 border-b border-border bg-background px-4 py-2 text-13">{queueLimitNotice}</p> : null}{importOpen&&<div className="fixed inset-0 z-[70] pointer-events-none [&>aside]:pointer-events-auto"><BoardImportPanel boardId={boardId} expectedEpoch={state.epoch??1} onClose={()=>setImportOpen(false)}/></div>}<div data-testid="board-editor-region"
    data-presentation-board={presentation?.boardId??''} data-presentation-room={presentation?.roomId??''}
    data-presentation-revision={presentation?.revision??''} data-presentation-actor={actorId}
    data-presentation-presenter={presentation?.presenterId??''}
    data-presentation-following={String(!followSuppressed&&Boolean(presentation?.followers.includes(actorId)))} className="relative min-h-0 flex-1 overflow-hidden"><CollaborativeEditor stickyDraft={stickyDraft} artifactFocus={artifactFocus} presentationControls={presentation?<BoardPresentationControls inline state={presentation} actorId={actorId} canPresent={!state.archived&&['owner','editor'].includes(state.role)} handoffTargetActorId={deviceId?undefined:displayActorId} onClaim={()=>void dispatchPresentation({type:'claim-presenter'})} onRelease={()=>void dispatchPresentation({type:'release-presenter'})} onFollow={()=>{setFollowSuppressed(false);dispatchPresentation({type:'follow'});}} onLeave={leaveRoomFollow} onHandoff={toActorId=>void dispatchPresentation({type:'handoff',toActorId})}/>:null} organizeFitRequest={organizeFitRequest} dockExtension={<BoardOrganizeControls doc={doc} boardId={boardId} selectedIds={selectedIds} readOnly={state.phase!=='online' || !['owner','editor'].includes(state.role) || state.archived} onProposal={setProposal} undo={aiUndo} onUndone={()=>{if(aiUndo)clearBoardUndoReceipt(boardId,aiUndo.operationId);setAIUndo(null);setOrganizeFitRequest(null);}}/>} boardId={boardId} clientId={`yjs-${doc.clientID.toString(36)}`} doc={doc} onSelectionChange={handleSelectionChange} title={board.name} onTitleChange={renameBoard} status={status} syncPhase={syncPhase} syncDetails={syncDetails} onRetrySync={()=>providerRef.current?.retryNow()} serverRevision={serverRevision} readCommandRevision={readCommandRevision} lastAckSequence={state.lastAckSequence} lastAckReceipt={state.lastAckReceipt} role={state.role} commentsReadOnly={state.phase!=='online'||state.role==='viewer'||state.archived} readOnly={state.phase === 'connecting' || !['owner','editor'].includes(state.role) || state.archived} onBack={back} backLabel={backLabel} onImport={()=>setImportOpen(true)} currentUserId={session?.session?.userId} peers={state.peers} onAwareness={awareness} followViewport={!followSuppressed&&presentation?.followers.includes(actorId)?presentation.viewport:null} onViewportObserved={observeViewport} onManualViewportChange={leaveRoomFollow}/></div>{proposalError?<p role="alert" className="fixed right-4 top-12 z-50 rounded-lg bg-card p-2">{proposalError}</p>:null}{proposal?<BoardAIProposalPanel proposal={proposal} busy={proposalBusy} onConfirm={()=>void applyProposal()} onCancel={()=>void rejectProposal()}/>:null}</div>;
}
