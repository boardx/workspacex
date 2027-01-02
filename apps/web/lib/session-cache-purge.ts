/**
 * PB11（issue #8950，I-PB-1 / I-PB-9）—— 切换账号、切换组织（客户端无整页刷新）与退出登录时的客户端缓存统一清理入口。
 *
 * 清理范围：
 *   1. 各模块注册的内存级会话/线程/隐私/历史快照缓存（`threadListCache`、`historySnapshots`、`unsaved` 草稿、`epochs`）；
 *   2. `sessionStorage` 中的对话草稿（`workbench-draft:`）、运行排队回复（`workbench-queued-replies:`）、
 *      大脑与跨项目备会缓存（`wsx.brain.`、`wsx.personal-brief.`），刻意保留 `wsx.org-switch.landing` 一次性切换提示；
 *   3. `localStorage` 中的大脑与跨项目备会视图缓存（`wsx.brain.`、`wsx.personal-brief.`、`wsx.right-panel-materials:`），
 *      绝不触碰 `wsx.session*` 认证会话键。
 */

type CacheClearer = () => void;

const clearers = new Set<CacheClearer>();

const SESSION_STORAGE_PURGE_PREFIXES = [
  "workbench-draft:",
  "workbench-queued-replies:",
  "wsx.brain.",
  "wsx.personal-brief.",
] as const;

const LOCAL_STORAGE_PURGE_PREFIXES = [
  "wsx.brain.",
  "wsx.personal-brief.",
  "wsx.right-panel-materials:",
] as const;

export function registerSessionCacheClearer(fn: CacheClearer): () => void {
  clearers.add(fn);
  return () => {
    clearers.delete(fn);
  };
}

function purgeStorageByPrefixes(storage: Storage | undefined, prefixes: readonly string[]): void {
  if (!storage) return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && prefixes.some((prefix) => key.startsWith(prefix))) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      storage.removeItem(key);
    }
  } catch {
    // 浏览器禁用存储或隐私模式限额下忽略存储异常，内存缓存仍会被清空。
  }
}

export function purgeSessionScopedClientCaches(): void {
  for (const clear of clearers) {
    try {
      clear();
    } catch {
      // 单个缓存清理异常不阻断其余缓存释放。
    }
  }
  if (typeof window === "undefined") return;
  purgeStorageByPrefixes(window.sessionStorage, SESSION_STORAGE_PURGE_PREFIXES);
  purgeStorageByPrefixes(window.localStorage, LOCAL_STORAGE_PURGE_PREFIXES);
}
