import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {performance as monotonicClock} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';
import {cpus, loadavg, platform} from 'node:os';
import {expect, test, type APIRequestContext, type Page} from '@playwright/test';
import * as Y from 'yjs';
import {WHITEBOARD_SYNC, WhiteboardServerMessage} from '@repo/contracts/whiteboard-sync';
import {apiOrigin, archiveAcceptanceBoard, boardApi, canonicalBoardSnapshot, canonicalRows,
  createAcceptanceBoard, createCommands, object, objectPoint, openBoard, operate, settled} from './board-acceptance-support';
import {installBrowserMeasurements, markPhase} from './board-performance-support';
import {loginBoardSoakActor, removeBoardSoakIdentities, seedBoardSoakIdentities, type SoakIdentity} from './support/board-soak-identities';
import {expectBoardSynced} from './support/board-sync-status';
import {observeRuntimeChunks, verifyRuntimeIdentity} from './board-runtime-evidence';
import {summarizeFrameCadence} from '../scripts/board-performance-policy.mjs';
import {FULLSTACK_E2E as fixture} from './fullstack-smoke-fixture';

const peers = 10;
const editsPerPeer = 60;
const durationMs = 10_000;
const senderWindow = 8;
const trials = Number(process.env.BOARD_COLLABORATION_TRIALS ?? 5);
const boardSizes = [...new Set((process.env.BOARD_COLLABORATION_OBJECTS ?? '20').split(',').map(Number))];
if (boardSizes.some(count => count !== 20 && count !== 1000)) throw Error('INVALID_BOARD_COLLABORATION_OBJECTS');
const scenarioNames = ['drag', 'remote', 'mixed'] as const;
const scenarioFilter = process.env.BOARD_COLLABORATION_SCENARIO;
const scenarios = scenarioNames.filter(scenario => !scenarioFilter || scenario === scenarioFilter);
if (!scenarios.length) throw Error('INVALID_BOARD_COLLABORATION_SCENARIO');
const selectedIds = Array.from({length: 10}, (_, i) => `local-${i}`);
const remoteIds = Array.from({length: peers}, (_, i) => `remote-${i}`);
const percentile95 = (samples: number[]) => !samples.length ? null : [...samples].sort((a, b) => a - b)[Math.ceil(.95 * samples.length) - 1];
const rounded = (value: number) => Math.round(value * 100) / 100;
const runtimePaths = ['pnpm-lock.yaml', 'apps/api/package.json', 'apps/api/src', 'apps/api/scripts/start-fullstack-smoke-api.ts',
  'apps/web/package.json', 'apps/web/next.config.mjs', 'apps/web/tailwind.config.ts', 'apps/web/app', 'apps/web/components',
  'apps/web/lib', 'packages/whiteboard-core', 'packages/contracts'].map(path => `:(top)${path}`);

function verifySourceCommit() {
  const revision = process.env.BOARD_COLLABORATION_BUILD_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim();
  expect(revision).toMatch(/^[a-f0-9]{40}$/);
  execFileSync('git', ['diff', '--quiet', revision, '--', ...runtimePaths]);
  expect(execFileSync('git', ['ls-files', '--others', '--exclude-standard', '--', ...runtimePaths],
    {encoding: 'utf8'}).trim()).toBe('');
  return revision;
}

type Ack = {seq: number; ms: number; at: number};
type Peer = {socket: WebSocket; updates: string[]; receipts: Ack[]; failures: string[]; pending: Map<string, number>; queuedMs: number[]};
type ReceivedFrame = {at: number; text: string};
type DisplaySample = {id: string; edits: number; at: number};

async function login(request: APIRequestContext, actor: Pick<SoakIdentity, 'userId' | 'email' | 'password'>) {
  const response = await request.post(`${apiOrigin()}/auth/login`, {data: {email: actor.email, password: actor.password}});
  expect(response.ok()).toBe(true);
  const session = await response.json() as {userId: string; sessionToken: string};
  expect(session.userId).toBe(actor.userId);
  expect(session.sessionToken).toBeTruthy();
  return session.sessionToken;
}

