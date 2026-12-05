import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, expect, it, vi } from 'vitest';
import WebSocket, { type RawData } from 'ws';
import * as Y from 'yjs';
import { WHITEBOARD_SYNC, WhiteboardClientMessage, WhiteboardServerMessage, type WhiteboardServerMessage as ServerMessage } from '@repo/contracts/whiteboard-sync';
import { createWhiteboardDocument, executeCommands, readObjects } from '@repo/whiteboard-core';
import { WHITEBOARD_COLLABORATION_LIMITS } from '@repo/contracts/whiteboard-collaboration';
import { WhiteboardCollaborationError, type WhiteboardCollaborationStore } from '../../src/application/whiteboard/collaboration-ports';
import type { WhiteboardRepository } from '../../src/application/whiteboard/ports';
import { toOrgId } from '../../src/domain/org-id';
import { attachWhiteboardGateway } from '../../src/interface/ws/whiteboard.gateway';

const servers: ReturnType<typeof createServer>[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve())))); });
const object = (id: string) => ({ id, kind: 'sticky' as const, schemaVersion: 1 as const, text: id, style: {}, parentId: null, orderKey: '', geometry: { x: 0, y: 0, width: 1, height: 1, rotation: 0 } });

it('queues ten same-board writers before the store and broadcasts every committed sequence in order', async () => {
  const boardId = randomUUID(), orgId = toOrgId('gateway-concurrent-writers'), authority = createWhiteboardDocument();
  let seq = 0, writing = 0, peakWriting = 0, catchups = 0;
  const store: WhiteboardCollaborationStore = {
    head: async () => ({epoch: 1, seq, role: 'editor', archived: false}),
    load: async (_actor, _board, vector) => {
      if (vector && seq) catchups++;
      return {epoch: 1, seq, role: 'editor', archived: false, update: Y.encodeStateAsUpdate(authority, vector)};
    },
    loadInTransaction: async () => { throw new Error('unused'); },
    writeCommands: async () => { throw new Error('unused'); },
    writeCommandsInTransaction: async () => { throw new Error('unused'); },
    append: async (_actor, _board, input) => {
      peakWriting = Math.max(peakWriting, ++writing);
      try {
        await delay(20);
        Y.applyUpdate(authority, input.update);
        return {epoch: 1, seq: ++seq, updateId: input.updateId, gestureId: input.gestureId, replayed: false, update: input.update};
      } finally { writing--; }
    },
  };
  const boards: WhiteboardRepository = {
    get: async () => ({id: boardId, name: 'concurrent', ownerId: 'owner', role: 'editor', archived: false,
      lifecycleRevision: 0, tagIds: [], tagsRevision: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()}),
    mentionableMembers: async () => [], list: async () => ({items: [], nextCursor: null}), create: async () => { throw new Error('unused'); },
    update: async () => null, updateCover: async () => null, permanentlyDelete: async () => null, members: async () => null,
    putMember: async () => false, removeMember: async () => false,
  };
  const server = createServer(); servers.push(server);
  attachWhiteboardGateway(server, {store, boards, principals: {
    resolve: async headers => typeof headers.authorization === 'string'
      ? {orgId, userId: headers.authorization.slice('Bearer '.length)} : null,
  }});
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/whiteboards/${boardId}/sync`;
  const clients = Array.from({length: 10}, (_, index) => {
    const ws = new WebSocket(url, [WHITEBOARD_SYNC.protocol, `${WHITEBOARD_SYNC.bearerSubprotocolPrefix}writer-${index}`]);
    const messages: ServerMessage[] = [];
    ws.on('message', (raw: RawData) => messages.push(WhiteboardServerMessage.parse(JSON.parse(raw.toString()))));
    return {ws, messages, doc: createWhiteboardDocument(), id: `sticky-${index}`, updateId: randomUUID()};
  });
  try {
    await Promise.all(clients.map(async client => {
      await new Promise<void>((resolve, reject) => { client.ws.once('open', resolve); client.ws.once('error', reject); });
      client.ws.send(JSON.stringify({type: 'hello', stateVector: 'AA=='}));
      await expect.poll(() => client.messages.some(message => message.type === 'sync')).toBe(true);
    }));
    for (const client of clients) {
      executeCommands(client.doc, [{type: 'create', object: object(client.id)}], null);
      client.ws.send(JSON.stringify({type: 'update', epoch: 1, updateId: client.updateId, gestureId: client.updateId,
        update: Buffer.from(Y.encodeStateAsUpdate(client.doc)).toString('base64')}));
    }
    await expect.poll(() => clients.every(client => client.messages.filter(message => message.type === 'update').length === 10)).toBe(true);
    expect(peakWriting).toBe(1);
    expect(catchups).toBe(0);
    for (const client of clients) {
      expect(client.messages.filter(message => message.type === 'ack').map(message => message.updateId)).toEqual([client.updateId]);
      const updates = client.messages.filter(message => message.type === 'update');
      expect(updates.map(message => message.seq)).toEqual([1,2,3,4,5,6,7,8,9,10]);
      for (const message of updates) Y.applyUpdate(client.doc, Buffer.from(message.update, 'base64'));
      expect(readObjects(client.doc).map(entry => entry.id)).toEqual(clients.map(entry => entry.id));
    }
  } finally {
    for (const client of clients) { client.ws.close(); client.doc.destroy(); }
    authority.destroy();
  }
});

it('fills an external seq gap and isolates an observer whose access was revoked', async () => {
  const boardId = randomUUID(), principal = { orgId: toOrgId('gateway-gap-test'), userId: 'owner' }, authority = createWhiteboardDocument();
  executeCommands(authority, [{ type: 'create', object: object('seq-1') }], null);
  let seq = 1, appended = false, gapLoads = 0;
  const store: WhiteboardCollaborationStore = {
    head: async () => ({ epoch: 1, seq, role: 'owner', archived: false }),
    load: async (actor, _board, vector) => {
      if (appended && vector && actor.userId === 'revoked') throw new WhiteboardCollaborationError('NOT_FOUND');
      if (appended && vector) gapLoads++;
      return { epoch: 1, seq, role: 'owner', archived: false, update: Y.encodeStateAsUpdate(authority, vector) };
    },
    loadInTransaction: async () => ({ epoch: 1, seq, role: 'owner', archived: false, update: Y.encodeStateAsUpdate(authority) }),
    append: async (_principal, _board, input) => {
      executeCommands(authority, [{ type: 'create', object: object('external-seq-2') }], null); seq = 2;
      Y.applyUpdate(authority, input.update); seq = 3; appended = true;
      return { epoch: 1, seq, updateId: input.updateId, gestureId:input.gestureId, replayed: false, update: input.update };
    },
    writeCommands: async () => { throw new Error('unused'); }, writeCommandsInTransaction: async () => { throw new Error('unused'); },
  };
  const boards: WhiteboardRepository = {
    mentionableMembers: async () => [],
    get: async () => ({ id: boardId, name: 'gap', ownerId: principal.userId, role: 'owner', archived: false, lifecycleRevision: 0, tagIds: [], tagsRevision: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }),
    list: async () => ({items:[],nextCursor:null}), create: async () => { throw new Error('unused'); }, update: async () => null, updateCover: async () => null, permanentlyDelete: async () => null,
    members: async () => null, putMember: async () => false, removeMember: async () => false,
  };
  const server = createServer(); servers.push(server);
  attachWhiteboardGateway(server, { store, boards, principals: {
    resolve: async headers => headers.authorization === 'Bearer revoked' ? {...principal, userId: 'revoked'} : principal,
  } });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/whiteboards/${boardId}/sync`;
  const revoked = new WebSocket(url, [WHITEBOARD_SYNC.protocol, `${WHITEBOARD_SYNC.bearerSubprotocolPrefix}revoked`]);
  const revokedMessages: ServerMessage[] = [];
  revoked.on('message', (raw: RawData) => revokedMessages.push(WhiteboardServerMessage.parse(JSON.parse(raw.toString()))));
  await new Promise<void>((resolve, reject) => { revoked.once('open', resolve); revoked.once('error', reject); });
  revoked.send(JSON.stringify({type: 'hello', stateVector: 'AA=='}));
  await expect.poll(() => revokedMessages.some(message => message.type === 'sync')).toBe(true);
  const ws = new WebSocket(url, [WHITEBOARD_SYNC.protocol, `${WHITEBOARD_SYNC.bearerSubprotocolPrefix}token`]);
  const messages: ServerMessage[] = [];
  ws.on('message', (raw: RawData) => messages.push(WhiteboardServerMessage.parse(JSON.parse(raw.toString()))));
  await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const client = createWhiteboardDocument();
  ws.send(JSON.stringify({ type: 'hello', stateVector: Buffer.from(Y.encodeStateVector(client)).toString('base64') }));
  await expect.poll(() => messages.find(message => message.type === 'sync')).toBeTruthy();
  const sync = messages.find(message => message.type === 'sync')!; if (sync.type !== 'sync') throw new Error('sync missing');
  Y.applyUpdate(client, Buffer.from(sync.update, 'base64'));
  const vector = Y.encodeStateVector(client), updateId = randomUUID(),gestureId=randomUUID();
  executeCommands(client, [{ type: 'create', object: object('local-seq-3') }], null);
  ws.send(JSON.stringify({ type: 'update', epoch: 1, updateId, gestureId, update: Buffer.from(Y.encodeStateAsUpdate(client, vector)).toString('base64') }));
  await expect.poll(() => messages.find(message => message.type === 'ack' && message.updateId === updateId && message.gestureId===gestureId)).toBeTruthy();
  const delivered = messages.find(message => message.type === 'update' && message.seq === 3); if (!delivered || delivered.type !== 'update') throw new Error('seq 3 missing');
  Y.applyUpdate(client, Buffer.from(delivered.update, 'base64'));
  expect(gapLoads).toBe(1);
  expect(readObjects(client).map(item => item.id).sort()).toEqual(['external-seq-2', 'local-seq-3', 'seq-1']);
  expect(messages.some(message => message.type === 'update' && message.seq === 2)).toBe(false);
  expect(messages.some(message => message.type === 'error')).toBe(false);
  expect(ws.readyState).toBe(WebSocket.OPEN);
  await expect.poll(() => revokedMessages.find(message => message.type === 'error')).toMatchObject({code: 'ACCESS_REVOKED'});
  revoked.close(); ws.close(); client.destroy(); authority.destroy();
});

