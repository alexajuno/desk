type Kind = "chats" | "pages" | "rows" | "drafts";

export interface Kept { key: string; at: number }

const MOST: Record<Kind, number> = { chats: 60, pages: 60, rows: 20, drafts: 50 };

const SHAPE = 6;

const opened = new Promise<IDBDatabase | null>((done) => {
  try {
    indexedDB.deleteDatabase("desk");
    const ask = indexedDB.open("rein", SHAPE);
    ask.onupgradeneeded = () => {
      const had = [...ask.result.objectStoreNames];
      for (const old of had) if (old !== "drafts") ask.result.deleteObjectStore(old);
      for (const kind of Object.keys(MOST)) if (kind !== "drafts" || !had.includes(kind)) ask.result.createObjectStore(kind, { keyPath: "key" }).createIndex("at", "at");
    };
    ask.onsuccess = () => {
      ask.result.onversionchange = () => ask.result.close();
      done(ask.result);
    };
    ask.onerror = ask.onblocked = () => done(null);
  } catch {
    done(null);
  }
});

async function ask<T>(kind: Kind, mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const db = await opened;
  if (!db) return;
  return new Promise((done) => {
    try {
      const asked = act(db.transaction(kind, mode).objectStore(kind));
      asked.onsuccess = () => done(asked.result);
      asked.onerror = () => done(undefined);
    } catch {
      done(undefined);
    }
  });
}

export const kept = <T extends Kept>(kind: Kind, key: string) => ask<T>(kind, "readonly", (store) => store.get(key));

export const forget = (kind: Kind, key: string) => ask(kind, "readwrite", (store) => store.delete(key));

export async function keep<T extends Kept>(kind: Kind, value: T) {
  await ask(kind, "readwrite", (store) => store.put(value));
  let over = ((await ask(kind, "readonly", (store) => store.count())) ?? 0) - MOST[kind];
  if (over > 0) void ask(kind, "readwrite", (store) => {
    const oldest = store.index("at").openCursor();
    oldest.addEventListener("success", () => {
      if (!oldest.result || over-- <= 0) return;
      oldest.result.delete();
      oldest.result.continue();
    });
    return oldest;
  });
}
