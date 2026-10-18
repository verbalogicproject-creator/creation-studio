// The file a song was saved to (FL's model): Save as picks a file through the browser's save dialog, the song remembers
// that file's handle, and Save rewrites it. Handles live in IndexedDB per song id (they survive reloads); the names live
// in a small store so the title bar can show them. A handle needs a user gesture to write again, so the permission
// request runs inside the key press or click.
import { create } from "zustand";

/** The parts of the File System Access API this file uses (Chromium only; typed here because lib.dom does not carry it). */
export interface WritableFile { write(data: Blob): Promise<void>; close(): Promise<void> }
export interface FileHandle {
  readonly name: string;
  createWritable(): Promise<WritableFile>;
  queryPermission(descriptor: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission(descriptor: { mode: "readwrite" }): Promise<PermissionState>;
}
export type SavePicker = (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileHandle>;

/** A filename the OS accepts: no path or reserved characters, no control characters, no leading dots, at most 80 characters. */
export function safeFileName(title: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = title.replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "").replace(/[. ]+$/, "").slice(0, 80).trim();
  return cleaned || "project";
}
export const projectFileName = (title: string, format: "csp" | "cspz" = "cspz") => `${safeFileName(title)}.${format}`;

export interface HandleStore { get(id: string): Promise<FileHandle | undefined>; set(id: string, handle: FileHandle): Promise<void> }

const DB = "creation-studio-files", STORE = "handles";
/** Handles in their own IndexedDB database (the journal's database is versioned separately). */
export function indexedDbHandles(factory: IDBFactory | undefined = globalThis.indexedDB): HandleStore {
  let opening: Promise<IDBDatabase> | undefined;
  const db = () => opening ??= new Promise((resolve, reject) => {
    if (!factory) { reject(new Error("Browser storage is unavailable, so the file cannot be remembered.")); return; }
    const req = factory.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  const run = async <T>(mode: IDBTransactionMode, make: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const tx = (await db()).transaction(STORE, mode);
    const request = make(tx.objectStore(STORE));
    return new Promise<T>((resolve, reject) => { tx.oncomplete = () => resolve(request.result); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
  };
  return {
    get: (id) => run("readonly", (s) => s.get(id) as IDBRequest<FileHandle | undefined>),
    set: async (id, handle) => { await run("readwrite", (s) => s.put(handle, id)); },
  };
}
export const handles: HandleStore = indexedDbHandles();

/** The remembered file names by song id, for the title bar. */
export const useFileNames = create<{ names: Readonly<Record<string, string>>; set(id: string, name: string): void }>((set) => ({
  names: {},
  set: (id, name) => set((s) => ({ names: { ...s.names, [id]: name } })),
}));
export const useFileName = (songId: string | undefined): string | undefined => useFileNames((s) => songId === undefined ? undefined : s.names[songId]);

/** The browser's save dialog, or undefined where there is none (Firefox, Safari, a phone). Call it first inside a click. */
export function savePicker(win: { showSaveFilePicker?: SavePicker } = globalThis as { showSaveFilePicker?: SavePicker }): SavePicker | undefined {
  return win.showSaveFilePicker?.bind(win);
}
export const isCancel = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

export async function remember(id: string, handle: FileHandle, store: HandleStore = handles): Promise<void> {
  await store.set(id, handle);
  useFileNames.getState().set(id, handle.name);
}
/** Load the remembered file's name for a song into the title bar. A missing or unreadable store means no file name. */
export async function recall(id: string, store: HandleStore = handles): Promise<FileHandle | undefined> {
  const handle = await store.get(id);
  if (handle) useFileNames.getState().set(id, handle.name);
  return handle;
}

export async function writeFile(handle: FileHandle, blob: Blob): Promise<void> {
  const out = await handle.createWritable();
  await out.write(blob);
  await out.close();
}
/** Whether the handle may be written: asks the user when it must. Inside a key press or click. */
export async function mayWrite(handle: FileHandle): Promise<boolean> {
  const mode = { mode: "readwrite" } as const;
  if (await handle.queryPermission(mode) === "granted") return true;
  return await handle.requestPermission(mode) === "granted";
}