it('rejects an oversized inbound frame in transport before JSON or Zod parsing', async () => {
  const boardId = randomUUID(), principal = { orgId: toOrgId('gateway-frame-test'), userId: 'owner' };
  const store = {
    head: async () => { throw new Error('unreachable'); }, load: async () => { throw new Error('unreachable'); },
    loadInTransaction: async () => { throw new Error('unreachable'); },
    append: async () => { throw new Error('unreachable'); }, writeCommands: async () => { throw new Error('unreachable'); },
    writeCommandsInTransaction: async () => { throw new Error('unreachable'); },
  } as WhiteboardCollaborationStore;
  const boards: WhiteboardRepository = {
    mentionableMembers: async () => [],
    get: async () => ({ id: boardId, name: 'frame', ownerId: principal.userId, role: 'owner', archived: false, lifecycleRevision: 0, tagIds: [], tagsRevision: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }),
    list: async () => ({items:[],nextCursor:null}), create: async () => { throw new Error('unused'); }, update: async () => null, updateCover: async () => null, permanentlyDelete: async () => null,
    members: async () => null, putMember: async () => false, removeMember: async () => false,
  };
  const parse = vi.spyOn(WhiteboardClientMessage, 'parse'), server = createServer(); servers.push(server);
  attachWhiteboardGateway(server, { store, boards, principals: { resolve: async () => principal } });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/whiteboards/${boardId}/sync`, [WHITEBOARD_SYNC.protocol, `${WHITEBOARD_SYNC.bearerSubprotocolPrefix}token`]);
  await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const closed = new Promise<number>(resolve => ws.once('close', resolve));
  ws.send('x'.repeat(WHITEBOARD_SYNC.inboundFrameBytes + 1));
  expect(await closed).toBe(1009); expect(parse).not.toHaveBeenCalled(); parse.mockRestore();
});

it('classifies resume safely and publishes bounded editing presence without persisting it', async () => {
  const boardId=randomUUID(),principal={orgId:toOrgId('gateway-resume-test'),userId:'grace'},doc=createWhiteboardDocument();
  let appendCalls=0;
  const store:WhiteboardCollaborationStore={loadInTransaction:async()=>{throw new Error('unused')},head:async()=>({epoch:4,seq:8,role:'editor',archived:false}),load:async()=>({epoch:4,seq:8,role:'editor',archived:false,update:Y.encodeStateAsUpdate(doc)}),append:async()=>{appendCalls++;throw new Error('unused')},writeCommands:async()=>{throw new Error('unused')},writeCommandsInTransaction:async()=>{throw new Error('unused')}};
  const boards:WhiteboardRepository={mentionableMembers:async()=>[],get:async()=>({id:boardId,name:'resume',ownerId:'owner',role:'editor',archived:false,lifecycleRevision:0,tagIds:[],tagsRevision:0,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}),list:async()=>({items:[],nextCursor:null}),permanentlyDelete:async()=>null,create:async()=>{throw new Error('unused')},update:async()=>null,updateCover:async()=>null,members:async()=>null,putMember:async()=>false,removeMember:async()=>false};
  const server=createServer();servers.push(server);attachWhiteboardGateway(server,{store,boards,principals:{resolve:async()=>principal},identities:{resolve:async()=>({displayName:'Grace',avatarUrl:'https://assets.example/grace.png',principalKind:'user'})}});await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const ws=new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/whiteboards/${boardId}/sync`,[WHITEBOARD_SYNC.protocol,`${WHITEBOARD_SYNC.bearerSubprotocolPrefix}token`]);
  const messages:ServerMessage[]=[];ws.on('message',(raw:RawData)=>messages.push(WhiteboardServerMessage.parse(JSON.parse(raw.toString()))));await new Promise<void>((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject)});
  ws.send(JSON.stringify({type:'hello',stateVector:Buffer.from(Y.encodeStateVector(doc)).toString('base64'),resume:{epoch:3,seq:99}}));
  await expect.poll(()=>messages.find(message=>message.type==='recovery')).toMatchObject({type:'recovery',code:'STALE_EPOCH',disposition:'reload-required',epoch:4,seq:8});
  ws.send(JSON.stringify({type:'awareness',cursor:{x:12,y:24},selected:['note'],editingObjectId:'note',viewport:{centerX:10,centerY:20,zoom:2,revision:2},presenting:true,followingActorId:null}));
  await expect.poll(()=>messages.filter(message=>message.type==='presence').at(-1)).toMatchObject({type:'presence',peers:[{actorId:'grace',displayName:'Grace',avatarUrl:'https://assets.example/grace.png',principalKind:'user',cursor:{x:12,y:24},selected:['note'],editingObjectId:'note',viewport:{revision:2},presenting:true}]});
  ws.send(JSON.stringify({type:'awareness',cursor:{x:13,y:25},selected:['note'],viewport:{centerX:999,centerY:999,zoom:8,revision:1},presenting:false,followingActorId:'stale-target'}));
  await expect.poll(()=>messages.filter(message=>message.type==='presence').at(-1)).toMatchObject({type:'presence',peers:[{cursor:{x:13,y:25},viewport:{centerX:10,centerY:20,zoom:2,revision:2},presenting:true,followingActorId:null}]});
  expect(appendCalls).toBe(0);ws.close();doc.destroy();
});


