// Never store Markdown, session identifiers, or Blob URLs. Only signed-in
// workspace pages have a scope. A public share never opens this database.
export type CachedDiagram = { svg: string; type: string; width: number; height: number };
export type DiagramCache = {
  scope(element: object): string | undefined;
  read(key: string): Promise<CachedDiagram | undefined>;
  write(key: string, drawing: CachedDiagram): Promise<void>;
};

const DATABASE = "kh-diagrams";
const STORE = "drawings";
const LIMIT = 24;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
// Bump the format when changing renderer settings, validation or palette.
const FORMAT = "mermaid-12.2.0:strict-svg:v2";
let signedOut = false;

async function digest(key: string) {
  const bytes = new TextEncoder().encode(FORMAT + key);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

// Cache failures (including blocked opens, quota and private browsing) must
// not stall the serialized rendering queue. Close after each transaction.
function access(key: string, drawing?: CachedDiagram): Promise<CachedDiagram | undefined> {
  return new Promise(resolve => {
    let finished = false;
    const timer = setTimeout(done, 400);
    function done(value?: CachedDiagram) {
      finished = true;
      clearTimeout(timer);
      resolve(value);
    }
    try {
      const open = indexedDB.open(DATABASE, 1);
      open.onupgradeneeded = () => {
        const store = open.result.createObjectStore(STORE);
        store.createIndex("used", "used");
      };
      open.onerror = open.onblocked = () => done();
      open.onsuccess = () => {
        const db = open.result;
        try {
          if (finished || signedOut) return done();
          const tx = db.transaction(STORE, "readwrite");
          const store = tx.objectStore(STORE);
          const used = Date.now();
          let hit: CachedDiagram | undefined;
          tx.onabort = () => done();
          tx.oncomplete = () => done(hit);
          if (drawing) {
            store.put({ drawing, used }, key);
            const scan = store.index("used").openKeyCursor(null, "prev");
            let count = 0;
            scan.onsuccess = () => {
              const cursor = scan.result;
              if (!cursor) return;
              if (++count > LIMIT || Number(cursor.key) < used - MAX_AGE) store.delete(cursor.primaryKey);
              cursor.continue();
            };
          } else {
            const get = store.get(key);
            get.onsuccess = () => {
              const entry = get.result;
              if (!entry) return;
              if (!(entry.used >= used - MAX_AGE)) { store.delete(key); return; }
              hit = entry.drawing;
              store.put({ drawing: hit, used }, key);
            };
          }
        } catch { done(); }
        finally { db.close(); }
      };
    } catch { done(); }
  });
}

export const diagramCache: DiagramCache = {
  scope(element) {
    return element instanceof Element ? element.closest<HTMLElement>("main#kh-workspace-main")?.dataset.diagramScope : undefined;
  },
  async read(key) {
    try { return signedOut ? undefined : await access(await digest(key)); }
    catch { return undefined; }
  },
  async write(key, drawing) {
    try { if (!signedOut) await access(await digest(key), drawing); }
    catch { /* Best effort on browsers without secure storage. */ }
  },
};

export function clearDiagramCache() {
  signedOut = true;
  try { indexedDB.deleteDatabase(DATABASE); } catch { /* Sign-out remains available. */ }
}
