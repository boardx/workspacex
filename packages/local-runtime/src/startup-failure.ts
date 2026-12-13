/**
 * Startup failure is not a dead end — triage it into one-click remedies (#3872 R10).
 *
 * ## Why this layer is necessary
 *
 * Reading the real installed app's `desktop.log` on 2026-09-23 (25,000 lines cumulative) showed
 * **14 startup failures**, none of which a user could resolve from the UI:
 *
 * | Count | Previously shown (raw internal English message)                           | Previous advice               |
 * | ----- | ------------------------------------------------------------------------- | ----------------------------- |
 * | 6     | `PGlite could not open …: it was left inconsistent by a hard kill`        | "Move dir aside to rebuild" → **tells user to lose all their data** |
 * | 5     | `127.0.0.1:55432 (PostgreSQL) is already in use`                          | "`lsof -ti :55432 \| xargs kill`" → **tells end user to run shell commands** |
 * | 3     | `127.0.0.1:3310 (skill-sandbox) is already in use`                        | Same as above                 |
 *
 * Both suggestions make sense for developers, never for a standalone desktop app. Moreover, the
 * first is now **outdated and harmful**: after R1/R5 the app has backup and restore, so rebuilding
 * empty should no longer be the only option.
 *
 * Whatever holds these ports is almost certainly a leftover instance of **our own** previous run
 * (all exclusive 127.0.0.1 ports), so reclaiming them on the user's behalf is safe — same rationale
 * as the alternate Ollama port.
 *
 * ## This layer only triages
 *
 * Rules live here; buttons and dialogs live in the desktop shell. Triage touches neither disk nor
 * processes, so pure unit tests pin it down and any copy regression fails immediately.
 */

/** Action the desktop shell should take when the user clicks a remedy button. */
export type StartupRemedy =
  | { readonly kind: "reclaim-port"; readonly ports: readonly number[]; readonly label: string }
  | { readonly kind: "restore-backup"; readonly label: string }
  | { readonly kind: "move-aside"; readonly label: string };

export interface StartupDiagnosis {
  /** Plain-language title explaining what happened, without internal service names or exit codes. */
  readonly title: string;
  /** Two to three sentences: why it happened, which button to click, and whether data is safe. */
  readonly body: string;
  /** Recommended action first; empty array means unknown error, fall back to raw message. */
  readonly remedies: readonly StartupRemedy[];
  /** Triage did not recognize this error — desktop shell falls back to raw message + logs. */
  readonly unknown: boolean;
}

/** Port numbers mean nothing to users; the component owning them does. */
const PORT_OWNERS: Record<number, string> = {
  55432: "数据库", 3200: "后端", 3100: "界面", 3310: "技能沙箱", 3320: "语音转写", 11435: "本地模型",
};

/**
 * **Structured facts** for port conflicts.
 *
 * ⚠ Reason this class exists: R10 triage originally regex-matched
 *   `127.0.0.1:55432 (PostgreSQL) is already in use` copied from **historical logs**, while
 *   `up.ts` had already switched to a multi-port localized message — so the "reclaim and retry"
 *   button **never appeared** on the real code path. Unit tests stayed green only because their
 *   fixtures used the stale log format.
 *
 *   The lesson is not "fix the regex" — it is **never parse your own error messages**. The
 *   thrower knows which ports conflicted and attaches them structurally; copy can change anytime
 *   while facts do not. Regexes remain only as fallback for legacy logs or external errors.
 */
export class PortsInUseError extends Error {
  readonly ports: readonly { readonly port: number; readonly name: string }[];
  constructor(message: string, ports: readonly { readonly port: number; readonly name: string }[]) {
    super(message);
    this.name = "PortsInUseError";
    this.ports = ports;
  }
}

/** Extract occupied ports from an error: structured facts first, then two known message shapes. */
export function takenPortsOf(e: unknown): number[] {
  if (e instanceof PortsInUseError) return e.ports.map((p) => p.port);
  const msg = e instanceof Error ? e.message : String(e);
  const one = /127\.0\.0\.1:(\d+)\D+is already in use/.exec(msg);
  if (one !== null) return [Number(one[1])];
  if (/端口已被占用/.test(msg)) {
    return [...msg.matchAll(/^\s{2}(\d{2,5})\s/gm)].map((m) => Number(m[1]));
  }
  return [];
}

export function diagnoseStartupFailure(
  e: unknown,
  ctx: { readonly hasBackup: boolean },
): StartupDiagnosis {
  const message = e instanceof Error ? e.message : String(e);
  const taken = takenPortsOf(e);
  if (taken.length > 0) {
    const p = taken[0]!;
    const who = taken.length > 1
      ? `${taken.length} 个组件`
      : (PORT_OWNERS[p] ?? "其中一个组件");
    return {
      title: "上一次没有完全退出",
      body:
        `${who}用的端口（${taken.join("、")}）还被上一次运行的 WorkspaceX 占着，所以这一次起不来。\n`
        + "这不影响你的数据。点「收回并重试」，应用会让那个残留的进程退出，然后重新启动。",
      remedies: [{ kind: "reclaim-port", ports: taken, label: "收回并重试" }],
      unknown: false,
    };
  }

  if (/could not open/.test(message) && /hard kill|inconsistent/.test(message)) {
    // ⚠ Never offer "rebuild from migrations and seeds" as the sole option here — that treats user
    //   data as disposable test data. Recommend backup restore when available, and always clarify
    //   that the moved-aside data is preserved, not deleted.
    const remedies: StartupRemedy[] = [];
    if (ctx.hasBackup) remedies.push({ kind: "restore-backup", label: "从最近一次备份恢复" });
    remedies.push({ kind: "move-aside", label: "先空着启动（旧数据留着）" });
    return {
      title: "上一次是被强制结束的，数据库没能收尾",
      body:
        "数据库上次没有正常关闭，现在打不开。\n"
        + (ctx.hasBackup
          ? "你有备份：点「从最近一次备份恢复」，恢复完会核对行数再告诉你。"
          : "没有找到备份。可以先空着启动把应用用起来。")
        + "\n无论选哪个，现在这份数据都只是被挪到同目录下带时间戳的文件夹里，不会被删除。",
      remedies,
      unknown: false,
    };
  }

  return {
    title: "启动失败",
    body: "应用没能起来。下面是原始信息，日志里有完整过程。",
    remedies: [],
    unknown: true,
  };
}