it('keeps an idle connection online after the cursor expires', async () => {
  const {connect, dispose} = await presenceFixture();
  try {
    const observer = await connect('observer');
    const editor = await connect('editor');
    editor.awareness('note', 3);
    await expect.poll(() => observer.members()).toContainEqual(expect.objectContaining({
      actorId: 'editor', cursor: {x: 3, y: 3}, editingObjectId: 'note',
    }));

    const advanced = Date.now() + WHITEBOARD_COLLABORATION_LIMITS.presenceTtlMs + 1;
    const now = vi.spyOn(Date, 'now').mockReturnValue(advanced);
    try {
      observer.awareness('observer-note', 1);
      await expect.poll(() => observer.members()).toContainEqual(expect.objectContaining({
        actorId: 'editor', cursor: null, editingObjectId: 'note',
      }));
    } finally { now.mockRestore(); }
  } finally { dispose(); }
});

it('aggregates by participant and falls back to the remaining tab without mixing session state', async () => {
  const {connect, dispose} = await presenceFixture();
  try {
    const observer = await connect('observer');
    const first = await connect('editor.first');
    const second = await connect('editor.second');
    first.awareness('first-note', 12);
    await expect.poll(() => observer.members().filter(peer => peer.actorId === 'editor')).toMatchObject([
      {editingObjectId: 'first-note', selected: ['first-note'], viewport: {revision: 12}},
    ]);
    second.awareness('second-note', 1);
    await expect.poll(() => observer.members().filter(peer => peer.actorId === 'editor')).toMatchObject([
      {editingObjectId: 'second-note', selected: ['second-note'], viewport: {revision: 1}},
    ]);
    second.ws.close();
    await expect.poll(() => observer.members().filter(peer => peer.actorId === 'editor')).toMatchObject([
      {editingObjectId: 'first-note', selected: ['first-note'], viewport: {revision: 12}},
    ]);
    first.ws.close();
    await expect.poll(() => observer.members().map(peer => peer.actorId)).toEqual(['observer']);
  } finally { dispose(); }
});

