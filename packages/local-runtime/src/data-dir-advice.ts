/**
 * The message shown right before "Open Data Folder".
 *
 * ## Why this is needed (verified 2026-09-23)
 * Having "Open Data Folder" in the menu invites users to "copy this folder as a backup".
 * Empirical testing proves **a copy made that way cannot be opened**:
 *
 * - Restarting after `kill -9` → **recoverable**, every committed row intact (reproduced 3 times,
 *   locked in as a regression gate in `test/crash-recovery.test.ts`).
 * - Running `cp -R pgdata` while the app is running, then reopening → **PGlite aborts immediately**
 *   with "it is either open in another process or was left inconsistent by a hard kill".
 *
 * The difference: a hard kill leaves a disk state that **actually existed at one instant**, which
 * Postgres crash recovery understands; a live copy stitches together files from different instants,
 * producing a state that **never existed at any point in time**. The former is recoverable, the
 * latter is not — and users only discover that when they actually need the backup.
 *
 * ## Why show it here instead of in docs
 * Warnings in documentation are only read by people already worried. This message must appear
 * **at the moment the user is about to do it**.
 */

export interface DataDirAdvice {
  readonly title: string;
  /**
   * **Why** copying directly is unsafe. Split into its own field rather than merged into one body
   * string, because disjunctive assertions like `/A|B/` fail to pin down either clause — verified:
   * deleting A still kept tests green. One field per paragraph means changing any part breaks its test.
   */
  readonly why: string;
  /** The safe alternative **and why it is safe**. Saying "use that instead" without explaining why gives users no reason to trust it. */
  readonly saferPath: string;
  /** Two choices; the first is the safe one. */
  readonly actions: readonly [safe: string, proceed: string];
}

export function dataDirAdvice(): DataDirAdvice {
  return {
    title: "要备份的话，别直接拷这个文件夹",
    why:
      "应用正在运行时把数据目录整个拷走，拷到的是不同时刻的文件拼在一起的状态——"
      + "那个状态从来没有真实存在过，之后打不开。实测过：这样拷出来的副本无法恢复。",
    saferPath:
      "「备份我的数据…」走的是数据库自己的一致快照，并且写完会逐个文件核对摘要，核不上就判失败。",
    actions: ["改去做备份", "我知道，仍然打开目录"],
  };
}

/** Combine into dialog body text. **Single** formatting point; shells must not re-assemble it. */
export function dataDirAdviceBody(a: DataDirAdvice): string {
  return `${a.why}\n\n${a.saferPath}`;
}
