/** All same-origin session writers participate; never hold this lock across network work. */
export const SESSION_STORAGE_LOCK = "wsx.session-storage";

export class SessionReplacementSupersededError extends Error {
  constructor() {
    super("session_replacement_superseded");
    this.name = "SessionReplacementSupersededError";
  }
}

export async function withSessionStorageLock<T>(
  operation: () => T,
  requireCrossTabLock = false,
): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return navigator.locks.request(SESSION_STORAGE_LOCK, operation);
  }
  // Explicit password login remains available on older clients, but automatic account
  // replacement must fail closed: a local promise queue cannot synchronize other tabs.
  if (requireCrossTabLock) throw new Error("cross_tab_session_lock_unavailable");
  return operation();
}

/** Serialize organization changes through the server response and local commit. This is
 * separate from the storage lock so a slow request cannot block login or logout. */
export async function withOrganizationSelection<T>(operation: () => Promise<T>): Promise<T> {
  const name = "wsx.organization-selection";
  if (navigator.locks?.request) return navigator.locks.request(name, operation);
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("organization_selection_lock_unavailable"));

  // Older browsers also serialize readwrite transactions across same-origin tabs.
  // No session data is stored. Keep one request outstanding until the operation settles;
  // the browser releases the transaction if its document closes.
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("selection");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction("selection", "readwrite");
      const store = transaction.objectStore("selection");
      let outcome: { value: T } | { error: unknown } | undefined;
      transaction.onabort = () => { db.close(); reject(transaction.error ?? new Error("organization_selection_aborted")); };
      transaction.oncomplete = () => {
        db.close();
        if (outcome && "value" in outcome) resolve(outcome.value);
        else reject(outcome?.error);
      };
      const keepAlive = () => {
        if (!outcome) store.get(0).onsuccess = keepAlive;
      };
      store.get(0).onsuccess = () => {
        void Promise.resolve().then(operation).then(value => { outcome = { value }; }, error => { outcome = { error }; });
        keepAlive();
      };
    };
  });
}
