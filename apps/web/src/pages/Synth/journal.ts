import { JournalEntry, SONG_SCHEMA_VERSION } from "@creation-studio/synth";
import type { PendingEnvelope } from "./store.ts";

export interface Journal {
  put(entry: JournalEntry): Promise<void>;
  remove(songId: string, key: string): Promise<void>;
  list(songId?: string): Promise<JournalEntry[]>;
  move(entries: JournalEntry[], songId: string, baseRevision: number): Promise<void>;
}
const keyOf = (songId: string, key: string) => `${songId}:${key}`;
const movedEntry = (entry: JournalEntry, songId: string, baseRevision: number): JournalEntry => ({ ...entry, songId, baseRevision, envelope: { ...entry.envelope, baseRevision, recoveredFrom: entry.songId } });
const ordered = (rows: JournalEntry[]) => rows.sort((a, b) => a.baseRevision - b.baseRevision || a.at.localeCompare(b.at));

export function memoryJournal(): Journal {
  const rows = new Map<string, JournalEntry>();
  return {
    async put(entry) { rows.set(keyOf(entry.songId, entry.idempotencyKey), structuredClone(JournalEntry.parse(entry))); },
    async remove(songId, key) { rows.delete(keyOf(songId, key)); },
    async list(songId) { return ordered([...rows.values()].filter((e) => songId === undefined || e.songId === songId).map((e) => structuredClone(e))); },
    async move(entries, songId, baseRevision) {
      const moved = entries.map((entry, i) => JournalEntry.parse(movedEntry(entry, songId, baseRevision + i)));
      entries.forEach((entry) => rows.delete(keyOf(entry.songId, entry.idempotencyKey)));
      moved.forEach((entry) => rows.set(keyOf(entry.songId, entry.idempotencyKey), entry));
    },
  };
}

/** Resolve only on transaction commit, so a send never outruns durable storage. */
export function indexedDbJournal(factory: IDBFactory = globalThis.indexedDB): Journal {
  let opening: Promise<IDBDatabase> | undefined;
  const db = () => opening ??= new Promise((resolve, reject) => {
    if (!factory) { reject(new Error("Browser storage is unavailable. Enable site storage to save edits safely.")); return; }
    const req = factory.open("creation-studio");
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains("journal")) req.result.createObjectStore("journal"); };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("Browser storage is blocked by another tab. Close that tab and reload."));
    req.onsuccess = () => {
      const result = req.result;
      if (result.objectStoreNames.contains("journal")) { resolve(result); return; }
      const version = result.version + 1;
      result.close();
      const upgrade = factory.open("creation-studio", version);
      upgrade.onupgradeneeded = () => upgrade.result.createObjectStore("journal");
      upgrade.onsuccess = () => resolve(upgrade.result);
      upgrade.onerror = () => reject(upgrade.error);
      upgrade.onblocked = req.onblocked;
    };
  });
  async function transact<T>(mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const database = await db();
    return new Promise((resolve, reject) => {
      const tx = database.transaction("journal", mode), request = action(tx.objectStore("journal"));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error ?? request.error ?? new Error("Browser storage could not save this edit."));
      tx.onerror = () => reject(tx.error);
    });
  }
  return {
    async put(entry) { await transact("readwrite", (s) => s.put(JournalEntry.parse(entry), keyOf(entry.songId, entry.idempotencyKey))); },
    async remove(songId, key) { await transact("readwrite", (s) => s.delete(keyOf(songId, key))); },
    async move(entries, songId, baseRevision) {
      await transact("readwrite", (s) => {
        entries.forEach((entry, i) => { s.delete(keyOf(entry.songId, entry.idempotencyKey)); const moved = movedEntry(entry, songId, baseRevision + i); s.put(JournalEntry.parse(moved), keyOf(songId, moved.idempotencyKey)); });
        return s.count();
      });
    },
    async list(songId) { const rows = await transact<JournalEntry[]>("readonly", (s) => s.getAll()); return ordered(rows.filter((e) => songId === undefined || e.songId === songId)); },
  };
}
export const browserJournal = indexedDbJournal();
export const journalEntry = (songId: string, envelope: PendingEnvelope): JournalEntry => ({
  songId, songFormat: SONG_SCHEMA_VERSION, baseRevision: envelope.baseRevision, idempotencyKey: envelope.idempotencyKey,
  envelope: { ...envelope }, label: envelope.label, at: new Date().toISOString(),
});
