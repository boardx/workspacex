/**
 * Child-process ledger: reaps leftovers on the next launch if the previous run died without
 * cleaning up (#3872 R21).
 *
 * Observed 2026-09-27: sending SIGTERM to the main app process (logout/reboot/`kill`) orphaned
 * api / web / deep-agent / ollama (ppid 1) while they kept holding ports 3100/3200/2024. The next
 * launch immediately hit "port in use" — and the process holding 3100 was the **old** UI, so an
 * offline update looked broken with 404 probes even though it had been applied.
 *
 * Signal handlers in the main process (desktop) only cover SIGTERM; they cannot catch SIGKILL,
 * crashes, or power loss. So we persist a ledger on disk: record every child when spawned, clear
 * it on clean shutdown; on the next startup read the ledger and only kill processes that are still
 * alive **with the exact same start timestamp** — PIDs get recycled by the OS, so killing by PID
 * alone risks hitting an unrelated process.
 *
 * ⚠ Identify processes by start timestamp, not command line: Next.js rewrites its process title to
 *   `next-server (v14…)`, so command-line matching missed the exact process holding port 3100.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface LedgerEntry {
  readonly name: string;
  readonly pid: number;
  /** Start timestamp from `ps -o lstart=`; checked before reaping to ensure the PID was not recycled. */
  readonly started: string;
}

export interface ReapDeps {
  /** Start timestamp for this PID (`ps -o lstart=`); returns null if the process is gone. */
  startedOf(pid: number): string | null;
  /** Signal the entire process group (children are spawned detached, so pgid = pid). */
  signalGroup(pid: number, signal: NodeJS.Signals): void;
  sleep(ms: number): Promise<void>;
}

export function readLedger(file: string): LedgerEntry[] {
  if (!existsSync(file)) return [];
  try {
    const v: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!Array.isArray(v)) return [];
    return v.filter((e): e is LedgerEntry =>
      typeof e === "object" && e !== null &&
      typeof (e as LedgerEntry).name === "string" &&
      Number.isInteger((e as LedgerEntry).pid) && (e as LedgerEntry).pid > 1 &&
      typeof (e as LedgerEntry).started === "string" && (e as LedgerEntry).started !== "");
  } catch { return []; }   // A partially written/corrupted ledger must not block startup
}

export function recordChild(file: string, entry: LedgerEntry): void {
  const next = [...readLedger(file).filter((e) => e.pid !== entry.pid), entry];
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(next, null, 2));
}

export function clearLedger(file: string): void {
  rmSync(file, { force: true });
}

/**
 * Reap any previous-run child processes still alive in the ledger. Returns the names reaped.
 * PIDs whose start timestamp no longer matches are left untouched (recycled) and dropped.
 */
export async function reapLedger(file: string, deps: ReapDeps = realDeps, graceMs = 8_000): Promise<string[]> {
  const alive = readLedger(file).filter((e) => {
    const started = deps.startedOf(e.pid);
    return started !== null && started === e.started;
  });
  for (const e of alive) deps.signalGroup(e.pid, "SIGTERM");
  const deadline = Date.now() + graceMs;
  let left = alive;
  while (left.length > 0 && Date.now() < deadline) {
    await deps.sleep(200);
    left = left.filter((e) => deps.startedOf(e.pid) === e.started);
  }
  for (const e of left) deps.signalGroup(e.pid, "SIGKILL");
  clearLedger(file);
  return alive.map((e) => e.name);
}

/** Process start timestamp; returns null if gone (or non-POSIX without `ps`). */
export function startedAt(pid: number): string | null {
  try {
    const out = execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return out === "" ? null : out;
  } catch { return null; }
}

const realDeps: ReapDeps = {
  startedOf: startedAt,
  signalGroup(pid, signal) {
    try { process.kill(-pid, signal); return; } catch { /* process group already gone */ }
    try { process.kill(pid, signal); return; } catch { /* process already gone */ }
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};