function connectPeer(boardId: string, token: string, objectId: string): Promise<Peer> {
  return new Promise((resolve, reject) => {
    const url = apiOrigin().replace(/^http/, 'ws') + WHITEBOARD_SYNC.path.replace(':boardId', boardId);
    const socket = new WebSocket(url, [WHITEBOARD_SYNC.protocol, WHITEBOARD_SYNC.bearerSubprotocolPrefix + token]);
    const peer: Peer = {socket, updates: [], receipts: [], failures: [], pending: new Map(), queuedMs: []};
    const timeout = setTimeout(() => { socket.close(); reject(Error('COLLABORATION_HANDSHAKE_TIMEOUT')); }, 30_000);
    socket.addEventListener('open', () => socket.send(JSON.stringify({type: 'hello', stateVector: 'AA=='})));
    socket.addEventListener('error', () => {
      peer.failures.push('SOCKET_ERROR');
      clearTimeout(timeout); reject(Error('COLLABORATION_SOCKET_ERROR'));
    });
    socket.addEventListener('close', event => {
      if (peer.receipts.length < editsPerPeer) peer.failures.push(`SOCKET_CLOSED_${event.code}`);
    });
    socket.addEventListener('message', event => {
      // Record metadata only. Peer documents each edit a distinct shared text.
      const parsed = WhiteboardServerMessage.safeParse(JSON.parse(String(event.data)));
      if (!parsed.success) { peer.failures.push('INVALID_SERVER_FRAME'); return; }
      const message = parsed.data;
      if (message.type === 'error') { peer.failures.push(message.code); return; }
      if (message.type === 'sync') {
        clearTimeout(timeout);
        if (message.role !== 'editor') { socket.close(); reject(Error('COLLABORATION_EDITOR_ROLE_REQUIRED')); return; }
        const doc = new Y.Doc();
        try {
          Y.applyUpdate(doc, Buffer.from(message.update, 'base64'));
          const current = doc.getMap<Y.Map<unknown>>('objects').get(objectId)?.get('text');
          if (!(current instanceof Y.Text)) throw Error('COLLABORATION_TEXT_MISSING');
          for (let index = 0; index < editsPerPeer; index++) {
            const before = Y.encodeStateVector(doc);
            current.insert(current.length, String(index % 10));
            const updateId = crypto.randomUUID();
            peer.updates.push(JSON.stringify({type: 'update', epoch: message.epoch, updateId,
              gestureId: updateId, update: Buffer.from(Y.encodeStateAsUpdate(doc, before)).toString('base64')}));
          }
          resolve(peer);
        } catch (error) { socket.close(); reject(error); }
        finally { doc.destroy(); }
      }
      if (message.type === 'ack') {
        const sent = peer.pending.get(message.updateId);
        if (sent === undefined) { peer.failures.push('UNEXPECTED_OR_DUPLICATE_ACK'); return; }
        peer.pending.delete(message.updateId);
        const at = monotonicClock.now();
        peer.receipts.push({seq: message.seq, ms: rounded(at - sent), at});
      }
    });
  });
}

/** Tap receipt arrival inside the observer page, before the product listens to each socket. */
async function installReceiptClock(page: Page) {
  await page.addInitScript(() => {
    const wire: ReceivedFrame[] = [];
    class ObservedSocket extends WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        if (!String(url).includes('/whiteboards/') || !String(url).endsWith('/sync')) return;
        this.addEventListener('message', event => {
          if (typeof event.data !== 'string') return;
          if (event.data.startsWith('{"type":"update"') || event.data.startsWith('{"type":"sync"')) {
            wire.push({at: performance.now(), text: event.data});
          }
        });
      }
    }
    window.WebSocket = ObservedSocket;
    Object.assign(window, { boardReceiptTimes: wire });
  });
}

