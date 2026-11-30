import React from 'react';
import { createRoot } from 'react-dom/client';
import * as Y from 'yjs';
import { createWhiteboardDocument, executeCommands, readObjects, type WhiteboardObject } from '@repo/whiteboard-core';
import { type WhiteboardClientMessage, WhiteboardServerMessage } from '@repo/contracts/whiteboard-sync';
import { WhiteboardProvider, bytesToBase64, type WhiteboardConnectionState } from '../../lib/whiteboard-provider';
import { SESSION_TOKEN_STORAGE_KEY } from '../../lib/api-client';
import { CollaborativeThinkingEditor } from '../../components/whiteboard/collaborative-thinking-editor';
import '../../app/globals.css';

const boardId = '22222222-2222-4222-8222-222222222222';
const oneWay = 12;
const tick = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
const rounded = (value: number) => Math.round(value * 100) / 100;
const percentile = (samples: number[], p: number) => [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * p) - 1]!;
const notes = (id: string, text = '已编辑'): WhiteboardObject => ({
  id, schemaVersion: 1, kind: 'sticky', text, geometry: { x: 10, y: 100, width: 180, height: 180, rotation: 0 },
  style: { fill: '#FFE99A' }, parentId: null, orderKey: id,
});

function peer(x: number) {
  return { actorId: 'fixture-peer', displayName: 'Fixture peer', principalKind: 'user' as const,
    avatarUrl: null, contributorColor: '#123456', cursor: { x, y: 20 }, selected: [],
    editingObjectId: null, pointer: null, viewport: null, presenting: false, followingActorId: null, expiresAt: '2100-01-01T00:00:00.000Z' };
}

type WireFrame = { message: WhiteboardClientMessage; sentAt: number };
class FixtureSocket {
  static OPEN = 1;
  static active: FixtureSocket;
  readyState = 1;
  onopen?: () => void;
  onmessage?: (event: MessageEvent) => void;
  onclose?: (event: CloseEvent) => void;
  frames: WireFrame[] = [];
  whenSent?: (message: WireFrame) => void;
  constructor() {
    FixtureSocket.active = this;
    queueMicrotask(() => this.onopen?.());
  }
  send(text: string) {
    const item = { message: JSON.parse(text) as WhiteboardClientMessage, sentAt: performance.now() };
    this.frames.push(item);
    this.whenSent?.(item);
  }
  receive(message: WhiteboardServerMessage | string) {
    if (typeof message !== 'string') WhiteboardServerMessage.parse(message);
    this.onmessage?.(new MessageEvent('message', { data: typeof message === 'string' ? message : JSON.stringify(message) }));
  }
  close() { this.readyState = 3; }
}

async function providerScenario<T>(work: (
  provider: WhiteboardProvider, socket: FixtureSocket, doc: Y.Doc, server: Y.Doc, states: Array<{ state: WhiteboardConnectionState; at: number }>,
) => Promise<T>) {
  window.WebSocket = FixtureSocket as unknown as typeof WebSocket;
  localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, 'disposable-board-fixture');
  const doc = createWhiteboardDocument();
  const server = createWhiteboardDocument();
  const states: Array<{ state: WhiteboardConnectionState; at: number }> = [];
  const provider = new WhiteboardProvider(doc, boardId, state => states.push({ state, at: performance.now() }), null);
  try {
    const socket = FixtureSocket.active;
    await Promise.resolve();
    if (socket.frames[0]?.message.type !== "hello") throw Error("Fixture handshake did not start");
    socket.receive({ type: 'sync', epoch: 1, seq: 0, role: 'editor', archived: false, update: bytesToBase64(Y.encodeStateAsUpdate(server)) });
    return await work(provider, socket, doc, server, states);
  } finally { provider.close(); doc.destroy(); server.destroy(); }
}

const exactCursor = (item: WireFrame, expected: number) => item.message.type === 'awareness' && item.message.cursor?.x === expected;

async function measureTransport() {
  return providerScenario(async (provider, socket, doc, _server, states) => {
    socket.whenSent = item => {
      if (item.message.type === 'awareness' && item.message.cursor) {
        const x = item.message.cursor.x;
        void tick(oneWay).then(() => tick(oneWay)).then(() => socket.receive({ type: 'presence', peers: [peer(x)] }));
      }
    };
    const start = performance.now();
    provider.awareness({ x: 17, y: 20 }, []);
    for (let index = 0; index < 120 && !states.some(item => item.state.peers[0]?.cursor?.x === 17); index++) await tick(10);
    const first = socket.frames.find(item => exactCursor(item, 17));
    const receive = states.find(item => item.state.peers[0]?.cursor?.x === 17);
    if (!first || !receive) throw Error('First pointer never reached the simulated peer: ' + JSON.stringify({ frames: socket.frames, states: states.map(value => value.state) }));

    // A fresh local command must occupy the durable send window before ephemeral work.
    executeCommands(doc, [{ type: 'create', object: notes('pending') }], 'fixture-local-edit');
    const durable = socket.frames.find(item => item.message.type === 'update');
    if (durable?.message.type !== 'update') throw Error('Missing durable edit');
    provider.awareness({ x: 71, y: 20 }, []);
    provider.awareness({ x: 72, y: 20 }, []);
    await tick(100);
    const escapedBeforeAck = socket.frames.some(item => exactCursor(item, 71) || exactCursor(item, 72));
    const ackAt = performance.now();
    socket.receive({ type: 'ack', updateId: durable.message.updateId, gestureId: durable.message.gestureId, seq: 1 });
    await tick(125);
    const recovered = socket.frames.find(item => exactCursor(item, 72));
    if (!recovered) throw Error('Trailing sample did not resume after ACK');

    // Make the rate limit observable when fast input follows a sent sample.
    const burstStart = performance.now();
    provider.awareness({ x: 101, y: 20 }, []);
    provider.awareness({ x: 102, y: 20 }, []);
    await tick(125);
    const burst = socket.frames.filter(item => item.sentAt >= burstStart && item.message.type === 'awareness');
    const shortestGateMs = Math.min(...burst.slice(1).map((item, i) => item.sentAt - burst[i]!.sentAt));
    return { sendMs: rounded(first.sentAt - start), peerMs: rounded(receive.at - start),
      simulatedNetworkMs: rounded(receive.at - first.sentAt), networkDelayBudgetMs: oneWay * 2,
      afterAckSendMs: rounded(recovered.sentAt - ackAt), escapedBeforeAck, latestBurstDelivered: burst.some(item => exactCursor(item, 102)),
      shortestGateMs: Number.isFinite(shortestGateMs) ? rounded(shortestGateMs) : null,
      durablePendingAfterAck: states.at(-1)?.state.pending };
  });
}

