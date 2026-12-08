import * as Y from 'yjs';
import { setWhiteboardUpdateAdmission } from '@repo/whiteboard-core';
import { WHITEBOARD_COLLABORATION_LIMITS } from '@repo/contracts/whiteboard-collaboration';
import { WHITEBOARD_SYNC, WhiteboardServerMessage, WhiteboardClientMessage, type WhiteboardPendingMessage } from '@repo/contracts/whiteboard-sync';
import { apiWebSocketUrl, getStoredSessionToken } from './api-client';
import { createWhiteboardOutbox, type WhiteboardDurableOutbox } from './whiteboard-outbox';
import type {WhiteboardReceiptObserver} from './whiteboard-provider-observer';
export type WhiteboardConnectionState = {
  phase: 'connecting' | 'online' | 'offline' | 'blocked'; pending: number;
  localWriteLimited?: boolean;
  durableOutbox?: boolean;
  role: 'owner' | 'editor' | 'commenter' | 'viewer'; archived: boolean; epoch?: number | null;
  /** Server sync/update already applied to this document; durability ACK never advances it. */
  appliedRevision?: { epoch: number; seq: number } | null;
  peers: Extract<WhiteboardServerMessage, { type: 'presence' }>['peers']; reason: string | null;
  retryAttempt: number; duplicateAcks: number; lastAckSequence: number | null; lastAckReceipt: {updateId:string;gestureId:string;seq:number}|null;
};

/** A durability ACK may arrive before the corresponding authoritative update. */
export function whiteboardCommandRevision(state: WhiteboardConnectionState) {
  const revision = state.appliedRevision;
  if (state.phase !== 'online' || state.pending || !revision || (state.lastAckSequence ?? 0) > revision.seq) return null;
  return revision;
}

const REMOTE = Symbol('whiteboard-server');
// The gateway accepts at most 32 queued frames per socket. Keep a large reserve
// for the handshake, presence and network scheduling while durable updates await ACK.
const OUTBOUND_UPDATE_WINDOW = 8;
// Keep only a bounded previous presence frame for byte-identical heartbeat deduplication.
const RETAINED_PRESENCE_CHARACTERS = 64 * 1024;
type InboundFrame = { message: WhiteboardServerMessage; presenceText?: string };
export function bytesToBase64(bytes: Uint8Array): string { let out = ''; for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(out); }
export function base64ToBytes(value: string): Uint8Array { return Uint8Array.from(atob(value), c => c.charCodeAt(0)); }
/** Authenticated realtime transport with an encrypted, bounded IndexedDB outbox when available. */
export class WhiteboardProvider {
  private socket: WebSocket | null = null;
  private readonly observationInstance:string|null;
  private socketGeneration=0;
  // Current-provider memory only: exact raw intents already sent without an own ACK.
  // The server Principal and existing idempotency checks remain identity authority.
  private receiptIntents=new Map<string,Readonly<{intent:Extract<WhiteboardPendingMessage,{type:'update'}>;frame:string;bytes:number;token:string;boardId:string;socket:WebSocket}>>();
  private receiptReplayTimer:ReturnType<typeof setTimeout>|null=null;

