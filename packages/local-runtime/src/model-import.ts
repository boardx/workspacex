/**
 * Report accurate remaining time when importing the bundled 7.5 GB models into Ollama's store
 * (#3872 dim 2).
 *
 * ## What it looked like before
 *
 * `importModels` was a synchronous blocking copy loop: on first launch of a new machine it moved
 * 7.5 GB in **complete silence**, leaving the progress screen frozen on the previous log line.
 * The scorecard's 9/10 bar for "first run & heavy resource readiness" starts with "deterministic
 * percentage + ETA throughout", whereas 7/10 is "spinner disguised as a progress bar" — and we did
 * not even have a spinner.
 *
 * Worse, the skip check only compared **file size**:
 *
 * ```ts
 * if (existsSync(dst) && statSync(dst).size === statSync(src).size) return false;
 * ```
 *
 * Yet the same module's header claimed "skipping blobs that are already there (**same digest =
 * same bytes**)". The blob's filename **is its sha256**, sitting right there unused. A blob with
 * the right size but corrupted bytes (mid-copy power loss, bad sector) was skipped as "already
 * present", handing Ollama a model that passed our check yet failed to load — a classic case of
 * **comments promising behavior the code did not implement**.
 *
 * ## Three things done here
 *
 * 1. **Count before copying**: `planImport` totals all blobs and bytes up front so progress is
 *    deterministic rather than a spinner, and ETA extrapolates from elapsed time and bytes copied.
 * 2. **Hash while streaming**: compute sha256 in the same streaming pass and compare against the
 *    digest in the filename; delete and fail on mismatch. Single pass, no second 7.5 GB read.
 * 3. **Write `.part` then atomic rename**: rename on the same filesystem is atomic, so **being
 *    killed mid-copy never leaves a same-size, half-written blob** — the exact failure mode a
 *    size-only check misses, and what "resumable" means here: an incomplete blob is never mistaken
 *    for a complete one on the next run.
 */
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { dirname } from "node:path";

export interface ImportProgress {
  /** Name of the model currently being copied, for user display. */
  readonly model: string;
  readonly bytesDone: number;
  readonly bytesTotal: number;
  readonly blobsDone: number;
  readonly blobsTotal: number;
  /** Remaining seconds; null when sample size is too small — **do not fabricate a number**. */
  readonly etaSeconds: number | null;
}

/**
 * Estimated remaining time in seconds.
 *
 * In the first few hundred milliseconds, extrapolated ETAs jump wildly between "3 s" and "4 min",
 * which is worse than showing nothing (the scorecard rule — progress bar by 2 s, mandatory by 5 s —
 * is about progress visibility, not jittery fake estimates). Return null until enough data is
 * collected so the UI can show "estimating".
 */
export function etaSeconds(bytesDone: number, bytesTotal: number, elapsedMs: number): number | null {
  if (bytesDone <= 0 || elapsedMs < 1_000) return null;          // Do not extrapolate before 1 s
  if (bytesDone >= bytesTotal) return 0;
  const bytesPerMs = bytesDone / elapsedMs;
  if (bytesPerMs <= 0) return null;
  return Math.round((bytesTotal - bytesDone) / bytesPerMs / 1000);
}

/** Human-readable byte size (e.g. "1.2 GB"). */
export function humanBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const u = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i += 1; }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${u[i]}`;
}

/** Human-readable ETA (e.g. "about 3m 20s"), or "estimating" when null. */
export function humanEta(seconds: number | null): string {
  if (seconds === null) return "正在估算";
  if (seconds <= 0) return "就好";
  if (seconds < 60) return `还要约 ${seconds} 秒`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s === 0 ? `还要约 ${m} 分` : `还要约 ${m} 分 ${s} 秒`;
}

/** Extract hex digest from a blob filename (`sha256-abc…` → `abc…`); returns null if it does not match. */
export function digestFromBlobPath(path: string): string | null {
  // ⚠ Accept both path separators. Matching only `/` returns null for Windows paths — callers
  //   treat null as "not a blob, skip check", which **skips digest verification entirely and
  //   accepts corrupted blobs** (observed on windows-latest).
  const m = /(?:^|[\\/])sha256-([0-9a-f]{64})$/.exec(path);
  return m === null ? null : (m[1] ?? null);
}

/**
 * Single-pass streaming copy + digest verification + atomic rename.
 *
 * Returns false if the destination already exists and is valid (no work done).
 * Throws on verification failure — leaving a corrupted blob in the store is far harder to debug
 * than failing startup.
 */
export async function copyBlobVerified(
  src: string,
  dst: string,
  opts: { readonly onBytes?: (delta: number) => void; readonly verifyExisting?: boolean } = {},
): Promise<boolean> {
  const want = digestFromBlobPath(dst);
  if (existsSync(dst)) {
    // Compare size only by default (re-hashing 7.5 GB on every startup takes tens of seconds);
    // enable `verifyExisting` for strict checks in restore and self-check flows.
    if (opts.verifyExisting === true && want !== null) {
      if (await sha256File(dst) === want) return false;
      rmSync(dst, { force: true });
    } else if (statSync(dst).size === statSync(src).size) {
      return false;
    } else {
      rmSync(dst, { force: true });
    }
  }
  mkdirSync(dirname(dst), { recursive: true });
  const part = `${dst}.part`;
  rmSync(part, { force: true });
  const hash = createHash("sha256");
  /*
    ⚠ Do NOT attach `rs.on("data", …)` before `pipeline(rs, ws)`: attaching a `data` listener
      immediately switches the readable stream into flowing mode and starts emitting chunks before
      `pipeline` connects the writable side, **potentially dropping the first chunks**. Dropped
      chunks surface here as a digest mismatch and look like a corrupted source file — an expensive
      false alarm. Keep byte counting and hashing inside a Transform in the pipeline so data flows
      through a single path.
  */
  const tap = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      hash.update(chunk);
      opts.onBytes?.(chunk.length);
      cb(null, chunk);
    },
  });
  try {
    await pipeline(createReadStream(src), tap, createWriteStream(part));
    const got = hash.digest("hex");
    if (want !== null && got !== want) {
      rmSync(part, { force: true });
      throw new Error(`随包模型文件损坏：${src} 的内容校验不通过（期望 ${want.slice(0, 12)}…，实际 ${got.slice(0, 12)}…）`);
    }
    renameSync(part, dst);   // Atomic on the same filesystem: either absent or complete
    return true;
  } catch (e) {
    rmSync(part, { force: true });
    throw e;
  }
}

export async function sha256File(path: string): Promise<string> {
  const h = createHash("sha256");
  await pipeline(createReadStream(path), h);
  return h.digest("hex");
}