async function startProjectionClock(page: Page) {
  await page.evaluate(() => {
    const mirror = document.querySelector('[data-testid="board-a11y-mirror"]')!;
    const values: DisplaySample[] = [];
    const input: number[] = [];
    const firstLocalGeometry = () => mirror.querySelector<HTMLElement>('li[data-object-id="local-0"]')?.dataset.geometry;
    const initialGeometry = firstLocalGeometry();
    const commits: number[] = [];
    const latest = new Map<string, number>();
    const projectionObserver = new MutationObserver(changes => {
      if (input.length && firstLocalGeometry() !== initialGeometry && !commits.length) {
        requestAnimationFrame(() => requestAnimationFrame(() => { if (!commits.length) commits.push(performance.now()); }));
      }
      for (const change of changes) {
        const changed = change.type === 'childList' ? [...change.addedNodes] : [change.target];
        for (const note of changed) {
          if (!(note instanceof HTMLElement)) continue;
          const id = note.dataset.objectId;
          if (!id?.startsWith('remote-')) continue;
          const edits = (note.dataset.objectText?.length ?? 0) - 4;
          if (edits <= (latest.get(id) ?? 0)) continue;
          latest.set(id, edits);
          requestAnimationFrame(() => requestAnimationFrame(() => values.push({id, edits, at: performance.now()})));
        }
      }
    });
    projectionObserver.observe(mirror, {subtree: true, childList: true, attributeFilter: ['data-object-text', 'data-geometry']});
    document.addEventListener('pointerup', () => input.push(performance.now()), {capture: true});
    Object.assign(window, { boardProjectionTimes: values, boardPointerUpTimes: input, boardCommitTimes: commits, projectionObserver });
  });
}

function matchRemoteDisplay(frames: ReceivedFrame[], samples: DisplaySample[], activeUntil: number) {
  const mirror = new Y.Doc();
  const arrivals = new Map(remoteIds.map(id => [id, [] as number[]]));
  const projections = new Map(remoteIds.map(id => [id, [] as number[]]));
  try {
    // Match individual source edits even when one sync or catch-up contains
    // several of them, and ignore the observer's independent local transform.
    for (const {at, text} of frames) {
      const message = WhiteboardServerMessage.parse(JSON.parse(text));
      if (message.type !== 'sync' && message.type !== 'update') continue;
      Y.applyUpdate(mirror, Buffer.from(message.update, 'base64'));
      const objects = mirror.getMap<Y.Map<unknown>>('objects');
      for (const [id, times] of arrivals) {
        const value = objects.get(id)?.get('text');
        if (value instanceof Y.Text) while (times.length < value.length - 4) times.push(at);
      }
    }
    for (const {id, edits, at} of samples) {
      const times = projections.get(id)!;
      while (times.length < edits) times.push(at);
    }
    const latencies = [...arrivals].flatMap(([id, times]) => times.map((at, i) => projections.get(id)![i]! - at));
    expect(latencies.every(value => Number.isFinite(value) && value >= 0)).toBe(true);
    return {latencies, duringActive: [...arrivals.values()].flat().filter(at => at <= activeUntil).length};
  } finally { mirror.destroy(); }
}

async function selectGroup(page: Page) {
  const first = await objectPoint(page, 'local-0'), last = await objectPoint(page, 'local-9');
  await page.mouse.move(first.x - 50, first.y - 50);
  await page.mouse.down();
  await page.mouse.move(last.x + 50, last.y + 50, {steps: 12});
  await page.mouse.up();
  await expect(page.getByTestId('board-a11y-selection-announcement')).toHaveText('已选择 10 个对象');
  await settled(page);
  return first;
}

