/** Local composer data and unacknowledged sends may contain Files, so use structured clone. */
export type WorkspaceChatDraft = Record<string, unknown>;

let database: Promise<IDBDatabase> | undefined;

function openDatabase() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('t3x-workspace-chat-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      database = undefined;
      reject(request.error);
    };
  });
  return database;
}

export async function readWorkspaceChatDraft(key: string): Promise<WorkspaceChatDraft | undefined> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const read = db.transaction('drafts').objectStore('drafts').get(key);
    read.onsuccess = () => resolve(read.result);
    read.onerror = () => reject(read.error);
  });
}

export async function writeWorkspaceChatDraft(
  key: string,
  draft: WorkspaceChatDraft,
  previousKey?: string
): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('drafts', 'readwrite');
    const store = tx.objectStore('drafts');
    if (previousKey && previousKey !== key) store.delete(previousKey);
    if (Object.keys(draft).length) store.put(draft, key);
    else store.delete(key);
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
