/**
 * Relocate internal ports when another program is already using them, instead of failing startup
 * (#3872 R23).
 *
 * Observed 2026-09-27: a local Docker container published 55432, leaving the installed app stuck
 * on "port already in use: 55432 PostgreSQL (PGlite)" — a port number the user had never heard of,
 * with quitting as the only option. Yet the four internal ports (PGlite, skill sandbox, ASR,
 * deep-agent) are **only used between our own child processes**: they derive from `c.ports` into
 * child env vars, so moving them is invisible to everyone.
 *
 * Ports we do NOT move: `api` / `web` URLs are baked into the web build (`web-build-env`), so
 * moving them breaks UI connectivity; `ollama` has its own rule for reusing the user's Ollama.
 * Ports explicitly passed via `--ports` are also never moved — that is a human decision, and
 * conflicts should be reported rather than silently changed.
 *
 * ⚠ Fallback range is 20000–31999: macOS ephemeral ports start at 49152 and Linux at 32768; a
 *   port in that range may probe free and be grabbed by an outbound connection a moment later
 *   (this repo hit a "red with zero tests" failure from that). 55432 itself is inside that range.
 */
import { DEFAULT_PORTS, type LocalPorts } from "./config";

export const RELOCATABLE = ["postgres", "sandbox", "asr", "deepAgent"] as const;
type Relocatable = (typeof RELOCATABLE)[number];

export interface PortMove { readonly name: Relocatable; readonly from: number; readonly to: number }

const FALLBACK_LOW = 20_000;
const FALLBACK_HIGH = 31_999;
const TRIES = 60;

/** Deterministic fallback start per default port — easier to read in logs and stable across runs. */
function fallbackStart(port: number): number {
  return FALLBACK_LOW + (port % (FALLBACK_HIGH - FALLBACK_LOW - TRIES));
}

export async function relocateInternalPorts(
  ports: LocalPorts,
  inUse: (port: number) => Promise<boolean>,
): Promise<{ ports: LocalPorts; moved: PortMove[] }> {
  const next: Record<string, number> = { ...ports };
  const moved: PortMove[] = [];
  const taken = new Set(Object.values(ports));
  for (const name of RELOCATABLE) {
    const port = ports[name];
    if (port !== DEFAULT_PORTS[name]) continue;       // Explicitly configured by user; do not override
    if (!(await inUse(port))) continue;
    const start = fallbackStart(port);
    let to: number | null = null;
    for (let p = start; p < start + TRIES; p += 1) {
      if (taken.has(p)) continue;
      if (!(await inUse(p))) { to = p; break; }
    }
    if (to === null) continue;                          // None free; leave as-is so the port check reports it honestly
    taken.add(to);
    next[name] = to;
    moved.push({ name, from: port, to });
  }
  return { ports: next as unknown as LocalPorts, moved };
}
