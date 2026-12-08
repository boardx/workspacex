'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as Y from 'yjs';
import { mindmapStateVector, readObjects, WhiteboardMindmapCommand, type WhiteboardObject } from '@repo/whiteboard-core';
import { WhiteboardOperationReceipt, type WhiteboardOperationReceipt as Receipt } from '@repo/contracts/whiteboard-operation';
import { useOptionalSession } from '@/components/session/session-provider';
import { apiRequest } from '@/lib/api-client';
import { executeBoardOperation } from '@/lib/whiteboard-operation-client';
import { planBoardMindmap, type MindmapAction } from './board-mindmap-planner';

type Revision = { epoch: number; seq: number };
type TopicAddition = Extract<MindmapAction, { action: 'add-child' | 'add-sibling' }>;
export type PendingMindmapTitle = { id: string; original: string; text: string };
type PendingTopic = { action: TopicAddition; submittedText?: string };
type AwaitingOperation = {
  revision: Revision;
  selectedId: string | null;
  created?: { id: string; imported: boolean };
  localTopic?: PendingTopic;
};

function projectTopics(objects: readonly WhiteboardObject[], topics: readonly PendingTopic[]) {
  let projected = objects;
  for (const { action } of topics) {
    if (projected.some(object => object.id === action.id)) {
      projected = projected.map(object => object.id === action.id ? { ...object, text: action.text } : object);
    } else {
      projected = planBoardMindmap(projected, action).objects;
    }
  }
  return projected;
}

