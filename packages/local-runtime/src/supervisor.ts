/**
 * Supervised child process — restarted according to policy on crash, and **surfaces failures**
 * when it cannot recover.
 *
 * Previously, every local service spawned by `startManaged` neither restarted nor notified anyone
 * on crash, leaving only a log line while the UI hung on "Thinking...". The policy itself lives in
 * `supervisor-policy.ts` (pure, unit-tested); this module wires it to real processes.
 */

import { decideRestart, describeServiceFailure, DEFAULT_RESTART_WINDOW, SERVICE_IMPACT,
  type ExitRecord, type RestartWindow } from "./supervisor-policy";
import { startManaged, type Managed, type SpawnSpec } from "./processes";

export interface ServiceHealth {
  readonly name: string;
  /** `running` = alive; `restarting` = crashed and restarting; `failed` = gave up. */
  readonly state: "running" | "restarting" | "failed";
  /** User-facing title/body; non-null when `failed` or `restarting`. */
  readonly message: { readonly title: string; readonly body: string } | null;
  readonly exits: number;
}

export interface SupervisedOptions {
  readonly spec: SpawnSpec;
  readonly log: (line: string) => void;
  /** Invoked on health state transitions — shells use this to update status bars or show alerts. */
  readonly onHealth?: (h: ServiceHealth) => void;
  readonly window?: RestartWindow;
  /** Test-only injection; defaults to `setTimeout`. */
  readonly schedule?: (fn: () => void, ms: number) => void;
  readonly now?: () => number;
  /**
   * Already-started child process. Startup readiness still uses `startManaged` directly, and
   * supervision attaches once everything is ready — keeping startup diagnostics untouched.
   */
  readonly initial?: Managed;
  /** Spawner used on restart; defaults to `startManaged`. `up` passes one that also records to `child-ledger.ts`. */
  readonly start?: (spec: SpawnSpec) => Managed;
}

export interface Supervised {
  readonly name: string;
  health(): ServiceHealth;
  /** Current child process handle (replaced on restart). */
  current(): Managed;
  stop(): Promise<void>;
}

export function superviseManaged(o: SupervisedOptions): Supervised {
  const now = o.now ?? (() => Date.now());
  const schedule = o.schedule ?? ((fn, ms) => { setTimeout(fn, ms).unref?.(); });
  const win = o.window ?? DEFAULT_RESTART_WINDOW;
  const impact = SERVICE_IMPACT[o.spec.name] ?? "";
  const exits: ExitRecord[] = [];
  let stopping = false;
  let health: ServiceHealth = { name: o.spec.name, state: "running", message: null, exits: 0 };
  const setHealth = (h: ServiceHealth): void => { health = h; o.onHealth?.(h); };

  const start = o.start ?? ((spec: SpawnSpec) => startManaged(spec, o.log));
  let managed = o.initial ?? start(o.spec);
  const watch = (m: Managed): void => {
    void m.exited.then((code) => {
      if (stopping) return;
      exits.push({ at: now(), code });
      const d = decideRestart(exits, now(), win);
      const msg = describeServiceFailure(o.spec.name, d, impact);
      // Crash context: bare "exit 1" is not actionable, so log the trailing output alongside it.
      o.log(`[${o.spec.name}] 意外退出（code=${code ?? "signal"}）。最后输出：\n${m.recentOutput()}`);
      if (d.action === "give-up") {
        setHealth({ name: o.spec.name, state: "failed", message: { title: msg.title, body: msg.body }, exits: exits.length });
        return;
      }
      setHealth({ name: o.spec.name, state: "restarting", message: { title: msg.title, body: msg.body }, exits: exits.length });
      schedule(() => {
        if (stopping) return;
        managed = start(o.spec);
        setHealth({ name: o.spec.name, state: "running", message: null, exits: exits.length });
        watch(managed);
      }, d.delayMs);
    });
  };
  watch(managed);

  return {
    name: o.spec.name,
    health: () => health,
    current: () => managed,
    async stop() {
      stopping = true;
      await managed.stop();
    },
  };
}
