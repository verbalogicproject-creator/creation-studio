// Reading a desk drag at a drop target (DK3 step 0): every target (mixer slot, rack row, playlist, Routing view) uses this,
// so a payload is parsed and checked in one place. Writing one is `writeDrag` in Browser.tsx.
import { DRAG_MIME, type DragPayload } from "./registry.ts";

type DataTransferLike = { types: readonly string[]; getData(type: string): string };

const KINDS: readonly DragPayload["kind"][] = ["module", "sound", "preset", "sample", "pattern", "node", "song", "pack-file"];

/** True while a desk payload is over the target (dragover can't read the data, only its type). */
export const isDeskDrag = (dt: DataTransferLike | null): boolean => dt !== null && dt.types.includes(DRAG_MIME);

/** The payload of a drop, or undefined when it is not ours, or not one of `accept` (when given). */
export function readDrag<K extends DragPayload["kind"]>(dt: DataTransferLike | null, accept?: readonly K[]): Extract<DragPayload, { kind: K }> | undefined {
  if (!isDeskDrag(dt)) return undefined;
  let value: unknown;
  try { value = JSON.parse(dt!.getData(DRAG_MIME)); } catch { return undefined; }
  if (typeof value !== "object" || value === null) return undefined;
  const kind = (value as { kind?: unknown }).kind;
  if (typeof kind !== "string" || !KINDS.includes(kind as DragPayload["kind"])) return undefined;
  if (accept && !accept.includes(kind as K)) return undefined;
  return value as Extract<DragPayload, { kind: K }>;
}

/** A browser effect module. Instrument-window chains deliberately reject every other desk drag. */
export function readEffectDrag(dt: DataTransferLike | null): Extract<DragPayload, { kind: "module" }> | undefined {
  const payload = readDrag(dt, ["module"]);
  return payload?.category === "effect" ? payload : undefined;
}