async function presenceFixture() {
  const boardId = randomUUID(), orgId = toOrgId('presence-fixture');
  const server = createServer();
  servers.push(server);
  const head = {epoch: 1, seq: 0, role: 'editor' as const, archived: false};
  const unused = async (): Promise<never> => { throw new Error('Presence must not write board content'); };
  const store: WhiteboardCollaborationStore = {
    head: async () => head,
    load: async () => ({...head, update: Uint8Array.of(0, 0)}),
    loadInTransaction: unused, append: unused, writeCommands: unused, writeCommandsInTransaction: unused,
  };
  const boards: WhiteboardRepository = {
    get: async () => ({id: boardId, name: 'Presence', ownerId: 'owner', role: head.role, archived: head.archived, lifecycleRevision: 0, tagIds: [], tagsRevision: 0, createdAt: '', updatedAt: ''}),
    mentionableMembers: async () => [], list: async () => ({items: [], nextCursor: null}),
    permanentlyDelete: unused, create: unused, update: unused, updateCover: unused, members: unused, putMember: unused, removeMember: unused,
  };
  attachWhiteboardGateway(server, {
    store, boards,
    principals: {resolve: async headers => ({orgId, userId: String(headers.authorization).slice('Bearer '.length).split('.')[0]!})},
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const sockets: WebSocket[] = [];
  return {
    dispose: () => { for (const socket of sockets) socket.terminate(); },
    async connect(token: string) {
      const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/whiteboards/${boardId}/sync`, [WHITEBOARD_SYNC.protocol, WHITEBOARD_SYNC.bearerSubprotocolPrefix + token]);
      sockets.push(ws);
      const messages: ServerMessage[] = [];
      ws.on('message', (raw: RawData) => messages.push(WhiteboardServerMessage.parse(JSON.parse(raw.toString()))));
      await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
      ws.send(JSON.stringify({type: 'hello', stateVector: 'AA=='}));
      await expect.poll(() => messages.some(message => message.type === 'sync')).toBe(true);
      return {
        ws,
        members: () => messages.filter(message => message.type === 'presence').at(-1)?.peers ?? [],
        awareness: (id: string, revision: number) => ws.send(JSON.stringify({
          type: 'awareness', cursor: {x: revision, y: revision}, selected: [id], editingObjectId: id,
          viewport: {centerX: revision, centerY: revision, zoom: 1, revision},
        })),
      };
    },
  };
}

it.each([
  ['NOT_FOUND', 'ACCESS_REVOKED', false],
  ['FORBIDDEN', 'FORBIDDEN', false],
  ['ARCHIVED', 'BOARD_ARCHIVED', false],
  ['DEPENDENCY_UNAVAILABLE', 'DEPENDENCY_UNAVAILABLE', true],
] as const)('classifies monitor failure %s without leaving revoked clients retrying', async (failure, code, recoverable) => {
  const boardId=randomUUID(), principal={orgId:toOrgId('gateway-monitor-test'),userId:'reader'}, doc=createWhiteboardDocument();
  const store:WhiteboardCollaborationStore={
    head:async()=>{throw failure==='DEPENDENCY_UNAVAILABLE'?new Error('store unavailable'):new WhiteboardCollaborationError(failure);},
    load:async()=>({epoch:1,seq:0,role:'viewer',archived:false,update:Y.encodeStateAsUpdate(doc)}),
    loadInTransaction:async()=>({epoch:1,seq:0,role:'viewer',archived:false,update:Y.encodeStateAsUpdate(doc)}),
    append:async()=>{throw new Error('unused');},writeCommands:async()=>{throw new Error('unused');},writeCommandsInTransaction:async()=>{throw new Error('unused');},
  };
  const boards:WhiteboardRepository={mentionableMembers:async()=>[],get:async()=>({id:boardId,name:'monitor',ownerId:'owner',role:'viewer',archived:false,lifecycleRevision:0,tagIds:[],tagsRevision:0,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}),list:async()=>({items:[],nextCursor:null}),permanentlyDelete:async()=>null,create:async()=>{throw new Error('unused');},update:async()=>null,updateCover:async()=>null,members:async()=>null,putMember:async()=>false,removeMember:async()=>false};
  const server=createServer();servers.push(server);attachWhiteboardGateway(server,{store,boards,principals:{resolve:async()=>principal}});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const ws=new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/whiteboards/${boardId}/sync`,[WHITEBOARD_SYNC.protocol,`${WHITEBOARD_SYNC.bearerSubprotocolPrefix}token`]);
  const messages:ServerMessage[]=[];ws.on('message',(raw:RawData)=>messages.push(WhiteboardServerMessage.parse(JSON.parse(raw.toString()))));
  try {
    await new Promise<void>((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject);});
    ws.send(JSON.stringify({type:'hello',stateVector:Buffer.from(Y.encodeStateVector(doc)).toString('base64')}));
    await expect.poll(()=>messages.find(message=>message.type==='sync')).toBeTruthy();
    await expect.poll(()=>messages.find(message=>message.type==='error'),{timeout:2500}).toMatchObject({type:'error',code,recoverable});
  } finally { ws.close();doc.destroy(); }
});