  private retryRequest: symbol | null = null;
  private readonly removeUpdateAdmission: () => void;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private handshake: ReturnType<typeof setTimeout> | null = null;
  private sessionTimer: ReturnType<typeof setInterval>;
  private presenceTimer: ReturnType<typeof setTimeout> | null = null;
  private nextPresenceAt = 0;
  private latestPresence: Extract<WhiteboardClientMessage, { type: 'awareness' }> | null = null;
  private stopped = false;
  private ready = false;
  private retry = 0;
  private epoch: number | null = null;
  private seq: number | null = null;
  private token = getStoredSessionToken();
  private refreshingToken: string | null = null;
  private persistenceTail: Promise<void> = Promise.resolve();
  private readonly outbox: WhiteboardDurableOutbox | null;
  private readonly acked = new Set<string>();
  // Sent on the current authenticated socket, then removed by another tab’s durable ACK.
  // This is attribution only; no server receipt is invented by reconciliation.
  private readonly awaitingReceipt = new Set<string>();
  private readonly retryableClose = new WeakSet<WebSocket>();
  private inFlight = new Set<string>();
  private persisted = new Set<string>();
  private pending: WhiteboardPendingMessage[] = [];
  private readonly pendingMessageBytes = new WeakMap<WhiteboardPendingMessage, number>();
  private readonly claimOwner=crypto.randomUUID();
  private draining=false;
  private drainRequested=false;
  private readonly peerTimer:ReturnType<typeof setInterval>;
  private unsubscribeOutbox:(()=>void)|null=null;
  private reconcileQueued=false;
  private reconcileRequested=false;
  private state: WhiteboardConnectionState = { phase: 'connecting', pending: 0, role: 'viewer', archived: false, epoch: null, peers: [], reason: null, retryAttempt: 0, duplicateAcks: 0, lastAckSequence: null, lastAckReceipt:null };
  constructor(private doc: Y.Doc, private boardId: string, private onState: (state: WhiteboardConnectionState) => void, outbox?: WhiteboardDurableOutbox | null, private readonly receiptObserver?:WhiteboardReceiptObserver) {
    this.observationInstance=receiptObserver?crypto.randomUUID():null;
    this.outbox = outbox === undefined ? createWhiteboardOutbox(boardId) : outbox;
    this.subscribeOutbox();
    this.peerTimer=setInterval(()=>{
      if(this.stopped||!this.ready||this.refreshingToken!==null)return;
      void this.queuePersistence(async()=>{
        if(this.outbox?.claim&&this.token)for(const id of this.inFlight){
          if(await this.outbox.claim(this.token,id,this.claimOwner,10000))continue;
          // A suspended tab may lose its lease. Fence its old socket before any
          // later ACK or send and require a new authoritative server handshake.
          const socket=this.socket;this.socket=null;this.ready=false;this.inFlight.clear();socket?.close();
          this.connect('OUTBOX_CLAIM_LOST');return;
        }
        await this.reconcileOutbox();
      }).catch(()=>this.block('OUTBOX_WRITE_FAILED',false));
    },2000);
    this.removeUpdateAdmission = setWhiteboardUpdateAdmission(doc, (update, origin) => {
      if (this.exceedsCapacity(this.pendingMessage(update, origin))) {
        if (!this.state.localWriteLimited) this.publish({ localWriteLimited: true });
        throw new Error('PENDING_LIMIT');
      }
    });
    doc.on('update', this.onUpdate);
    if (typeof window !== 'undefined') { window.addEventListener('offline', this.onOffline); window.addEventListener('online', this.onOnline); }
    this.sessionTimer = setInterval(() => {
      const next = getStoredSessionToken();
      if (next === this.token) return;
      if (!next) { this.block('SESSION_REVOKED'); return; }
      void this.refreshAuth(next);
    }, 1000);
    if (this.outbox && this.token) void this.restoreOutbox(this.token); else this.connect();
  }
  private async refreshAuth(next: string) {
    const previous=this.token; if(!previous || next===previous || this.stopped || this.refreshingToken!==null)return;
    this.clearReceiptIntents();this.refreshingToken=next;
    try { await this.queuePersistence(async()=>{
      if(this.outbox)await this.outbox.rebind(previous,next);
      if(this.token!==previous)return;
      // Advance the persistence generation even if the page closed while the atomic
      // rebind was committing. Already queued writes must never recreate the old token.
      this.token=next;
      this.subscribeOutbox();
      if(this.stopped)return;
      this.ready=false;this.socket?.close();this.connect('AUTH_REFRESH');
    }); }
    catch { this.block('OUTBOX_WRITE_FAILED',false); return; }
    finally { this.refreshingToken=null; }
  }
  private queuePersistence(operation:()=>Promise<void>):Promise<void>{
    const next=this.persistenceTail.then(operation,operation);
    this.persistenceTail=next.catch(()=>undefined);
    return next;
  }
  private needsReauthorization=false;
  private pendingReauthorization:Promise<void>|null=null;
  private pendingPreviewNeedsReplay=false;
  private isAcknowledged(updateId:string){
    for(const receipt of this.acked)if(receipt.startsWith(`${updateId}:`))return true;
    return false;
  }
  private requestPeerReconcile(){
    if(this.stopped||!this.ready||this.refreshingToken!==null)return;
    this.reconcileRequested=true;if(this.reconcileQueued)return;this.reconcileQueued=true;
    void this.queuePersistence(async()=>{
      this.reconcileRequested=false;await this.reconcileOutbox();
    }).catch(()=>this.block('OUTBOX_CORRUPT',false)).finally(()=>{
      this.reconcileQueued=false;if(this.reconcileRequested)this.requestPeerReconcile();
    });
  }
  private subscribeOutbox(){
    this.unsubscribeOutbox?.();this.unsubscribeOutbox=null;
    if(this.token&&this.outbox?.subscribe)this.unsubscribeOutbox=this.outbox.subscribe(this.token,()=>{
      this.requestPeerReconcile();
    });
  }
  private async reconcileOutbox(){
    const token=this.token;if(!this.outbox||!token||this.stopped)return;
    const restored=await this.outbox.restore(token);
    if(this.stopped||token!==this.token)return;
    if(restored.revoked){this.block('SESSION_REVOKED');return;}
    if(this.ready&&(!['owner','editor'].includes(this.state.role)||this.state.archived))return;
    if(this.epoch!==null&&restored.updates.some(item=>item.epoch!==this.epoch)){this.block('STALE_EPOCH');return;}
    const unsaved=this.pending.filter(item=>!this.persisted.has(item.updateId)&&!this.isAcknowledged(item.updateId));
    const restoredIds=new Set(restored.updates.map(item=>item.updateId));
    const added=restored.updates.filter(item=>!this.persisted.has(item.updateId)&&!this.isAcknowledged(item.updateId));
    for(const item of this.pending){
      if(this.inFlight.has(item.updateId)&&!restoredIds.has(item.updateId))this.awaitingReceipt.add(`${item.updateId}:${item.gestureId}`);
    }
    while(this.awaitingReceipt.size>WHITEBOARD_SYNC.pendingUpdates)this.awaitingReceipt.delete(this.awaitingReceipt.values().next().value!);
    this.pending=[...restored.updates.filter(item=>!this.isAcknowledged(item.updateId)),...unsaved];
    const capacity=this.combinedCapacity();
    if(capacity.count>WHITEBOARD_SYNC.pendingUpdates||capacity.bytes>WHITEBOARD_SYNC.pendingBytes){this.block('PENDING_LIMIT',false);return;}
    this.persisted=restoredIds;
    for(const id of this.inFlight)if(!restoredIds.has(id))this.inFlight.delete(id);
    if(this.ready){
      for(const item of added){const value=item.type==='update'?item.update:item.inverseUpdate;if(value)Y.applyUpdate(this.doc,base64ToBytes(value),REMOTE);}
    }else this.pendingPreviewNeedsReplay=this.pending.length>0;
    this.publish({});this.drain();this.scheduleReceiptReplay();
  }
  private async restoreOutbox(token: string) {
    try {
      const restored = await this.outbox!.restore(token);
      if (this.stopped || token !== this.token) return;
      if (restored.revoked) { this.clearReceiptIntents();this.needsReauthorization=true;this.pending=[];this.persisted.clear();this.doc.transact(()=>{this.doc.getMap('objects').clear();this.doc.getMap('deletedObjects').clear();},REMOTE);this.connect('FRESH_AUTH_REQUIRED');return; }
      this.pending = restored.updates; this.persisted = new Set(restored.updates.map(item => item.updateId));
      this.pendingPreviewNeedsReplay=restored.updates.length>0;
      this.publish({ pending: this.pending.length }); this.connect(restored.updates.length ? 'RESTORED_OUTBOX' : null);
    } catch { this.block('OUTBOX_CORRUPT', false); }
  }
  private observeAcceptedReceipt(receipt:{updateId:string;gestureId:string;seq:number},socketGeneration:number){
    if(!this.receiptObserver||!this.observationInstance)return;
    // Observation cannot enter the protocol-error catch or change synchronization.
    try{void Promise.resolve(this.receiptObserver(Object.freeze({providerInstance:this.observationInstance,socketGeneration,updateId:receipt.updateId,gestureId:receipt.gestureId,seq:receipt.seq}))).catch(()=>undefined);}catch{/* Private optional diagnostics never affect sync. */}
  }
  commandRevision() { return whiteboardCommandRevision(this.state); }
  private publish(patch: Partial<WhiteboardConnectionState>) { this.state = { ...this.state, ...patch, pending: this.pending.length, durableOutbox: this.outbox !== null }; this.onState(this.state); }
  private onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === REMOTE || this.stopped) return;
    if (!this.epoch || !['owner','editor'].includes(this.state.role) || this.state.archived) { this.block('WRITE_DENIED'); return; }
    const message = this.pendingMessage(update, origin);
    if (this.exceedsCapacity(message)) { this.block('PENDING_LIMIT'); return; }
    this.pending.push(message);
    this.publish({ localWriteLimited: false });
    if(!this.outbox){this.persisted.add(message.updateId);this.drain();return;}
    void this.queuePersistence(async()=>{const token=this.token;if(!token)throw new Error('SESSION_CHANGED');await this.outbox!.persist(token,message);this.persisted.add(message.updateId);if(this.ready&&!this.stopped&&this.refreshingToken===null&&this.token===token&&this.pending.some(item=>item.updateId===message.updateId))this.drain();})
      .catch(() => this.block('OUTBOX_WRITE_FAILED', false));
  };
  private pendingMessage(update: Uint8Array, origin: unknown): WhiteboardPendingMessage {
    const gestureId=typeof origin==='object'&&origin!==null&&'gestureId' in origin&&typeof origin.gestureId==='string'?origin.gestureId:typeof origin==='object'&&origin!==null&&'receiptGestureId' in origin&&typeof origin.receiptGestureId==='string'?origin.receiptGestureId:crypto.randomUUID();
    const intent=typeof origin==='object'&&origin!==null&&'restoreDeletion' in origin?origin.restoreDeletion as {deleteGestureId:string;objectIds:string[];includeInverse?:boolean}|undefined:undefined;
    return intent?{type:'restore-deletion',epoch:this.epoch ?? 1,updateId:crypto.randomUUID(),gestureId,deleteGestureId:intent.deleteGestureId,objectIds:[...intent.objectIds],inverseUpdate:bytesToBase64(update)}:{ type: 'update', epoch: this.epoch ?? 1, updateId: crypto.randomUUID(), gestureId, update: bytesToBase64(update) };
  }
  private exceedsCapacity(message: WhiteboardPendingMessage) {
    const capacity = this.combinedCapacity(message);
    return capacity.count > WHITEBOARD_SYNC.pendingUpdates || capacity.bytes > WHITEBOARD_SYNC.pendingBytes;
  }
  private combinedCapacity(additional?:WhiteboardPendingMessage){
    const sizes=new Map<string,number>();
    for(const debt of this.receiptIntents.values())sizes.set(debt.intent.updateId,debt.bytes);
    for(const intent of [...this.pending,...(additional?[additional]:[])]){
      let bytes = this.pendingMessageBytes.get(intent);
      if (bytes === undefined) {
        bytes = new TextEncoder().encode(JSON.stringify(intent)).byteLength;
        this.pendingMessageBytes.set(intent, bytes);
      }
      sizes.set(intent.updateId,Math.max(sizes.get(intent.updateId)??0,bytes));
    }
    return {count:sizes.size,bytes:[...sizes.values()].reduce((total,bytes)=>total+bytes,0)};
  }
  private outstandingUpdates(){
    return new Set([...this.inFlight,...[...this.awaitingReceipt].map(key=>key.slice(0,key.indexOf(':')))]).size;
  }
  private clearReceiptIntents(){
    this.receiptIntents.clear();
    if(this.receiptReplayTimer)clearTimeout(this.receiptReplayTimer);this.receiptReplayTimer=null;
  }
  private dischargeReceiptIntent(updateId:string){
    this.receiptIntents.delete(updateId);
  }
  private send(message: WhiteboardClientMessage) {
    const socket=this.socket;if(socket?.readyState!==WebSocket.OPEN)return false;
    const serialized=JSON.stringify(message),previous=this.receiptIntents.get('updateId' in message?message.updateId:'');
    if(message.type==='update'&&previous&&(previous.token!==this.token||previous.boardId!==this.boardId||previous.intent.epoch!==message.epoch||previous.intent.gestureId!==message.gestureId||previous.intent.update!==message.update)){this.block('ACK_CONFLICT',false);return false;}
    const frame=message.type==='update'&&previous?previous.frame:serialized;
    const bytes=new TextEncoder().encode(frame).byteLength;
    if(message.type==='update'&&!previous){const capacity=this.combinedCapacity(message);if(capacity.count>WHITEBOARD_SYNC.pendingUpdates||capacity.bytes>WHITEBOARD_SYNC.pendingBytes){this.block('PENDING_LIMIT',false);return false;}}
    socket.send(frame);
    if(message.type==='update'&&this.token){
      if(previous){this.receiptIntents.set(message.updateId,Object.freeze({...previous,socket}));}
      else{this.receiptIntents.set(message.updateId,Object.freeze({intent:Object.freeze({...message}),frame,bytes,token:this.token,boardId:this.boardId,socket}));}
    }
    return true;
  }
  private scheduleReceiptReplay(){
    if(this.receiptReplayTimer||this.stopped||!this.ready||this.refreshingToken!==null||this.needsReauthorization||!this.receiptIntents.size)return;
    // A separate task preserves the fresh-unsolicited-ACK rejection before any resend.
    this.receiptReplayTimer=setTimeout(()=>{
      this.receiptReplayTimer=null;const socket=this.socket,token=this.token,epoch=this.epoch;
      if(this.stopped||!this.ready||this.refreshingToken!==null||this.needsReauthorization||!socket||socket.readyState!==WebSocket.OPEN||!token)return;
      if(getStoredSessionToken()!==token||!['owner','editor'].includes(this.state.role)||this.state.archived){this.clearReceiptIntents();return;}
      if(this.pending.some(item=>item.type==='restore-deletion'))return;
      try{
        for(const [id,debt] of this.receiptIntents){
          if(this.outstandingUpdates()>=OUTBOUND_UPDATE_WINDOW)break;
          if(debt.token!==token||debt.boardId!==this.boardId||debt.intent.epoch!==epoch){this.dischargeReceiptIntent(id);continue;}
          if(debt.socket===socket||this.pending.some(item=>item.updateId===id))continue;
          socket.send(debt.frame);
          // Eligibility is for an actual successful send on this current socket only.
          this.receiptIntents.set(id,Object.freeze({...debt,socket}));
          this.awaitingReceipt.add(`${id}:${debt.intent.gestureId}`);
        }
      }catch{this.block('OUTBOX_WRITE_FAILED',false);}
    },0);
  }
  private releaseClaims(){
    const token=this.token;if(!token||!this.outbox?.releaseClaims)return Promise.resolve();
    return this.queuePersistence(()=>this.outbox!.releaseClaims!(token,this.claimOwner));
  }
  private drain() {
    if(this.outbox?.claim){void this.drainClaimed();return;}
    if (!this.ready || this.stopped || this.refreshingToken !== null) return;
    // A restore is an ordered server command: predecessor delete ACK first, and
    // no subsequent raw edit may overtake the authoritative restoration ACK.
    if(this.pending.some(item=>item.type==='restore-deletion'&&this.inFlight.has(item.updateId)))return;
    for (const message of this.pending) {
      if (this.outstandingUpdates() >= OUTBOUND_UPDATE_WINDOW) break;
      if (this.inFlight.has(message.updateId)) continue;
      if (!this.persisted.has(message.updateId)) break;
      if (this.socket?.readyState !== WebSocket.OPEN) break;
      if(message.type==='restore-deletion'&&this.inFlight.size)return;
      if(this.send(message))this.inFlight.add(message.updateId);
      if(message.type==='restore-deletion')return;
    }
  }
  private async drainClaimed(){
    if(this.draining){this.drainRequested=true;return;}
    if(!this.ready||this.stopped||this.refreshingToken!==null||!this.token)return;
    this.draining=true;this.drainRequested=false;const token=this.token,socket=this.socket,epoch=this.epoch;
    let claimDenied=false;
    try{
      if(this.pending.some(item=>item.type==='restore-deletion'&&this.inFlight.has(item.updateId)))return;
      // ACKs splice pending while a durable claim awaits. Iterate a stable batch
      // so removal of a predecessor cannot skip its causal successor.
      for(const message of [...this.pending]){
        if(this.outstandingUpdates()>=OUTBOUND_UPDATE_WINDOW)break;
        if(this.isAcknowledged(message.updateId)||!this.pending.some(item=>item.updateId===message.updateId&&item.gestureId===message.gestureId))continue;
        if(this.inFlight.has(message.updateId))continue;
        if(!this.persisted.has(message.updateId))break;
        if(message.type==='restore-deletion'&&this.inFlight.size)return;
        const claimed=await this.outbox!.claim!(token,message.updateId,this.claimOwner,10000);
        if(this.stopped||!this.ready||this.refreshingToken!==null||token!==this.token||epoch!==this.epoch||socket!==this.socket||socket?.readyState!==WebSocket.OPEN)return;
        if(!claimed){claimDenied=true;break;}
        if(this.isAcknowledged(message.updateId)||this.inFlight.has(message.updateId)||!this.pending.some(item=>item.updateId===message.updateId&&item.gestureId===message.gestureId))continue;
        // Replay may consume slots while the durable claim is awaiting.
        if(this.outstandingUpdates()>=OUTBOUND_UPDATE_WINDOW)break;
        if(this.send(message))this.inFlight.add(message.updateId);
        if(message.type==='restore-deletion')return;
      }
    }catch{this.block('OUTBOX_WRITE_FAILED',false);}finally{
      this.draining=false;
      // Persistence/reconciliation may request another batch during the await.
      // A denied lease waits for the existing peer/reconcile wakeup, never spins.
      if(this.drainRequested&&!claimDenied){this.drainRequested=false;this.drain();}
    }
  }
  private clearPresence() {
    if (this.presenceTimer !== null) clearTimeout(this.presenceTimer);
    this.presenceTimer = null;
    this.latestPresence = null;
    this.nextPresenceAt = 0;
  }
  private schedulePresence() {
    if (this.presenceTimer !== null || !this.ready || this.stopped || this.pending.length || !this.latestPresence) return;
    const delay = Math.ceil(this.nextPresenceAt - performance.now());
    if (delay > 0) {
      this.presenceTimer = setTimeout(() => {
        this.presenceTimer = null;
        this.schedulePresence();
      }, delay);
      return;
    }
    // A viewport or pointer outside the presence contract must not terminate document sync.
    if (!WhiteboardClientMessage.safeParse(this.latestPresence).success) {
      this.latestPresence = null;
      return;
    }
    if (this.send(this.latestPresence)) {
      this.latestPresence = null;
      this.nextPresenceAt = performance.now() + WHITEBOARD_COLLABORATION_LIMITS.presenceMinimumIntervalMs;
    }
  }
  private onOffline = () => {
    if (this.stopped) return;
    this.retryRequest = null;
    if (this.timer) clearTimeout(this.timer);
    if (this.handshake) clearTimeout(this.handshake);
    // Browser offline mode does not reliably close an existing WebSocket.
    // Detach it before closing so a delayed close cannot schedule a stale retry.
    const socket = this.socket; this.socket = null; this.ready = false; this.inFlight.clear(); this.clearPresence();
    void this.releaseClaims().catch(()=>this.block('OUTBOX_WRITE_FAILED',false));
    this.publish({ phase: 'offline', peers: [], reason: 'CONNECTION_LOST' });
    socket?.close();
  };
  private onOnline = () => { if (!this.stopped) this.retryNow(); };
  private connect(reason: string | null = null) {
    if (this.stopped) return;
    this.retryRequest = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { this.publish({ phase: 'offline', reason: 'CONNECTION_LOST' }); return; }
    if (!this.token || getStoredSessionToken() !== this.token) { this.block('SESSION_CHANGED'); return; }
    if(this.receiptReplayTimer)clearTimeout(this.receiptReplayTimer);this.receiptReplayTimer=null;
    this.awaitingReceipt.clear();
    this.clearPresence();
    this.ready = false; this.inFlight.clear(); this.publish({ phase: this.epoch ? 'offline' : 'connecting', reason, retryAttempt: this.retry });
    const socket = new WebSocket(apiWebSocketUrl(WHITEBOARD_SYNC.path.replace(':boardId', encodeURIComponent(this.boardId))), [WHITEBOARD_SYNC.protocol, WHITEBOARD_SYNC.bearerSubprotocolPrefix + this.token]);
    this.socket = socket;const socketGeneration=++this.socketGeneration;
    const handshake=setTimeout(()=>{if(!this.stopped&&this.socket===socket)socket.close();},10000);this.handshake=handshake;
    socket.onopen = () => {if(this.stopped||this.socket!==socket)return;socket.send(JSON.stringify({ type: 'hello', stateVector: bytesToBase64(Y.encodeStateVector(this.doc)), ...(this.epoch && this.seq !== null ? { resume: { epoch: this.epoch, seq: this.seq } } : {}) }));};
    let reauthorizing = false, cancelled = false, deferredBytes = 0;
    const deferredMessages: InboundFrame[] = [];
    let lastPresenceFrame: string | undefined;
    const handleMessage = (frame: InboundFrame) => {
      if (this.stopped || this.socket !== socket) return;
      const { message, presenceText } = frame;
      try {
        if (message.type === 'error') {
          if (message.recoverable) { this.retryableClose.add(socket); this.publish({ phase: 'offline', reason: message.code }); socket.close(); return; }
          this.block(message.code); return;
        }
        if (message.type === 'sync' && this.needsReauthorization) {
          this.clearReceiptIntents();
          if(!this.outbox?.reauthorize||!this.token){this.block('OUTBOX_REVOKED',false);return;}
          reauthorizing=true;const token=this.token;
          const authorization=this.pendingReauthorization??=this.queuePersistence(()=>this.outbox!.reauthorize!(token));
          void authorization.then(()=>{
            if(!this.stopped&&this.token===token){this.needsReauthorization=false;this.pendingReauthorization=null;}
            if(cancelled||this.stopped||this.socket!==socket||this.token!==token)return;
            reauthorizing=false;handleMessage(frame);
            deferredBytes=0;for(const deferred of deferredMessages.splice(0))handleMessage(deferred);
          }).catch(()=>this.block('OUTBOX_REAUTHORIZATION_FAILED',false));return;
        }
        if (message.type === 'sync') {
          if(this.receiptReplayTimer)clearTimeout(this.receiptReplayTimer);this.receiptReplayTimer=null;
          this.awaitingReceipt.clear();
          if (this.epoch !== null && this.epoch !== message.epoch) { this.block('STALE_EPOCH'); return; }
          if (this.seq !== null && message.seq < this.seq) { this.block('STALE_SEQUENCE'); return; }
          if(!['owner','editor'].includes(message.role)||message.archived)this.clearReceiptIntents();
          // Fresh server authorization explicitly rejected this generation's writes.
          // Regrant must start empty instead of reviving rejected delete/undo intents.
          if ((!['owner','editor'].includes(message.role) || message.archived) && this.pending.length) { this.block('WRITE_DENIED', true); return; }
          Y.applyUpdate(this.doc, base64ToBytes(message.update), REMOTE);
          if(this.pendingPreviewNeedsReplay){
            for(const pending of this.pending){
              const delta=pending.type==='update'?pending.update:pending.inverseUpdate;
              // Legacy intents without an exact inverse cannot safely replay
              // over a later redo tombstone. Preserve the draft and fail closed.
              if(!delta)throw new Error('RESTORE_PREVIEW_MISSING');
              Y.applyUpdate(this.doc,base64ToBytes(delta),REMOTE);
            }
            this.pendingPreviewNeedsReplay=false;
          }
          this.epoch = message.epoch; this.seq = message.seq; this.ready = true; this.retry = 0;
          clearTimeout(handshake);
          this.publish({ phase: 'online', role: message.role, archived: message.archived, epoch: message.epoch, appliedRevision: { epoch: message.epoch, seq: message.seq }, reason: null, retryAttempt: 0 });
          this.inFlight.clear(); this.drain();this.scheduleReceiptReplay(); if (!this.pending.length) this.schedulePresence();
        } else if (message.type === 'update') {
          if (!this.ready || message.epoch !== this.epoch) { this.block('STALE_EPOCH'); return; }
          if (this.seq !== null && message.seq <= this.seq) return;
          Y.applyUpdate(this.doc, base64ToBytes(message.update), REMOTE);
          this.seq = message.seq;
          this.publish({ appliedRevision: { epoch: message.epoch, seq: message.seq } });
        } else if (message.type === 'ack') {
          if (!this.ready) { this.block('PROTOCOL_ERROR'); return; }
          const index = this.pending.findIndex(item => item.updateId === message.updateId);
          const receiptKey=`${message.updateId}:${message.gestureId}`;
          if (index < 0 || this.pending[index]?.gestureId!==message.gestureId) {
            if(index<0&&this.awaitingReceipt.delete(receiptKey)){
              this.dischargeReceiptIntent(message.updateId);this.acked.add(receiptKey);
              while(this.acked.size>WHITEBOARD_SYNC.pendingUpdates)this.acked.delete(this.acked.values().next().value!);
              this.publish({lastAckSequence:message.seq,lastAckReceipt:{updateId:message.updateId,gestureId:message.gestureId,seq:message.seq}});
              this.observeAcceptedReceipt(message,socketGeneration);this.drain();this.scheduleReceiptReplay();
              return;
            }
            if (this.acked.has(receiptKey)) { this.publish({ duplicateAcks: this.state.duplicateAcks + 1 }); return; }
            this.block('ACK_CONFLICT'); return;
          }
          if (!this.inFlight.has(message.updateId)) { this.block('ACK_CONFLICT'); return; }
          this.dischargeReceiptIntent(message.updateId);this.pending.splice(index, 1); this.inFlight.delete(message.updateId); this.persisted.delete(message.updateId); this.acked.add(receiptKey);
          if (this.outbox) void this.queuePersistence(async()=>{const token=this.token;if(!token)throw new Error('SESSION_CHANGED');await this.outbox!.acknowledge(token,message.updateId);}).catch(()=>this.block('OUTBOX_WRITE_FAILED',false));
          while (this.acked.size > WHITEBOARD_SYNC.pendingUpdates) this.acked.delete(this.acked.values().next().value!);
          this.publish({ localWriteLimited: false, lastAckSequence: message.seq, lastAckReceipt:{updateId:message.updateId,gestureId:message.gestureId,seq:message.seq} });
          this.observeAcceptedReceipt(message,socketGeneration);
          this.drain();this.scheduleReceiptReplay(); if (!this.pending.length) this.schedulePresence();
        } else if (message.type === 'recovery') {
          if (message.disposition === 'access-revoked') { this.block('ACCESS_REVOKED'); return; }
          if (message.disposition === 'board-archived') { this.block('BOARD_ARCHIVED'); return; }
          if (message.disposition === 'reload-required') { this.block(message.code); return; }
          if (message.disposition === 'retry-later') { this.retryableClose.add(socket); socket.close(); this.publish({ phase: 'offline', reason: message.code }); return; }
          this.publish({ reason: null });
        } else if (message.type === 'presence') {
          if (presenceText !== undefined && presenceText === lastPresenceFrame) return;
          lastPresenceFrame = presenceText;
          this.publish({ peers: message.peers });
        }
      } catch { this.block('PROTOCOL_ERROR'); }
    };
    socket.onmessage=event=>{
      if(this.stopped||this.socket!==socket)return;
      try{
        if(typeof event.data!=='string'||event.data.length>WHITEBOARD_SYNC.outboundDocumentFrameBytes)throw new Error('FRAME_LIMIT');
        // An identical, previously validated presence frame cannot change the visible state.
        if (!reauthorizing && event.data === lastPresenceFrame) return;
        const size=new TextEncoder().encode(event.data).byteLength;if(size>WHITEBOARD_SYNC.outboundDocumentFrameBytes)throw new Error('FRAME_LIMIT');
        const message=WhiteboardServerMessage.parse(JSON.parse(event.data));
        const frame: InboundFrame = {
          message,
          presenceText: message.type === 'presence' && event.data.length <= RETAINED_PRESENCE_CHARACTERS ? event.data : undefined,
        };
        if(reauthorizing){
          // Never queue authorization loss behind an earlier successful sync.
          if((message.type==='error'&&!message.recoverable)||(message.type==='recovery'&&['access-revoked','board-archived','reload-required'].includes(message.disposition))){
            cancelled=true;deferredMessages.length=0;deferredBytes=0;handleMessage(frame);return;
          }
          if(deferredMessages.length>=WHITEBOARD_SYNC.pendingUpdates||deferredBytes+size>WHITEBOARD_SYNC.pendingBytes)throw new Error('FRAME_LIMIT');
          deferredBytes+=size;deferredMessages.push(frame);
        }else handleMessage(frame);
      }catch{cancelled=true;deferredMessages.length=0;deferredBytes=0;this.block('PROTOCOL_ERROR');}
    };
    socket.onclose = event => {
      if (this.stopped || this.socket !== socket) return;
      clearTimeout(handshake);cancelled=true;deferredMessages.length=0;deferredBytes=0;lastPresenceFrame=undefined;
      this.ready = false; this.inFlight.clear(); this.clearPresence();
      void this.releaseClaims().catch(()=>this.block('OUTBOX_WRITE_FAILED',false));
      if ([1008, 4001, 4003, 4401, 4403].includes(event.code) && !this.retryableClose.has(socket)) { this.block('ACCESS_DENIED'); return; }
      const delay = Math.min(15000, 500 * 2 ** Math.min(this.retry++, 5));
      this.publish({ phase: 'offline', peers: [], reason: this.state.reason ?? 'CONNECTION_LOST', retryAttempt: this.retry });
      this.timer = setTimeout(() => { if (this.socket === socket) this.connect('RETRYING'); }, delay);
    };
    socket.onerror = () => {if(!this.stopped&&this.socket===socket)socket.close();};
  }
  awareness(cursor: { x: number; y: number } | null, selected: string[], editingObjectId: string | null = null, collaboration?: {viewport:{centerX:number;centerY:number;zoom:number;revision:number};presenting:boolean;followingActorId:string|null}, pointer: Extract<WhiteboardClientMessage,{type:"awareness"}>["pointer"]=null) {
    if (!this.ready || this.stopped || (cursor && (!Number.isFinite(cursor.x) || !Number.isFinite(cursor.y)))) return;
    this.latestPresence = { type: 'awareness', pointer, cursor, selected: selected.slice(0,WHITEBOARD_COLLABORATION_LIMITS.selectionIds), editingObjectId,viewport:collaboration?.viewport??null,presenting:collaboration?.presenting??false,followingActorId:collaboration?.followingActorId??null };
    this.schedulePresence();
  }
  retryNow() {
    if (this.stopped || this.state.phase === 'blocked' || this.retryRequest || (this.socket && this.socket.readyState === WebSocket.CONNECTING)) return;
    if (this.timer) clearTimeout(this.timer);
    if (this.handshake) clearTimeout(this.handshake);
    this.timer = null;
    this.retry = 0;
    const request = Symbol('manual-retry');
    this.retryRequest = request;
    // Closing can dispatch a delayed callback while IndexedDB is still restoring.
    const socket = this.socket;
    this.socket = null;
    this.ready = false;
    this.inFlight.clear();
    this.clearPresence();
    socket?.close();
    this.publish({ phase: this.epoch ? 'offline' : 'connecting', peers: [], reason: 'MANUAL_RETRY', retryAttempt: 0 });
    if (!this.outbox) { this.connect('MANUAL_RETRY'); return; }
    void this.releaseClaims().then(() => this.queuePersistence(async () => {
      if (this.retryRequest !== request || this.stopped) return;
      await this.reconcileOutbox();
      if (this.retryRequest === request) this.connect('MANUAL_RETRY');
    })).catch(() => { if (this.retryRequest === request) this.block('OUTBOX_CORRUPT', false); });
  }
  private block(reason: string, persistRevocation = ['ACCESS_REVOKED','ACCESS_DENIED','SESSION_REVOKED'].includes(reason)) {
    if (this.stopped) return;
    const token=this.token,outbox=this.outbox;
    this.close(!persistRevocation); if (persistRevocation) { this.pending = []; this.persisted.clear(); }
    // Hide and remove locally visible content after access loss; no clear update is sent.
    this.doc.transact(() => { this.doc.getMap('objects').clear(); this.doc.getMap('deletedObjects').clear(); }, REMOTE);
    this.publish({ phase: 'blocked', role: 'viewer', peers: [], reason });
    if (persistRevocation && token && outbox) void outbox.revoke(token).finally(()=>outbox.close());
  }
  close(closeOutbox = true) { this.clearReceiptIntents(); if (typeof window !== 'undefined') { window.removeEventListener('offline', this.onOffline); window.removeEventListener('online', this.onOnline); } this.clearPresence(); this.stopped = true; this.ready = false; this.inFlight.clear();this.awaitingReceipt.clear(); if (this.timer) clearTimeout(this.timer); if (this.handshake) clearTimeout(this.handshake); clearInterval(this.sessionTimer);clearInterval(this.peerTimer);this.unsubscribeOutbox?.(); this.removeUpdateAdmission(); this.doc.off('update', this.onUpdate); this.socket?.close();void this.releaseClaims().catch(()=>undefined).finally(()=>{if(closeOutbox)this.outbox?.close();}); }
}
