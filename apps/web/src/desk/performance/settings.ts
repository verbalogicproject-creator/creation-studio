export type RecordSource = "keys" | "voice";
const SOURCE_KEY = "cs-performance-source-v1";
/** A viewer preference, alongside performance settings; never part of song undo. */
export function readRecordSource(storage: Pick<Storage, "getItem">): RecordSource {
  return storage.getItem(SOURCE_KEY) === "voice" ? "voice" : "keys";
}
export function saveRecordSource(storage: Pick<Storage, "setItem">, source: RecordSource): void {
  storage.setItem(SOURCE_KEY, source);
}