for (const boardObjects of boardSizes) for (const scenario of scenarios) test(`Board collaboration performance: ${scenario} (${boardObjects} objects)`, async ({page, browser, request, baseURL}, info) => {
  test.setTimeout(20 * 60_000);
  expect(Number.isInteger(trials) && trials > 0).toBe(true);
  const reportPrefix = process.env.BOARD_COLLABORATION_REPORT && (boardSizes.length > 1
    ? `${process.env.BOARD_COLLABORATION_REPORT}.${boardObjects}` : process.env.BOARD_COLLABORATION_REPORT);
  const sourceCommit = verifySourceCommit();
  const owner = await loginBoardSoakActor(page, {...fixture, role: 'owner'}, 120_000);
  const state = await page.context().storageState();
  const identities: SoakIdentity[] = await seedBoardSoakIdentities(peers + 1);
  const records = [];
  try {
    const editors = [];
    for (const actor of identities.slice(1)) {
      editors.push({actor, token: await login(request, actor)});
    }
    for (let trial = 1; trial <= trials; trial++) {
      const boardId = await createAcceptanceBoard(request, owner, `Collaboration performance ${trial} ${scenario}`);
      const context = await browser.newContext({baseURL, storageState: state, viewport: {width: 1440, height: 900}});
      const observer = await context.newPage();
      const collectChunks = observeRuntimeChunks(observer, process.env.BOARD_COLLABORATION_BUILD_DIR);
      observer.setDefaultNavigationTimeout(120_000);
      const connected: Peer[] = [];
      let stage = 'setup';
      let activeHostLoad: number | null = null;
      let measuredFrames: Record<string, number[]> | undefined;
      let measuredMoves: number | undefined;
      try {
        const local = scenario !== 'remote', remote = scenario !== 'drag';
        const seeded = [
          ...selectedIds.map((id, i) => object(id, 'sticky', 240 + i % 5 * 125, 235 + Math.floor(i / 5) * 128, id, 80, 80)),
          ...remoteIds.map((id, i) => object(id, 'sticky', 200 + i * 105, 590, 'seed', 76, 76)),
          ...Array.from({length: boardObjects - selectedIds.length - remoteIds.length}, (_, i) =>
            object(`background-${i}`, 'sticky', 1600 + i % 35 * 140, 160 + Math.floor(i / 35) * 120, 'Context', 80, 80)),
        ];
        for (let start = 0; start < seeded.length; start += 200) {
          await operate(request, owner, boardId, createCommands(seeded.slice(start, start + 200)));
        }
        if (remote) {
          for (const [index, {actor, token}] of editors.entries()) {
            await boardApi(request, owner, 'PUT', `/whiteboards/${boardId}/members`, {userId: actor.userId, role: 'editor'});
            connected.push(await connectPeer(boardId, token, remoteIds[index]!));
          }
        }
        await installBrowserMeasurements(observer, 'drain'); await installReceiptClock(observer);
        await openBoard(observer, boardId, seeded.length);
        const runtime = await verifyRuntimeIdentity(request, sourceCommit, await collectChunks(),
          process.env.BOARD_COLLABORATION_BUILD_DIR, verifySourceCommit);
        const point = local ? await selectGroup(observer) : null;
        const original = await canonicalRows(observer);
        await startProjectionClock(observer);
        console.log(`[board-collaboration-performance] ${scenario} trial=${trial} ready peers=${connected.length} objects=${seeded.length}`);
        await markPhase(observer, 'calibration');
        await delay(1000);
        if (point) { await observer.mouse.move(point.x, point.y); await observer.mouse.down(); }
        const activeStartedAt = await observer.evaluate(phase => {
          window.__boardPerformance.phase = phase;
          return window.performance.now();
        }, scenario);
        stage = 'active';
        activeHostLoad = loadavg()[0]!;
        const started = monotonicClock.now();
        const producers = Promise.allSettled(connected.map(async (peer, actor) => {
          for (const [index, payload] of peer.updates.entries()) {
            const generatedAt = started + index * durationMs / editsPerPeer + actor * 2;
            await delay(Math.max(0, generatedAt - monotonicClock.now()));
            // The workload keeps its generation schedule while the transport
            // waits for confirmation slots, as the product's outbox does.
            while (peer.pending.size >= senderWindow && !peer.failures.length && monotonicClock.now() - started < 120_000) await delay(8);
            if (peer.pending.size >= senderWindow || peer.failures.length || peer.socket.readyState !== WebSocket.OPEN) {
              throw Error(`COLLABORATION_SENDER_STALLED:${actor}:${peer.receipts.length}:${peer.failures.join(',')}`);
            }
            const id = (JSON.parse(payload) as {updateId: string}).updateId;
            const sentAt = monotonicClock.now();
            peer.queuedMs.push(Math.max(0, sentAt - generatedAt));
            peer.pending.set(id, sentAt);
            peer.socket.send(payload);
          }
        }));
        const drag = async () => {
          if (!point) return 0;
          let steps = 0;
          while (monotonicClock.now() < started + durationMs) {
            const progress = Math.min(1, (monotonicClock.now() - started) / durationMs);
            await observer.mouse.move(point.x + 60 * progress, point.y - 80 * progress);
            steps++;
            await delay(Math.max(0, started + steps * 1000 / 60 - monotonicClock.now()));
          }
          await observer.mouse.move(point.x + 60, point.y - 80);
          return steps;
        };
        const [moves] = await Promise.all([drag(), delay(durationMs)]);
        measuredMoves = moves;
        const activeUntil = await observer.evaluate(() => {
          window.__boardPerformance.phase = 'drain';
          return window.performance.now();
        });
        stage = 'drain';
        const dispatchedAt = point ? await observer.evaluate(() => performance.now()) : null;
        if (point) await observer.mouse.up();
        const edits = remote ? peers * editsPerPeer : 0;
        const wantedText = remote ? 'seed' + '0123456789'.repeat(editsPerPeer / 10) : 'seed';
        const sendResults = await producers;
        expect(sendResults.flatMap(result => result.status === 'rejected' ? [String(result.reason)] : [])).toEqual([]);
        await expect.poll(() => connected.flatMap(peer => peer.receipts).length, {timeout: 120_000}).toBe(edits);
        expect(connected.flatMap(peer => peer.failures)).toEqual([]);
        const receipts = connected.flatMap(peer => peer.receipts);
        expect(new Set(receipts.map(receipt => receipt.seq)).size).toBe(edits);
        expect(connected.every(peer => peer.pending.size === 0 && peer.receipts.length === editsPerPeer)).toBe(true);
        await expect.poll(async () => (await canonicalRows(observer)).filter(row => remoteIds.includes(row.id)).map(row => row.text),
          {timeout: 120_000}).toEqual(remoteIds.map(() => wantedText));
        stage = 'verification';
        if (point) await expect.poll(async () => {
          const deltas = (await canonicalRows(observer)).filter(row => selectedIds.includes(row.id)).map(row => {
            const before = original.find(value => value.id === row.id)!;
            return {x: (row.geometry.x - before.geometry.x) * point.zoom, y: (row.geometry.y - before.geometry.y) * point.zoom};
          });
          const first = deltas[0]!;
          // Fabric may snap the endpoint by up to five screen pixels.
          if (deltas.length === selectedIds.length && deltas.every(delta =>
            Math.abs(delta.x - 60) < 7 && Math.abs(delta.y + 80) < 7 &&
            Math.abs(delta.x - first.x) < 1 && Math.abs(delta.y - first.y) < 1)) return 'all ten moved together';
          return deltas.map(delta => ({x: rounded(delta.x), y: rounded(delta.y)}));
        }).toBe('all ten moved together');
        if (point) await expectBoardSynced(observer);
        await settled(observer);
        await markPhase(observer, 'idle');
        const clocks = await observer.evaluate(() => {
          const w = window as typeof window & {boardReceiptTimes: ReceivedFrame[]; boardProjectionTimes: DisplaySample[]; boardPointerUpTimes: number[];
            boardCommitTimes: number[]};
          return {receipt: w.boardReceiptTimes, projection: w.boardProjectionTimes, pointerUp: w.boardPointerUpTimes, frames: w.__boardPerformance.frames,
            commits: w.boardCommitTimes, now: performance.now()};
        });
        measuredFrames = clocks.frames;
        const remotePresentation = matchRemoteDisplay(clocks.receipt, clocks.projection, activeStartedAt + durationMs);
        expect(remotePresentation.latencies).toHaveLength(edits);
        let pointerFeedbackMs: number | null = null;
        if (point) {
          expect(clocks.pointerUp).toHaveLength(1);
          expect(clocks.commits).toHaveLength(1);
          pointerFeedbackMs = clocks.commits[0]! - clocks.pointerUp[0]!;
          expect(Number.isFinite(pointerFeedbackMs) && pointerFeedbackMs >= 0).toBe(true);
          await observer.getByRole('button', {name: '撤销', exact: true}).click();
          await expect.poll(async () => (await canonicalRows(observer)).filter(row => selectedIds.includes(row.id)))
            .toEqual(original.filter(row => selectedIds.includes(row.id)));
          await expectBoardSynced(observer);
        }
        const snapshot = await canonicalBoardSnapshot(request, owner, boardId);
        expect(snapshot.objects).toHaveLength(seeded.length);
        const persisted = [...snapshot.objects].sort((a, b) => a.id.localeCompare(b.id)).map(row => ({id: row.id, text: row.text, geometry: row.geometry}));
        await openBoard(observer, boardId, seeded.length);
        expect((await canonicalRows(observer)).map(row => ({id: row.id, text: row.text, geometry: row.geometry}))).toEqual(persisted);
        expect(persisted.filter(row => remoteIds.includes(row.id)).map(row => row.text)).toEqual(remoteIds.map(() => wantedText));
        if (point) expect(moves).toBeGreaterThanOrEqual(120);
        const samples = clocks.frames[scenario] ?? [];
        expect(samples.length).toBeGreaterThan(20);
        const cadence = summarizeFrameCadence(samples);
        const drainSamples = clocks.frames.drain ?? [];
        const drainCadence = summarizeFrameCadence(drainSamples);
        const meetsFrameBudget = (value: typeof cadence) => value.p95Ms <= 16.7 + 1e-9 && value.slowIntervalRate <= .05;
        const activePassed60Hz = meetsFrameBudget(cadence), drainPassed60Hz = meetsFrameBudget(drainCadence);
        const record = {trial, scenario, moves, edits, activeDurationMs: activeUntil - activeStartedAt,
          hostLoad: {start: activeHostLoad, end: loadavg()[0]}, frameCadence: cadence, samples, remoteFrameCount: clocks.receipt.length,
          drainFrameCadence: drainCadence, drainSamples,
          calibration: summarizeFrameCadence(clocks.frames.calibration ?? []), ackP95Ms: percentile95(receipts.map(value => value.ms)),
          allRemoteAcksElapsedMs: receipts.length ? rounded(Math.max(...receipts.map(value => value.at)) - started) : null,
          senderQueueP95Ms: percentile95(connected.flatMap(peer => peer.queuedMs)),
          remoteEditsReceivedDuringActive: remotePresentation.duringActive,
          remoteReceiptToProjectionPlusTwoFramesP95Ms: percentile95(remotePresentation.latencies),
          localPointerUpToProjectionPlusTwoFramesMs: pointerFeedbackMs,
          localDispatchToVerifiedProjectionUpperBoundMs: dispatchedAt === null ? null : clocks.now - dispatchedAt,
          converged: true, undoVerified: local, activePassed60Hz, drainPassed60Hz, passed60Hz: activePassed60Hz && drainPassed60Hz};
        const report = {sourceCommit, runtime, browser: browser.version(), platform: platform(), cpu: cpus()[0]?.model, viewport: {width: 1440, height: 900},
          durationMs, peers, editsPerPeer, senderWindow, boardObjects, records: [...records, record]};
        const reportPath = reportPrefix ? `${reportPrefix}.${scenario}.json` : info.outputPath('collaboration-performance.json');
        expect(verifySourceCommit()).toBe(sourceCommit);
        await writeFile(reportPath, JSON.stringify(report, null, 2));
        records.push(record);
        console.log(`[board-collaboration-performance] ${scenario} trial=${trial} cadence=${JSON.stringify(cadence)} ackP95=${record.ackP95Ms}`);
      } catch (error) {
        const frames = measuredFrames ?? await observer.evaluate(() => window.__boardPerformance?.frames ?? null).catch(() => null);
        const failure = {sourceCommit, scenario, trial, stage, boardObjects, frames, moves: measuredMoves ?? null,
          hostLoad: {start: activeHostLoad, end: loadavg()[0]}, editors: connected.map(peer => ({
          sent: peer.queuedMs.length, acknowledged: peer.receipts.length, pending: peer.pending.size, errors: peer.failures,
        }))};
        const failurePath = reportPrefix ? `${reportPrefix}.${scenario}-${trial}.failure.json` : info.outputPath(`collaboration-${trial}-failure.json`);
        await writeFile(failurePath, JSON.stringify(failure, null, 2));
        // Retain the failure and still collect the remaining trials for the denominator.
        expect.soft(error instanceof Error ? error.stack ?? error.message : String(error), `${scenario} trial ${trial} (${stage})`).toBeUndefined();
      } finally {
        for (const peer of connected) peer.socket.close();
        await context.close();
        await archiveAcceptanceBoard(request, owner, boardId);
      }
    }
  } finally { await removeBoardSoakIdentities(identities); }
  if (process.env.BOARD_COLLABORATION_ENFORCE_60HZ === '1') {
    expect(records).toHaveLength(trials);
    expect(records.every(record => record.passed60Hz)).toBe(true);
  }
});
