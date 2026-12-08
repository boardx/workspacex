import {act,renderHook,waitFor} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import * as Y from 'yjs';
import { executeCommands, readObjects, type WhiteboardCommand } from '@repo/whiteboard-core';
import { planBoardMindmap } from '@/components/whiteboard/board-mindmap-planner';
import {useBoardMindmap} from '@/components/whiteboard/use-board-mindmap';
const transport=vi.hoisted(()=>({execute:vi.fn(),request:vi.fn()}));
vi.mock('@/lib/whiteboard-operation-client',()=>({executeBoardOperation:(...args:unknown[])=>transport.execute(...args)}));
vi.mock('@/lib/api-client',()=>({apiRequest:(...args:unknown[])=>transport.request(...args)}));
vi.mock('@/components/session/session-provider',()=>({useOptionalSession:()=>({session:{userId:'user-test',currentOrgId:'org-test'}})}));
afterEach(()=>vi.clearAllMocks());
const receipt=(seq:number)=>({operationId:`00000000-0000-4000-8000-${String(seq).padStart(12,'0')}`,requestId:'00000000-0000-4000-8000-000000000099',boardId:'00000000-0000-4000-8000-000000000001',revision:{epoch:1,seq},replayed:false,events:[]});
describe('Mindmap history during authoritative save',()=>{
 it('queues one undo until the operation receipt revision is applied, without optimistic local writes',async()=>{
  const doc=new Y.Doc(),updates=vi.fn();doc.on('update',updates);
  let accept!:(value:ReturnType<typeof receipt>)=>void;transport.execute.mockImplementation(()=>new Promise(resolve=>{accept=resolve;}));transport.request.mockResolvedValue(receipt(2));
  const onNotice=vi.fn(),onSelection=vi.fn(),boardId=receipt(1).boardId;
  const {result,rerender,unmount}=renderHook(({seq})=>useBoardMindmap({boardId,doc,readOnly:false,role:'editor',revision:{epoch:1,seq},onNotice,onSelection}),{initialProps:{seq:0}});
  let saving!:Promise<boolean>;
  act(()=>{saving=result.current.run({action:'create-root',id:'root',text:'主题',position:{x:0,y:0}});});
  expect(result.current.busy).toBe(true);
  await act(async()=>{await result.current.undo();await result.current.undo();});
  expect(transport.request).not.toHaveBeenCalled();expect(updates).not.toHaveBeenCalled();
  await act(async()=>{accept(receipt(1));await saving;});
  expect(result.current.busy).toBe(true);expect(transport.request).not.toHaveBeenCalled();
  rerender({seq:1});await waitFor(()=>expect(transport.request).toHaveBeenCalledTimes(1));
  expect(transport.request).toHaveBeenCalledWith(`/v1/whiteboards/${boardId}/operations/${receipt(1).operationId}/undo`,{method:'POST',body:{expectedRevision:{epoch:1,seq:1}}});
  expect(updates).not.toHaveBeenCalled();rerender({seq:2});await waitFor(()=>expect(result.current.busy).toBe(false));
  unmount();doc.off('update',updates);doc.destroy();
 });
 it('retains the first save error and discards queued undo when save is rejected',async()=>{
  const doc=new Y.Doc();let reject!:(error:Error)=>void;transport.execute.mockImplementation(()=>new Promise((_,failed)=>{reject=failed;}));
  const onNotice=vi.fn(),onSelection=vi.fn();const {result,unmount}=renderHook(()=>useBoardMindmap({boardId:receipt(1).boardId,doc,readOnly:false,role:'editor',revision:{epoch:1,seq:0},onNotice,onSelection}));
  let saving!:Promise<boolean>;act(()=>{saving=result.current.run({action:'create-root',id:'root',text:'主题',position:{x:0,y:0}});});
  await act(async()=>{await result.current.undo();});await act(async()=>{reject(new Error('BOARD_OPERATION_CONFLICT'));await saving;});
  expect(result.current.busy).toBe(false);expect(transport.request).not.toHaveBeenCalled();expect(onNotice).toHaveBeenLastCalledWith('思维导图未保存：其他成员已修改白板，请核对后重试。');
  unmount();doc.destroy();
 });
 it('projects consecutive additions immediately and flushes typed titles after structural sync', async () => {
  const doc = new Y.Doc();
  executeCommands(doc, planBoardMindmap([], { action: 'create-root', id: 'root', text: '中心', position: { x: 0, y: 0 } }).commands, 'fixture');
  const updates = vi.fn();
  doc.on('update', updates);
  const requests: { commands: WhiteboardCommand[]; accept: (value: ReturnType<typeof receipt>) => void }[] = [];
  transport.execute.mockImplementation(({ commands }) => new Promise(resolve => requests.push({ commands, accept: resolve })));
  const onSelection = vi.fn(), onCreatedTopic = vi.fn(), onTopicTitles = vi.fn(() => true);
  const { result, rerender, unmount } = renderHook(({ seq }) => useBoardMindmap({
    boardId: receipt(1).boardId, doc, objects: readObjects(doc), readOnly: false, role: 'editor',
    revision: { epoch: 1, seq }, onSelection, onNotice: vi.fn(), onCreatedTopic, onTopicTitles,
  }), { initialProps: { seq: 0 } });
  await act(async () => {
    await result.current.run({ action: 'add-child', nodeId: 'root', id: 'child', edgeId: 'edge1', text: '新主题' });
  });
  expect(onCreatedTopic).toHaveBeenLastCalledWith('child', false, expect.objectContaining({ id: 'child' }));
  await waitFor(() => expect(requests).toHaveLength(1));
  await act(async () => {
    result.current.editPendingTopic('child', '在保存期间输入');
    await result.current.run({ action: 'add-sibling', nodeId: 'child', id: 'sibling', edgeId: 'edge2', text: '新主题' });
  });
  expect(onSelection).toHaveBeenLastCalledWith(['sibling']);
  expect(result.current.projectedObjects?.map(object => object.id)).toEqual(['root', 'child', 'edge1', 'sibling', 'edge2']);
  expect(updates).not.toHaveBeenCalled();
  expect(requests).toHaveLength(1);
  await act(async () => {
    executeCommands(doc, requests[0]!.commands, 'first sync');
    requests[0]!.accept(receipt(1));
  });
  rerender({ seq: 1 });
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(result.current.projectedObjects?.find(object => object.id === 'child')?.text).toBe('在保存期间输入');
  expect(onTopicTitles).not.toHaveBeenCalled();
  await act(async () => {
    executeCommands(doc, requests[1]!.commands, 'second sync');
    requests[1]!.accept(receipt(2));
  });
  rerender({ seq: 2 });
  expect(result.current.busy).toBe(false);
  expect(onCreatedTopic).toHaveBeenCalledTimes(2);
  expect(onTopicTitles).toHaveBeenCalledWith([{ id: 'child', original: '新主题', text: '在保存期间输入' }]);
  unmount();
  doc.destroy();
 });

 it('removes a rejected local topic and preserves its typed draft', async () => {
  const doc = new Y.Doc();
  executeCommands(doc, planBoardMindmap([], { action: 'create-root', id: 'root', text: '中心', position: { x: 0, y: 0 } }).commands, 'fixture');
  let reject!: (error: Error) => void;
  transport.execute.mockImplementation(() => new Promise((_, failed) => { reject = failed; }));
  const onTopicDrafts = vi.fn(), onNotice = vi.fn();
  const { result, unmount } = renderHook(() => useBoardMindmap({
    boardId: receipt(1).boardId, doc, objects: readObjects(doc), readOnly: false, role: 'editor',
    revision: { epoch: 1, seq: 0 }, onSelection: vi.fn(), onNotice, onTopicDrafts,
  }));
  await act(async () => {
    await result.current.run({ action: 'add-child', nodeId: 'root', id: 'child', edgeId: 'edge', text: '新主题' });
  });
  await act(async () => {
    result.current.editPendingTopic('child', '保留这段文字');
    reject(new Error('BOARD_OPERATION_CONFLICT'));
  });
  expect(result.current.busy).toBe(false);
  expect(result.current.projectedObjects?.map(object => object.id)).toEqual(['root']);
  expect(onTopicDrafts).toHaveBeenCalledWith(['保留这段文字']);
  expect(onNotice).toHaveBeenLastCalledWith('思维导图未保存：其他成员已修改白板，请核对后重试。');
  unmount();
  doc.destroy();
 });

 it('creates locally while ordinary board edits await sync and dispatches against the new revision', async () => {
  const doc = new Y.Doc();
  executeCommands(doc, planBoardMindmap([], { action: 'create-root', id: 'root', text: '中心', position: { x: 0, y: 0 } }).commands, 'fixture');
  transport.execute.mockResolvedValue(receipt(2));
  const { result, rerender, unmount } = renderHook(({ syncing }: { syncing: boolean }) => useBoardMindmap({
    boardId: receipt(1).boardId, doc, objects: readObjects(doc), readOnly: false, role: 'editor',
    revision: syncing ? null : { epoch: 1, seq: 1 }, canQueueWhileSyncing: syncing,
    onSelection: vi.fn(), onNotice: vi.fn(),
  }), { initialProps: { syncing: true } });
  expect(result.current.canAddTopic).toBe(true);
  await act(async () => {
    await result.current.run({ action: 'add-child', nodeId: 'root', id: 'child', edgeId: 'edge', text: '新主题' });
  });
  expect(result.current.projectedObjects?.some(object => object.id === 'child')).toBe(true);
  expect(transport.execute).not.toHaveBeenCalled();
  rerender({ syncing: false });
  await waitFor(() => expect(transport.execute).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: { epoch: 1, seq: 1 } })));
  unmount();
  doc.destroy();
 });

});
