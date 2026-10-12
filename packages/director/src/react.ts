// The React side of the director: read its state in a component, re-rendering only when the selected value changes. The selector must
// return a primitive or a reference the director keeps (for example `s.journeys` or `s.broken`), never a new object per call.
import { useSyncExternalStore } from "react";
import type { Director, DirectorState } from "./index.ts";

export function useDirectorState<K extends string, T>(d: Director<K>, select: (s: DirectorState<K>) => T): T {
  return useSyncExternalStore(d.subscribe, () => select(d.getState()), () => select(d.getState()));
}
