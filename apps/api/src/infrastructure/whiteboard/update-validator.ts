import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { context, type BuildContext } from 'esbuild';
import { WhiteboardCommandBatch, type WhiteboardCommand, type WhiteboardObject } from '@repo/contracts/whiteboard-document';
import { WHITEBOARD_SYNC } from '@repo/contracts/whiteboard-sync';
import { WHITEBOARD_UPDATE_LIMITS } from '@repo/whiteboard-core';
import { WhiteboardCollaborationError, type WhiteboardDeletionChange, type WhiteboardDeletionProof, type ValidatedWhiteboardUpdate, type WhiteboardUpdateValidator } from '../../application/whiteboard/collaboration-ports';
import { ConsoleLogger } from '../logging/console-logger';
import type { WorkerValidationInput } from './update-validator-input';
import { currentOperationTraceId } from '../../application/ports/operation-trace';

type ValidationMode = WorkerValidationInput['mode'];
type DiagnosticContext = { traceId: string; validatorCallId: string; startedAt: number; inputBytes: number; mode?: ValidationMode };
type UnavailableReason = 'queue_capacity' | 'queue_deadline' | 'invalid_deadline' | 'worker_deadline' | 'worker_error' | 'worker_exit';
const diagnosticLogger = new ConsoleLogger();
function diagnosticContext(inputBytes: number, mode?: ValidationMode): DiagnosticContext {
  const validatorCallId = randomUUID();
  return { traceId: currentOperationTraceId() ?? validatorCallId, validatorCallId, startedAt: performance.now(), inputBytes, mode };
}
function unavailable(context: DiagnosticContext, reason: UnavailableReason, extra: { queueElapsedMs?: number; workerElapsedMs?: number; errorCode?: string; exitCode?: number } = {}) {
  // Never include workerData, stdout/stderr, raw errors or document identifiers.
  try { diagnosticLogger.error('whiteboard_validator_unavailable', { traceId: context.traceId, err: {
    reason, validatorCallId: context.validatorCallId, mode: context.mode, inputBytes: context.inputBytes,
    elapsedMs: Math.max(0, Math.round(performance.now() - context.startedAt)), ...extra,
  } }); } catch { /* Diagnostic sink failure must preserve the validator rejection. */ }
  return new WhiteboardCollaborationError('VALIDATOR_UNAVAILABLE');
}

// 10k document writes clone the Yjs graph: 128 MiB exhausts the worker heap.
// Two 256 MiB workers retain the previous aggregate 512 MiB old-generation cap.
export const WHITEBOARD_VALIDATOR_LIMITS = { vectorBytes: WHITEBOARD_SYNC.stateVectorBytes, commandBytes: 262144, workerHeapMb: 256, timeoutMs: 5000, concurrent: 2, queued: 64, queuedBytes: 64 * 1024 * 1024, queueWaitMs: 10000 } as const;
/** FIFO admission is bounded by count, retained input bytes and waiting time. */
export class WhiteboardValidationQueue {
  private active = 0;
  private bytes = 0;
  private readonly waiting: Array<{ bytes: number; timer: ReturnType<typeof setTimeout>; resolve: (release: () => void) => void }> = [];
  constructor(private readonly limits: { concurrent: number; queued: number; queuedBytes: number; queueWaitMs: number } = WHITEBOARD_VALIDATOR_LIMITS) {}
  get hasSpareSlot(): boolean { return this.active < this.limits.concurrent; }
  async acquire(bytes: number, context: DiagnosticContext = diagnosticContext(bytes)): Promise<() => void> {
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw new WhiteboardCollaborationError('VALIDATION_FAILED');
    if (this.active < this.limits.concurrent) { this.active++; return this.releaseHandle(); }
    if (this.waiting.length >= this.limits.queued || this.bytes + bytes > this.limits.queuedBytes) throw unavailable(context, 'queue_capacity');
    return new Promise((resolve, reject) => {
      const entry = { bytes, resolve, timer: setTimeout(() => {
        const index = this.waiting.indexOf(entry);
        if (index >= 0) { this.waiting.splice(index, 1); this.bytes -= entry.bytes; }
        reject(unavailable(context, 'queue_deadline'));
      }, this.limits.queueWaitMs) };
      this.waiting.push(entry); this.bytes += bytes;
    });
  }
  private releaseHandle(): () => void {
    let released = false;
    return () => {
      if (released) return; released = true; this.active--;
      const entry = this.waiting.shift();
      if (entry) { clearTimeout(entry.timer); this.bytes -= entry.bytes; this.active++; entry.resolve(this.releaseHandle()); }
    };
  }
}
const admission = new WhiteboardValidationQueue();
const workerEntry = new URL('./update-validator-worker.ts', import.meta.url);
let workerProgram: string | undefined;
let workerCompilationStarted = false;
type SpareWorker = { worker: Worker; failure?: { errorCode: string }; discard(): void };
let spareWorker: SpareWorker | undefined;

function workerErrorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ERR_WORKER_OUT_OF_MEMORY'
    ? 'ERR_WORKER_OUT_OF_MEMORY' : 'other';
}

function startWorker(program: string | undefined, payload?: WorkerValidationInput): Worker {
  return new Worker(program ?? workerEntry, {
    eval: program !== undefined, execArgv: program === undefined ? ['--import', 'tsx'] : [], workerData: payload,
    resourceLimits: { maxOldGenerationSizeMb: WHITEBOARD_VALIDATOR_LIMITS.workerHeapMb, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
    stdout: true, stderr: true,
  });
}

function prepareSpare(): void {
  if (spareWorker || !workerProgram || !admission.hasSpareSlot) return;
  let worker: Worker;
  try { worker = startWorker(workerProgram); }
  catch { return; } // A speculative launch failure leaves the cold path available.
  const rememberError = (error: unknown) => { spare.failure = { errorCode: workerErrorCode(error) }; };
  const discard = () => {
    if (spareWorker === spare) spareWorker = undefined;
    worker.off('error', rememberError);
    worker.off('exit', discard);
  };
  const spare: SpareWorker = { worker, discard };
  spareWorker = spare;
  worker.on('error', rememberError);
  worker.once('exit', discard);
  worker.unref();
}

function warmWorker(): void {
  if (workerCompilationStarted) return;
  workerCompilationStarted = true;
  // Build only trusted code. Cold jobs can use the source entry immediately
  // and never wait for compilation or a spare to finish booting.
  void (async () => {
    let compiler: BuildContext | undefined, timer: ReturnType<typeof setTimeout> | undefined;
    let expired = false;
    try {
      compiler = await context({
        entryPoints: [fileURLToPath(workerEntry)],
        bundle: true, platform: 'node', target: 'node22', format: 'cjs', write: false, logLevel: 'silent',
      });
      const build = compiler;
      timer = setTimeout(() => {
        expired = true;
        void build.cancel().catch(() => undefined);
      }, WHITEBOARD_VALIDATOR_LIMITS.timeoutMs);
      timer.unref();
      const result = await build.rebuild();
      if (!expired) {
        workerProgram = result.outputFiles?.[0]?.text;
        prepareSpare();
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      await compiler?.dispose();
    }
  })().catch(() => {
    try { diagnosticLogger.info('whiteboard_validator_bundle_unavailable', {traceId: randomUUID()}); } catch { /* Keep the source-worker fallback. */ }
  });
}

function assertBytes(value: Uint8Array, max: number): void {
  if (!(value instanceof Uint8Array) || value.byteLength > max) throw new WhiteboardCollaborationError('VALIDATION_FAILED');
}
/** Each invocation gets a fresh, disposable heap. No document state is retained. */
export class WorkerWhiteboardUpdateValidator implements WhiteboardUpdateValidator {
  constructor(private readonly timeoutMs: number = WHITEBOARD_VALIDATOR_LIMITS.timeoutMs) {}
  async compensate(snapshot:Uint8Array,before:Uint8Array):Promise<ValidatedWhiteboardUpdate>{assertBytes(before,WHITEBOARD_UPDATE_LIMITS.documentBytes);return this.run({mode:'compensate',snapshot,before}) as Promise<ValidatedWhiteboardUpdate>;}
  async restoreDeletion(snapshot:Uint8Array,proof:WhiteboardDeletionProof[],changes?:WhiteboardDeletionChange[],inverseUpdate?:Uint8Array):Promise<ValidatedWhiteboardUpdate>{
    if(Buffer.byteLength(JSON.stringify({proof,changes}))>WHITEBOARD_UPDATE_LIMITS.documentBytes)throw new WhiteboardCollaborationError('VALIDATION_FAILED');
    if(inverseUpdate)assertBytes(inverseUpdate,WHITEBOARD_UPDATE_LIMITS.bytes);
    return this.run({mode:'restore-deletion',snapshot,proof,changes,inverseUpdate}) as Promise<ValidatedWhiteboardUpdate>;
  }
  async objects(snapshot: Uint8Array): Promise<WhiteboardObject[]> {
    return this.run({ mode: 'objects', snapshot }) as Promise<WhiteboardObject[]>;
  }
  async objectIds(snapshot: Uint8Array): Promise<string[]> {
    return this.run({ mode: 'object-ids', snapshot }) as Promise<string[]>;
  }
  async validate(snapshot: Uint8Array, update: Uint8Array): Promise<ValidatedWhiteboardUpdate> {
    assertBytes(update, WHITEBOARD_UPDATE_LIMITS.bytes);
    return this.run({ mode: 'update', snapshot, update }) as Promise<ValidatedWhiteboardUpdate>;
  }
  async commands(snapshot: Uint8Array, commands: WhiteboardCommand[]): Promise<ValidatedWhiteboardUpdate> {
    // Input transport must enforce byte limits before JSON parsing as well.
    if (Buffer.byteLength(JSON.stringify(commands)) > WHITEBOARD_VALIDATOR_LIMITS.commandBytes) throw new WhiteboardCollaborationError('VALIDATION_FAILED');
    const parsed = WhiteboardCommandBatch.safeParse(commands);
    if (!parsed.success) throw new WhiteboardCollaborationError('VALIDATION_FAILED');
    return this.run({ mode: 'commands', snapshot, commands: parsed.data }) as Promise<ValidatedWhiteboardUpdate>;
  }
  async diff(snapshot: Uint8Array, vector?: Uint8Array): Promise<Uint8Array> {
    if (vector) assertBytes(vector, WHITEBOARD_VALIDATOR_LIMITS.vectorBytes);
    return this.run({ mode: 'diff', snapshot, vector }) as Promise<Uint8Array>;
  }
  private async run(payload: WorkerValidationInput): Promise<unknown> {
    assertBytes(payload.snapshot, WHITEBOARD_UPDATE_LIMITS.documentBytes);
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs < 1) throw unavailable(diagnosticContext(payload.snapshot.byteLength, payload.mode), 'invalid_deadline');
    const inputBytes = Object.values(payload).reduce<number>((total, value) => total + (value instanceof Uint8Array ? value.byteLength : typeof value === 'object' && value !== undefined ? Buffer.byteLength(JSON.stringify(value)) : 0), 0);
    const context = diagnosticContext(inputBytes, payload.mode);
    warmWorker();
    const release = await admission.acquire(inputBytes, context);
    const acquiredAt = performance.now();
    let worker: Worker | undefined, exit: Promise<void> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Admission counts all running and terminating validation threads. The
      // optional spare fits in a free slot and is assigned before a cold launch.
      const spare = spareWorker;
      if (spare) {
        worker = spare.worker;
        spare.discard();
        worker.ref();
      } else {
        try { worker = startWorker(workerProgram, payload); }
        catch (error) { throw unavailable(context, 'worker_error', { errorCode: workerErrorCode(error) }); }
      }
      const assignedWorker = worker;
      exit = new Promise(resolve => assignedWorker.once('exit', () => resolve()));
      // Resumed stdio can keep Node alive despite Worker.unref(). Drain only
      // after assignment, never while a trusted, data-free spare is idle.
      assignedWorker.stdout.resume();
      assignedWorker.stderr.resume();
      return await new Promise((resolve, reject) => {
        let settled = false;
        const fail = (reason: UnavailableReason, extra: { errorCode?: string; exitCode?: number } = {}) => {
          if (settled) return; settled = true;
          reject(unavailable(context, reason, { queueElapsedMs: Math.max(0, Math.round(acquiredAt - context.startedAt)), workerElapsedMs: Math.max(0, Math.round(performance.now() - acquiredAt)), ...extra }));
        };
        timer = setTimeout(() => fail('worker_deadline'), Math.min(this.timeoutMs, WHITEBOARD_VALIDATOR_LIMITS.timeoutMs));
        assignedWorker.once('message', message => {
          if (settled) return; settled = true;
          if (message && typeof message === 'object' && 'result' in message) resolve(message.result);
          else reject(new WhiteboardCollaborationError('VALIDATION_FAILED'));
        });
        assignedWorker.once('error', error => fail('worker_error', { errorCode: workerErrorCode(error) }));
        assignedWorker.once('exit', exitCode => fail('worker_exit', { exitCode }));
        if (spare?.failure) fail('worker_error', spare.failure);
        else if (spare) {
          // MessagePort queues this payload while trusted code starts. There is
          // no readiness await or retry that could dispatch a second payload.
          try { assignedWorker.postMessage(payload); }
          catch (error) { fail('worker_error', { errorCode: workerErrorCode(error) }); }
        }
        prepareSpare();
      });
    } finally {
      if (timer) clearTimeout(timer);
      try { await worker?.terminate(); }
      catch { await exit; } // Retain capacity until the thread actually exits.
      release();
    }
  }
}
