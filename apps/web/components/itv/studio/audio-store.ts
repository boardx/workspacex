// Keep recording bytes off the server. Separate accounts, interviews,
// participants and recording IDs even when a code such as P01 is reused.
const database = "workspacex-interview-audio";
const store = "recordings";

async function transact<T>(
  mode: IDBTransactionMode,
  run: (bucket: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const request = run(transaction.objectStore(store));
      // A successful put alone does not guarantee a committed transaction.
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function saveAudio(
  scopeKey: string,
  interviewId: string,
  personId: number,
  recordingId: string,
  blob: Blob,
) {
  await transact("readwrite", (bucket) => bucket.put(blob, [scopeKey, interviewId, personId, recordingId]));
}

export async function readAudio(
  scopeKey: string,
  interviewId: string,
  personId: number,
  recordingId: string,
): Promise<Blob | null> {
  const value: unknown = await transact("readonly", (bucket) =>
    bucket.get([scopeKey, interviewId, personId, recordingId]),
  );
  return value instanceof Blob ? value : null;
}

export async function deleteStudyAudio(scopeKey: string, interviewId: string) {
  if (typeof indexedDB === "undefined") return;
  // Array keys sort after numeric keys, so only this study's participants match.
  const range = IDBKeyRange.bound([scopeKey, interviewId], [scopeKey, interviewId, []]);
  await transact("readwrite", (bucket) => bucket.delete(range));
}
