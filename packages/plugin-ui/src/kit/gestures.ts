// The gestures of the kit as plain controllers over a ParamBridge (plugin-spec §4): a drag is begin, set while moving,
// commit on release (one undo step); Escape or a drag that never moved cancels (none); a reset and a wheel or arrow step
// are one step each. React components wire pointer events to these; the tests drive them without a DOM.
import type { Gesture, ParamBridge } from "../bridge.ts";
import { clamp, fromNorm, isStepped, snap, toNorm, type Range } from "./values.ts";

/** Pixels of drag for the whole travel, and how much slower Shift is. */
export const DRAG_PX = 200;
export const FINE = 0.1;
/** One wheel or arrow step as a share of the travel; Shift divides it by ten. */
export const NORM_STEP = 0.01;

export type Drag = {
  /** Move by a pointer delta in pixels (up is positive). Opens nothing until the first real move. */
  move(deltaUp: number, fine?: boolean): void;
  /** Release. Commits one step when the value moved, otherwise cancels. Resolves whether a step was made. */
  end(): Promise<boolean>;
  /** Escape: the parameter returns to its base. */
  cancel(): void;
  readonly open: boolean;
};

export function startDrag(bridge: ParamBridge, param: string, r: Range): Drag {
  const v0 = bridge.get(param);
  // A playing automation cable yields as soon as the finger lands. Begin at its
  // audible value so the first drag movement does not jump back to the saved base.
  let norm = toNorm(r, v0.gesture ?? (v0.automation?.playing ? v0.applied : undefined) ?? v0.base);
  let gesture: Gesture | undefined = v0.automation?.playing ? bridge.begin([param]) : undefined;
  let moved = false;
  let open = true;
  return {
    get open() { return open; },
    move(deltaUp, fine) {
      if (!open || deltaUp === 0) return;
      norm = clamp(norm + (deltaUp / DRAG_PX) * (fine ? FINE : 1), 0, 1);
      gesture ??= bridge.begin([param]);
      moved = true;
      gesture.set(param, fromNorm(r, norm));
    },
    async end() {
      if (!open) return false;
      open = false;
      if (!gesture || !moved) { gesture?.cancel(); return false; }
      return (await gesture.commit()) === true;
    },
    cancel() {
      if (!open) return;
      open = false;
      gesture?.cancel();
    },
  };
}

/** A double-click: back to the default, one step. Nothing happens when it is already there. */
export async function resetParam(bridge: ParamBridge, param: string): Promise<boolean> {
  const p = bridge.spec.params.find((x) => x.name === param);
  if (!p || bridge.get(param).base === p.default) return false;
  return (await bridge.set(param, p.default)) === true;
}

/** The value one step away: a stepped parameter moves by its step, a continuous one by a share of the travel. */
export function stepValue(r: Range, current: number, dir: 1 | -1, fine = false): number {
  if (isStepped(r)) return snap(r, current + dir * r.step!);
  const next = fromNorm({ ...r, step: undefined }, toNorm(r, current) + dir * NORM_STEP * (fine ? FINE : 1));
  // A parameter with a small step still snaps to it, but never stays where it is.
  const snapped = snap(r, next);
  return snapped === current && r.step ? snap(r, current + dir * r.step) : snapped;
}

/** A wheel notch or an arrow key: one undo step, or none when already at the end. */
export async function stepParam(bridge: ParamBridge, param: string, r: Range, dir: 1 | -1, fine = false): Promise<boolean> {
  const value = bridge.get(param);
  const cur = (value.automation?.playing ? value.applied : undefined) ?? value.base;
  const next = stepValue(r, cur, dir, fine);
  if (next === cur) return false;
  return (await bridge.set(param, next)) === true;
}

/** Number entry: a typed value commits as one step (clamped to the range). Returns false for text that is not a value. */
export async function commitTyped(bridge: ParamBridge, param: string, r: Range, parsed: number | undefined): Promise<boolean> {
  if (parsed === undefined) return false;
  return (await bridge.set(param, snap(r, parsed))) === true;
}
