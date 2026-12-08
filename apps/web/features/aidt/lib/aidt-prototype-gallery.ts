// Local SD images stay on the machine that generated them until a version is published.
export type LocalSketch = { id: string; blob: Blob; note: string };
async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("aidt-local-sketches", 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("versions", {keyPath: ["scope", "id"]});
      store.createIndex("scope", "scope");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function sketchesFor(scope: string): Promise<LocalSketch[]> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction("versions").objectStore("versions").index("scope").getAll(scope);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function saveSketch(scope: string, sketch: LocalSketch) {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("versions", "readwrite");
      transaction.objectStore("versions").add({scope, ...sketch});
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}