async function measurePresence() {
  return providerScenario(async (_provider, socket, _doc, _server, states) => {
    const initial = states.length;
    const start = performance.now();
    const original = JSON.stringify({ type: 'presence', peers: [peer(40)] });
    for (let i = 0; i < 10; i++) socket.receive(original);
    socket.receive({ type: 'presence', peers: [peer(41)] });
    const latest = states.at(-1)?.state.peers[0]?.cursor?.x;
    return { firstAppliedMs: rounded(states[initial]!.at - start), visibleNotifications: states.length - initial,
      receivedFrames: 11, latestCursor: latest };
  });
}

async function measureRemoteUpdates() {
  return providerScenario(async (_provider, socket, doc, server, states) => {
    const frames: string[] = [];
    for (let index = 1; index <= 40; index++) {
      const vector = Y.encodeStateVector(server);
      executeCommands(server, [{ type: 'create', object: notes(`remote-${index}`, `Remote text ${index} `.repeat(26)) }], 'fixture-remote-edit');
      frames.push(JSON.stringify({ type: 'update', epoch: 1, seq: index, update: bytesToBase64(Y.encodeStateAsUpdate(server, vector)) }));
    }
    const realParse = JSON.parse;
    const framesInTest = new Set(frames);
    let jsonDecodes = 0;
    JSON.parse = ((value: string, reviver?: Parameters<typeof JSON.parse>[1]) => {
      if (framesInTest.has(value)) jsonDecodes++;
      return realParse(value, reviver);
    }) as typeof JSON.parse;
    const applyDurations: number[] = [];
    try {
      for (const value of frames) {
        const start = performance.now();
        socket.receive(value);
        applyDurations.push(performance.now() - start);
      }
    } finally { JSON.parse = realParse; }
    const objects = readObjects(doc);
    return { frames: frames.length, jsonDecodes, applyP95Ms: rounded(percentile(applyDurations, .95)),
      totalApplyMs: rounded(applyDurations.reduce((a, b) => a + b, 0)), appliedSeq: states.at(-1)?.state.appliedRevision?.seq,
      objects: objects.length, expectedText: objects.some(object => object.id === 'remote-40' && object.text.startsWith('Remote text 40')) };
  });
}

const pointerDoc = createWhiteboardDocument();
const cursorSamples: Array<{ cursor: { x: number; y: number } | null; at: number }> = [];
createRoot(document.getElementById('root')!).render(<div style={{ width: '100vw', height: '100vh' }}>
  <CollaborativeThinkingEditor boardId={boardId} clientId="pointer-fixture" doc={pointerDoc} title="协作性能夹具" status="本机夹具"
    readOnly={false} onAwareness={cursor => cursorSamples.push({ cursor, at: performance.now() })} />
</div>);

async function measurePointerFrames() {
  const surface = document.querySelector<HTMLElement>('[data-testid="board-live-surface"]');
  if (!surface) throw Error('Live board surface is missing');
  await frame();
  const samplesPerFrame: number[] = [];
  const inputCpu: number[] = [];
  const latestDelays: number[] = [];
  const worldPositions: number[] = [];
  const move = (x: number) => surface.dispatchEvent(new PointerEvent('pointermove', {
    bubbles: true, pointerType: 'mouse', pointerId: 1, clientX: x, clientY: 140,
  }));
  for (let index = 0; index < 20; index++) {
    const previousCount = cursorSamples.length;
    const start = performance.now();
    move(100 + index * 3);
    const latestEvent = performance.now();
    move(102 + index * 3);
    inputCpu.push(performance.now() - start);
    await frame();
    const received = cursorSamples.slice(previousCount).filter(sample => sample.cursor);
    samplesPerFrame.push(received.length);
    if (received.length) {
      const last = received.at(-1)!;
      latestDelays.push(last.at - latestEvent);
      worldPositions.push(last.cursor!.x);
    }
  }
  const oldCount = cursorSamples.length;
  move(999);
  surface.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body, pointerId: 1 }));
  await frame();
  const lastBatch = cursorSamples.slice(oldCount);
  return { inputEvents: 40, frames: 20, publishedSamples: samplesPerFrame.reduce((a, b) => a + b, 0),
    maximumFramePublications: Math.max(...samplesPerFrame), inputCpuP95Ms: rounded(percentile(inputCpu, .95)),
    latestToPresenceP95Ms: rounded(percentile(latestDelays, .95)), latestSampleCorrect: worldPositions.length === 20
      && worldPositions.every((value, index) => value === 102 + index * 3),
    leaveOnlyClears: lastBatch.length === 1 && lastBatch[0]?.cursor === null };
}

Object.assign(window, { boardPerformanceScenarios: { 99: measureTransport, 100: measurePresence, 101: measureRemoteUpdates, 102: measurePointerFrames } });
