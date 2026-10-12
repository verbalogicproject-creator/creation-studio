import { useEffect, useRef } from "react";
import type { ConnectionTarget } from "@creation-studio/synth";
import { gestureSensor } from "../../../debug/gesture.ts";
import { synthStore } from "../store.ts";
import { journeyApplied } from "../audio.ts";
export type ControlReport = { title: string; identity: string; target?: ConnectionTarget };
/** Adds sensors around existing callbacks, preserving their ordering and the original commit result. */
export function useGestureReporter<T, O extends { report?: ControlReport; onChange?: (value: T) => void; onCommit?: (value: T) => void; onTouch?: (active: boolean) => void }>(options: O) {
  const sensor = useRef<ReturnType<typeof gestureSensor> | undefined>(undefined);
  const begin = () => { if (!sensor.current && options.report) sensor.current = gestureSensor(options.report.title, options.report.identity); };
  useEffect(() => () => { sensor.current?.cancel(); }, []);
  return {
    ...options,
    onTouch(active: boolean) {
      if (active) begin();
      options.onTouch?.(active);
      if (!active) {
        const pending = sensor.current;
        // XY releases touch just before its synchronous commit; a cancelled pointer has no commit.
        queueMicrotask(() => { if (sensor.current === pending) { pending?.cancel(); sensor.current = undefined; } });
      }
    },
    onChange(value: T) { begin(); sensor.current?.set(value); options.onChange?.(value); },
    onCommit(value: T) {
      begin(); const pending = sensor.current; sensor.current = undefined;
      pending?.set(value);
      const before = synthStore.getState().song.revision;
      try {
        const result = options.onCommit?.(value);
        const state = synthStore.getState(), changed = state.song.revision !== before;
        const ok = (result as unknown) !== false && (changed || !state.error);
        pending?.commit(ok, ok ? `revision ${state.song.revision}${changed ? "" : ", unchanged"}` : state.error ?? "Command refused", options.report?.target ? () => journeyApplied(options.report!.target!) : undefined);
        return result;
      } catch (e) { pending?.commit(false, String(e)); throw e; }
    },
  };
}