export function useBoardMindmap(input: { boardId: string; doc: Y.Doc; readOnly: boolean; role: 'owner'|'editor'|'commenter'|'viewer'; revision: Revision|null; readCommandRevision?: () => Revision | null; canQueueWhileSyncing?: boolean; onSelection: (ids: string[]) => void; onNotice: (message: string) => void; objects?: readonly WhiteboardObject[]; onCreatedTopic?: (id: string, imported: boolean, localObject?: WhiteboardObject) => void; onTopicTitles?: (titles: PendingMindmapTitle[]) => boolean; onTopicDrafts?: (drafts: string[]) => void }) {
  const { boardId, doc, onSelection, onNotice, revision: appliedRevision, readCommandRevision, canQueueWhileSyncing, readOnly, role, objects, onCreatedTopic, onTopicTitles, onTopicDrafts } = input;
  const session = useOptionalSession();
  const [busy, setBusy] = useState(false), [pendingRevision, setPendingRevision] = useState(0);
  const busyRef = useRef(false), scope = useRef(0);
  const undo = useRef<Receipt[]>([]), redo = useRef<Receipt[]>([]);
  const queuedHistory=useRef<'undo'|'redo'|null>(null);
  const historyAction=useRef<(direction:'undo'|'redo')=>Promise<boolean>>(async()=>false);
  const drainHistory=useCallback(()=>{const next=queuedHistory.current;queuedHistory.current=null;if(next)void historyAction.current(next);},[]);
  const awaiting = useRef<AwaitingOperation | null>(null);
  const [topics, setTopics] = useState<PendingTopic[]>([]);
  const queue = useRef<PendingTopic[]>([]);
  const confirmed = useRef<PendingMindmapTitle[]>([]);
  const updateQueue = useCallback((next: PendingTopic[]) => {
    queue.current = next;
    setTopics(next);
  }, []);
  const flushTitles = useCallback(() => {
    const titles = confirmed.current;
    confirmed.current = [];
    const changed = titles.filter(title => title.original !== title.text);
    return !changed.length || onTopicTitles?.(changed) !== false;
  }, [onTopicTitles]);
  const discardTopics = useCallback(() => {
    const drafts = queue.current.filter(topic => topic.action.text !== '新主题').map(topic => topic.action.text);
    updateQueue([]);
    flushTitles();
    if (drafts.length) onTopicDrafts?.(drafts);
  }, [flushTitles, onTopicDrafts, updateQueue]);
  const projectedObjects = useMemo(() => {
    if (!topics.length) return objects;
    try {
      const base = (objects ?? readObjects(doc)).map(object => {
        const title = confirmed.current.find(candidate => candidate.id === object.id && candidate.original === object.text);
        return title ? { ...object, text: title.text } : object;
      });
      return projectTopics(base, topics);
    } catch {
      // A concurrent structural change can invalidate a queued operation.
      // The authoritative dispatch reports the rejection and preserves drafts.
      return objects;
    }
  }, [doc, objects, topics]);
  const revisionRef = useRef(appliedRevision); revisionRef.current = appliedRevision;
  useEffect(() => { scope.current++; busyRef.current = false; setBusy(false); undo.current=[]; redo.current=[]; awaiting.current=null; queuedHistory.current=null; confirmed.current=[]; updateQueue([]); }, [updateQueue, boardId, doc, session?.session?.currentOrgId, session?.session?.userId]);
  const complete = useCallback((pending: AwaitingOperation) => {
    awaiting.current = null;
    busyRef.current = false;
    setBusy(false);
    if (pending.localTopic) {
      const { action, submittedText } = pending.localTopic;
      if (submittedText !== undefined) {
        confirmed.current.push({ id: action.id, original: submittedText, text: action.text });
      }
      updateQueue(queue.current.slice(1));
      if (queue.current.length) return;
      if (!flushTitles()) {
        queuedHistory.current = null;
        onNotice('主题已创建，未保存的主题文字已保留为草稿。');
        return;
      }
    } else {
      onSelection(pending.selectedId && readObjects(doc).some(object => object.id === pending.selectedId) ? [pending.selectedId] : []);
      if (pending.created) onCreatedTopic?.(pending.created.id, pending.created.imported);
    }
    onNotice('思维导图已由服务器保存。');
    drainHistory();
  }, [doc, drainHistory, flushTitles, onCreatedTopic, onNotice, onSelection, updateQueue]);
  useEffect(() => {
    const pending = awaiting.current, applied = appliedRevision;
    if (pending && applied && applied.epoch === pending.revision.epoch && applied.seq >= pending.revision.seq) complete(pending);
  }, [appliedRevision, complete]);
  useEffect(() => {
    const pending=awaiting.current;
    if(!pending)return;
    if(appliedRevision && appliedRevision.epoch!==pending.revision.epoch){awaiting.current=null;queuedHistory.current=null;busyRef.current=false;setBusy(false);discardTopics();onNotice('思维导图已提交，但白板恢复到了新版本，请刷新核对。');return;}
    const timer=setTimeout(()=>{if(awaiting.current===pending){awaiting.current=null;queuedHistory.current=null;busyRef.current=false;setBusy(false);discardTopics();onNotice('服务器已接受思维导图，当前同步尚未完成，请刷新核对；勿重复提交。');}},10_000);
    return()=>clearTimeout(timer);
  },[busy,pendingRevision,appliedRevision,onNotice,discardTopics]);
  const runServer = useCallback(async (action: MindmapAction, localTopic?: PendingTopic) => {
    const revision = readCommandRevision ? readCommandRevision() : revisionRef.current;
    if (busyRef.current || readOnly || !session?.session || !revision) return false;
    const currentScope = scope.current;
    busyRef.current=true; setBusy(true); onNotice('正在保存思维导图…');
    if (localTopic && 'text' in action) localTopic.submittedText = action.text;
    try {
      const vector = mindmapStateVector(doc), plan = planBoardMindmap(readObjects(doc), action);
      const command = WhiteboardMindmapCommand.parse({ action: plan.action, treeId: plan.treeId, expectedStateVector: vector, commands: plan.commands });
      // Never optimistically apply a structural Yjs update. Authority holds the
      // board head lock and rejects stale revisions before publishing one batch.
      const receipt = await executeBoardOperation({ apiVersion:'2026-09-01', requestId:crypto.randomUUID(), boardId, expectedRevision:revision,
        actor:{kind:'human',actorId:session.session.userId,orgId:session.session.currentOrgId,role:role,scopes:['board:read','board:write'],delegatedBy:null},
        commands:command.commands, mindmap:command, provenance:{source:action.action==='import-mermaid'?'import':'human',model:null,skill:null,sourceArtifactId:null,sourceRevision:null,layoutHash:null,inputObjectIds:[],}, });
      if(scope.current!==currentScope)return false;
      undo.current.push(receipt); redo.current=[];
      const created = action.action === 'create-root' || action.action === 'import-mermaid' || action.action === 'add-child' || action.action === 'add-sibling'
        ? { id: plan.selectedId!, imported: action.action === 'import-mermaid' } : undefined;
      const pending = { revision: receipt.revision, selectedId: plan.selectedId, created, localTopic };
      awaiting.current = pending;
      setPendingRevision(value => value + 1);
      const applied = revisionRef.current;
      if (applied?.epoch === receipt.revision.epoch && applied.seq >= receipt.revision.seq) complete(pending);
      return true;
    } catch(error) {
      if(scope.current===currentScope){queuedHistory.current=null;busyRef.current=false;setBusy(false);discardTopics();onNotice(error instanceof Error && (error.message.includes('CONFLICT') || error.message.includes('STALE'))?'思维导图未保存：其他成员已修改白板，请核对后重试。':`思维导图未保存：${error instanceof Error?error.message:'操作失败'}`);}
      return false;
    }
  }, [boardId, complete, discardTopics, doc, readCommandRevision, readOnly, role, onNotice, session]);
  useEffect(() => {
    const next = queue.current[0];
    if (next && !busyRef.current && appliedRevision) void runServer(next.action, next);
  }, [appliedRevision, runServer, topics]);
  const canAddTopic = !readOnly && Boolean(session?.session && (appliedRevision || canQueueWhileSyncing)) && (!busy || topics.length > 0);
  const run = useCallback(async (action: MindmapAction) => {
    if (action.action !== 'add-child' && action.action !== 'add-sibling') {
      return queue.current.length ? false : runServer(action);
    }
    if (readOnly || !session?.session || (!revisionRef.current && !canQueueWhileSyncing) || (busyRef.current && !queue.current.length)) return false;
    try {
      const current = projectTopics(readObjects(doc), queue.current);
      const plan = planBoardMindmap(current, action);
      updateQueue([...queue.current, { action }]);
      onSelection([action.id]);
      onCreatedTopic?.(action.id, false, plan.objects.find(object => object.id === action.id));
      return true;
    } catch (error) {
      onNotice(`无法新增主题：${error instanceof Error ? error.message : '操作失败'}`);
      return false;
    }
  }, [canQueueWhileSyncing, doc, onCreatedTopic, onNotice, onSelection, readOnly, runServer, session, updateQueue]);
  const editPendingTopic = useCallback((id: string, text: string) => {
    const topic = queue.current.find(item => item.action.id === id);
    if (topic) {
      topic.action = { ...topic.action, text };
      updateQueue([...queue.current]);
      return true;
    }
    const title = confirmed.current.find(item => item.id === id);
    if (!title) return false;
    title.text = text;
    updateQueue([...queue.current]);
    return true;
  }, [updateQueue]);
  const history = useCallback(async (direction:'undo'|'redo') => {
    if(readOnly)return false;
    if(busyRef.current || queue.current.length){queuedHistory.current??=direction;return true;}
    const source=direction==='undo'?undo:redo, target=direction==='undo'?redo:undo;
    const previous=source.current.at(-1);
    if(!previous)return false;
    if(!revisionRef.current)return true;
    const currentScope=scope.current;
    busyRef.current=true;setBusy(true);onNotice(direction==='undo'?'正在撤销思维导图…':'正在重做思维导图…');
    try{
      const receipt=WhiteboardOperationReceipt.parse(await apiRequest(`/v1/whiteboards/${encodeURIComponent(boardId)}/operations/${previous.operationId}/undo`,{method:'POST',body:{expectedRevision:previous.revision}}));
      if(scope.current!==currentScope)return true;
      source.current.pop();target.current.push(receipt);awaiting.current={revision:receipt.revision,selectedId:null};setPendingRevision(value=>value+1);
      const applied=revisionRef.current;if(applied?.epoch===receipt.revision.epoch&&applied.seq>=receipt.revision.seq){awaiting.current=null;busyRef.current=false;setBusy(false);onSelection([]);onNotice('思维导图历史操作已保存。');drainHistory();}
    }catch(error){if(scope.current===currentScope){queuedHistory.current=null;busyRef.current=false;setBusy(false);onNotice(`思维导图历史操作未应用：${error instanceof Error?error.message:'操作失败'}`);}}
    return true;
  }, [boardId,readOnly,onNotice,onSelection,drainHistory]);
  historyAction.current=history;
  return {busy: busy || topics.length > 0, canAddTopic, projectedObjects, editPendingTopic, isPendingTopic: (id: string) => topics.some(topic => topic.action.id === id) || confirmed.current.some(title => title.id === id), run,undo:()=>history('undo'),redo:()=>history('redo'),hasUndo:()=>{const last=undo.current.at(-1),revision=revisionRef.current;return Boolean(last&&revision&&last.revision.epoch===revision.epoch&&last.revision.seq===revision.seq);},hasRedo:()=>{const last=redo.current.at(-1),revision=revisionRef.current;return Boolean(last&&revision&&last.revision.epoch===revision.epoch&&last.revision.seq===revision.seq);}};
}
