import { createHash, randomUUID } from 'node:crypto';
import { WhiteboardAdmission } from './whiteboard-admission';
import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import * as Y from 'yjs';
import { WHITEBOARD_SYNC, WhiteboardClientMessage, type WhiteboardServerMessage, WhiteboardPresence } from '@repo/contracts/whiteboard-sync';
import { WHITEBOARD_COLLABORATION_LIMITS } from '@repo/contracts/whiteboard-collaboration';
import type { PrincipalResolverPort } from '../../application/ports/principal-resolver.port';
import type { WhiteboardRepository } from '../../application/whiteboard/ports';
import { WhiteboardCollaborationError, type WhiteboardCollaborationStore, type WhiteboardPresenceIdentityResolver } from '../../application/whiteboard/collaboration-ports';
import type { Principal } from '../../domain/principal';
import type { LoggerPort } from '../../application/ports/logger.port';
import { currentOperationTraceId, withOperationTrace } from '../../application/ports/operation-trace';

type Peer = {
  ws: WebSocket; credentialKey: string; lifetime: AbortController; principal: Principal;
  boardId: string; token: string; ready: boolean; epoch: number; seq: number; role: string;
  archived: boolean; mirror: Y.Doc; checking: boolean;
  presence: ReturnType<typeof WhiteboardPresence.parse>;
  lastPongAt: number;
  lastAwarenessAt: number;
  activityOrder: number;
};
const PRESENCE_HEARTBEAT_MS = 5_000;
export interface WhiteboardGatewayDeps { principals: PrincipalResolverPort; boards: WhiteboardRepository; store: WhiteboardCollaborationStore; identities?:WhiteboardPresenceIdentityResolver; logger?: LoggerPort; }
const encoded = (b: Uint8Array) => Buffer.from(b).toString('base64');
const decoded = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));
/** Bounded WS transport. Database serializes writers; only committed updates are broadcast. */
export function attachWhiteboardGateway(server: Server, deps: WhiteboardGatewayDeps): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: WHITEBOARD_SYNC.inboundFrameBytes, perMessageDeflate: false,
    handleProtocols: protocols => protocols.has(WHITEBOARD_SYNC.protocol) ? WHITEBOARD_SYNC.protocol : false });
  const peers = new Set<Peer>();
  let activityOrder = 0;
  const admission = new WhiteboardAdmission();
  const authentication = new WhiteboardAdmission();
  // The store and validator already admit work across boards. Only a single
  // board's competing writes need this additional queue.
  const writes = new WhiteboardAdmission(Number.POSITIVE_INFINITY);
  function sendFrame(ws: WebSocket, frame: string) {
    if (ws.readyState !== ws.OPEN) return;
    if (ws.bufferedAmount > 2 * 1024 * 1024) { ws.close(1013, 'slow client'); return; }
    ws.send(frame);
  }
  function send(ws: WebSocket, message: WhiteboardServerMessage) {
    sendFrame(ws, JSON.stringify(message));
  }
  function fail(ws: WebSocket, code: Extract<WhiteboardServerMessage,{type:'error'}>['code']) {
    const recoverable=['STALE_EPOCH','DEPENDENCY_UNAVAILABLE','VALIDATOR_UNAVAILABLE','RATE_LIMITED','PROTOCOL_LIMIT'].includes(code);
    send(ws,{type:'error',code,recoverable}); ws.close(4403,code.slice(0,100));
  }
  function failFromError(ws: WebSocket, error: unknown) {
    const code=error instanceof WhiteboardCollaborationError?error.code:'DEPENDENCY_UNAVAILABLE';
    const transportCode=code==='NOT_FOUND'?'ACCESS_REVOKED':code==='ARCHIVED'?'BOARD_ARCHIVED':code==='INTEGRITY_FAILED'?'DEPENDENCY_UNAVAILABLE':code==='COMMENT_CONFLICT'||code==='INVALID_MENTION'?'VALIDATION_FAILED':code;
    try { deps.logger?.error('whiteboard_operation_failed', { traceId: currentOperationTraceId() ?? randomUUID(), err: { code: transportCode } }); }
    catch { /* Logging must not suppress the original failure frame and close. */ }
    fail(ws,transportCode);
  }
  function runOperation(ws: WebSocket, work: () => Promise<void>): Promise<void> {
    return withOperationTrace(randomUUID(), async () => {
      try { await work(); } catch (error) { failFromError(ws, error); }
    });
  }
  function group(peer: Peer) { return [...peers].filter(p => p.ready && p.boardId===peer.boardId && p.principal.orgId===peer.principal.orgId); }
  function publishPresence(room: readonly Peer[]) {
    const byActor = new Map<string, Peer>();
    for (const peer of room) {
      if (peer.ws.readyState !== peer.ws.OPEN) continue;
      const previous = byActor.get(peer.presence.actorId);
      if (!previous || peer.activityOrder > previous.activityOrder) byActor.set(peer.presence.actorId, peer);
    }
    const now = Date.now();
    const snapshot: WhiteboardServerMessage = {
      type: 'presence',
      peers: Array.from(byActor.values(), peer => {
        // A stationary mouse stops being a useful cursor hint. A still-open
        // selection, text editor or viewport remains part of this live session.
        if (now - peer.lastAwarenessAt < WHITEBOARD_COLLABORATION_LIMITS.presenceTtlMs) return peer.presence;
        return {...peer.presence, cursor: null, pointer: null};
      }),
    };
    const frame = JSON.stringify(snapshot);
    for (const peer of room) sendFrame(peer.ws, frame);
  }
  function presence(peer: Peer) { publishPresence(group(peer)); }
  function color(actorId:string) { let hash=0; for(const character of actorId) hash=(hash*31+character.charCodeAt(0))>>>0; return `#${(hash&0xffffff).toString(16).padStart(6,'0')}`; }
  const upgrade = (request: import('node:http').IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) => {
    const path=new URL(request.url ?? '/', 'http://localhost').pathname;
    const match=/^\/whiteboards\/([0-9a-f-]{36})\/sync$/i.exec(path); if (!match) return;
    const refuse=(status:number) => { if (socket.destroyed) return; socket.write(`HTTP/1.1 ${status} Rejected\r\nConnection: close\r\n\r\n`); socket.destroy(); };
    const offered=String(request.headers['sec-websocket-protocol'] ?? '').split(',').map(s=>s.trim());
    const credential=offered.find(s=>s.startsWith(WHITEBOARD_SYNC.bearerSubprotocolPrefix));
    if (!credential || !offered.includes(WHITEBOARD_SYNC.protocol)) { refuse(401); return; }
    const lifetime = new AbortController();
    socket.once('close', () => lifetime.abort());
    const token=credential.slice(WHITEBOARD_SYNC.bearerSubprotocolPrefix.length), boardId=match[1]!;
    void (async()=>{
      const credentialKey=createHash('sha256').update(token).digest('hex');
      const principal=await authentication.runShared(credentialKey, credentialKey, () => deps.principals.resolve({authorization:`Bearer ${token}`}), lifetime.signal); if (!principal) { refuse(401); return; }
      const [board,identity]=await admission.run(principal.orgId, async () => {
        const board = await deps.boards.get(principal,boardId);
        lifetime.signal.throwIfAborted();
        const identity = await (deps.identities?.resolve(principal) ?? Promise.resolve({displayName:principal.userId,avatarUrl:null,principalKind:'user' as const}));
        return [board,identity] as const;
      }, lifetime.signal); if (!board) { refuse(404); return; }
      if ([...peers].filter(p=>p.boardId===boardId && p.principal.orgId===principal.orgId).length>=50) { refuse(429); return; }
      lifetime.signal.throwIfAborted();
      wss.handleUpgrade(request,socket,head,ws=>{
        const peer:Peer={ws,credentialKey,lifetime,principal,boardId,token,ready:false,epoch:0,seq:0,role:board.role,archived:board.archived,mirror:new Y.Doc(),presence:WhiteboardPresence.parse({actorId:principal.userId,...identity,contributorColor:color(principal.userId),cursor:null,selected:[],editingObjectId:null,pointer:null,viewport:null,presenting:false,followingActorId:null,expiresAt:new Date(Date.now()+WHITEBOARD_COLLABORATION_LIMITS.presenceTtlMs).toISOString()}),checking:false,lastPongAt:performance.now(),lastAwarenessAt:-Infinity,activityOrder:0};
        peers.add(peer);
        ws.on('pong', () => {
          peer.lastPongAt = performance.now();
          peer.presence.expiresAt = new Date(Date.now() + WHITEBOARD_COLLABORATION_LIMITS.presenceTtlMs).toISOString();
        });
        const deadline=setTimeout(()=>ws.close(4408,'handshake timeout'),10000);
        let queue=Promise.resolve(), waiting=0;
        ws.on('message',(bytes,isBinary)=>{
          if (isBinary || waiting>=32) { fail(ws,'PROTOCOL_LIMIT'); return; }
          let message: WhiteboardClientMessage;
          try { message=WhiteboardClientMessage.parse(JSON.parse(bytes.toString())); }
          catch { fail(ws,'PROTOCOL_ERROR'); return; }
          waiting++;
          queue=queue.then(()=>runOperation(ws,async()=>{
            if (ws.readyState!==ws.OPEN) return;
            if (message.type==='hello') {
              if(peer.ready) throw new WhiteboardCollaborationError('VALIDATION_FAILED');
              // Keep a server-only full mirror for cross-process catch-up, never trust client content.
              const full=await admission.run(principal.orgId, () => deps.store.load(principal,boardId), lifetime.signal);
              if (ws.readyState!==ws.OPEN) return;
              if(message.resume) {
                if(message.resume.epoch!==full.epoch) send(ws,{type:'recovery',code:'STALE_EPOCH',disposition:'reload-required',epoch:full.epoch,seq:full.seq});
                else if(message.resume.seq>full.seq) send(ws,{type:'recovery',code:'HISTORY_UNAVAILABLE',disposition:'reload-required',epoch:full.epoch,seq:full.seq});
                else send(ws,{type:'recovery',code:'RESUME_OK',disposition:'resumed',epoch:full.epoch,seq:full.seq});
              }
              Y.applyUpdate(peer.mirror,full.update); peer.epoch=full.epoch; peer.seq=full.seq;
              const diff={...full,update:Y.encodeStateAsUpdate(peer.mirror,decoded(message.stateVector))};
              Y.applyUpdate(peer.mirror,diff.update); peer.seq=diff.seq; peer.ready=true; peer.role=diff.role; peer.archived=diff.archived; clearTimeout(deadline);
              send(ws,{type:'sync',...diff,update:encoded(diff.update)}); presence(peer); return;
            }
            if(!peer.ready) { fail(ws,'HELLO_REQUIRED'); return; }
            if(message.type==='awareness') {
              const now = Date.now();
              if (now - peer.lastAwarenessAt < WHITEBOARD_COLLABORATION_LIMITS.presenceMinimumIntervalMs) return;
              peer.lastAwarenessAt = now;
              peer.activityOrder = ++activityOrder;
              const collaborationAdvances=Boolean(message.viewport&&(!peer.presence.viewport||message.viewport.revision>peer.presence.viewport.revision));
              const viewport=collaborationAdvances?message.viewport:peer.presence.viewport;
              peer.presence=WhiteboardPresence.parse({...peer.presence,cursor:message.cursor,selected:message.selected,editingObjectId:message.editingObjectId ?? null,pointer:message.pointer??null,viewport,presenting:collaborationAdvances?(message.presenting??peer.presence.presenting):peer.presence.presenting,followingActorId:collaborationAdvances?(message.followingActorId===undefined?peer.presence.followingActorId:message.followingActorId):peer.presence.followingActorId}); presence(peer); return;
            }
            if(message.type==='restore-deletion'&&!deps.store.restoreDeletion)throw new WhiteboardCollaborationError('VALIDATOR_UNAVAILABLE');
            // The repository already serializes a board under a row lock.
            // Wait in the gateway before opening competing transactions, and
            // preserve local commit order through the broadcast as well.
            await writes.run(boardId, async () => {
              if (ws.readyState !== ws.OPEN || peer.lifetime.signal.aborted) return;
              const ack=message.type==='restore-deletion'?await deps.store.restoreDeletion!(principal,boardId,message):await deps.store.append(principal,boardId,{...message,update:decoded(message.update)});
              // ACK is durability only. Publish it before any catch-up diff.
              send(ws,{type:'ack',updateId:ack.updateId,gestureId:ack.gestureId,seq:ack.seq});
              if (ack.replayed) return;
              let encodedUpdate: string | undefined;
              for(const target of group(peer)) {
                if(target.epoch!==ack.epoch) { fail(target.ws,'STALE_EPOCH'); continue; }
                if(ack.seq<=target.seq) continue;
                if(ack.seq===target.seq+1) {
                  Y.applyUpdate(target.mirror,ack.update); target.seq=ack.seq;
                  encodedUpdate ??= encoded(ack.update);
                  send(target.ws,{type:'update',epoch:ack.epoch,seq:ack.seq,update:encodedUpdate});
                  continue;
                }
                // Another gateway committed one or more sequences. Keep the old head
                // until an authoritative state-vector diff closes the whole gap.
                try {
                  const diff=await deps.store.load(target.principal,target.boardId,Y.encodeStateVector(target.mirror));
                  if(diff.epoch!==target.epoch || diff.seq<ack.seq) throw new WhiteboardCollaborationError('STALE_EPOCH');
                  if(target.ws.readyState!==target.ws.OPEN || diff.seq<=target.seq) continue;
                  if(diff.role!==target.role || diff.archived!==target.archived) throw new WhiteboardCollaborationError(diff.archived?'ARCHIVED':'NOT_FOUND');
                  Y.applyUpdate(target.mirror,diff.update); target.seq=diff.seq;
                  send(target.ws,{type:'update',epoch:diff.epoch,seq:diff.seq,update:encoded(diff.update)});
                } catch(error) { failFromError(target.ws,error); }
              }
            }, peer.lifetime.signal);
          })).finally(()=>{waiting--;});
        });
        ws.on('error',()=>ws.close());
        ws.on('close',()=>{lifetime.abort();clearTimeout(deadline);peers.delete(peer);peer.mirror.destroy();presence(peer);});
      });
    })().catch(()=>refuse(503));
  };
  server.on('upgrade',upgrade);
  // Fresh auth <=3s; also catches API writes and other replicas without trusting local caches.
  const monitor=setInterval(()=>{
    for(const peer of peers) {
      if(!peer.ready || peer.checking || peer.ws.readyState!==peer.ws.OPEN) continue;
      peer.checking=true;
      void runOperation(peer.ws,async()=>{
        const current=await authentication.run(peer.credentialKey,()=>deps.principals.resolve({authorization:`Bearer ${peer.token}`}),peer.lifetime.signal);
        if(!current || current.userId!==peer.principal.userId || current.orgId!==peer.principal.orgId) { fail(peer.ws,'ACCESS_REVOKED');return; }
        const head=await admission.run(current.orgId,()=>deps.store.head(current,peer.boardId),peer.lifetime.signal);
        const state=head;
        if(state.epoch!==peer.epoch) { fail(peer.ws,'STALE_EPOCH');return; }
        if(state.role!==peer.role || state.archived!==peer.archived) { fail(peer.ws,state.archived?'BOARD_ARCHIVED':'ACCESS_REVOKED');return; }
        if(peer.ws.readyState!==peer.ws.OPEN) return;
        if(state.seq>peer.seq) {
          const diff=await admission.run(current.orgId,()=>deps.store.load(current,peer.boardId,Y.encodeStateVector(peer.mirror)),peer.lifetime.signal);
          if(peer.ws.readyState!==peer.ws.OPEN) return;
          if(diff.epoch!==peer.epoch) { fail(peer.ws,'STALE_EPOCH'); return; }
          if(diff.role!==peer.role || diff.archived!==peer.archived) { fail(peer.ws,diff.archived?'BOARD_ARCHIVED':'ACCESS_REVOKED'); return; }
          if(diff.seq<=peer.seq) return;
          Y.applyUpdate(peer.mirror,diff.update);peer.seq=diff.seq;
          send(peer.ws,{type:'update',epoch:diff.epoch,seq:diff.seq,update:encoded(diff.update)});
        }
      }).finally(()=>{peer.checking=false;});
    }
  },1000);
  monitor.unref();
  const presenceSweep = setInterval(() => {
    const now = performance.now();
    const rooms = new Map<string, Peer[]>();
    for (const peer of peers) {
      if (peer.ws.readyState !== peer.ws.OPEN) continue;
      if (now - peer.lastPongAt >= WHITEBOARD_COLLABORATION_LIMITS.presenceTtlMs) {
        peer.ws.terminate();
        continue;
      }
      peer.ws.ping();
      if (!peer.ready) continue;
      const roomKey = JSON.stringify([peer.principal.orgId, peer.boardId]);
      const room = rooms.get(roomKey);
      if (room) room.push(peer);
      else rooms.set(roomKey, [peer]);
    }
    for (const room of rooms.values()) publishPresence(room);
  }, PRESENCE_HEARTBEAT_MS);
  presenceSweep.unref();
  server.on('close',()=>{clearInterval(monitor);clearInterval(presenceSweep);server.off('upgrade',upgrade);for(const p of peers) p.ws.terminate();wss.close();});
  return wss;
}
