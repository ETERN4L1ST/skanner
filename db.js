// Lokal lagring på telefonen (IndexedDB). Ingenting sendes ut av enheten.
let dbp = null;
function open() {
  return dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('lommeskanner', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
}
async function tx(mode, fn) {
  const d = await open();
  return new Promise((res, rej) => {
    const t = d.transaction('docs', mode), req = fn(t.objectStore('docs'));
    t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
}
export const allDocs = () => tx('readonly', s => s.getAll());
export const putDoc = doc => tx('readwrite', s => s.put(doc));
export const delDoc = id => tx('readwrite', s => s.delete(id));
