import { useEffect, useMemo, useSyncExternalStore, type RefObject } from "react";
import { viewOf } from "@creation-studio/plugin-ui/kit";
import { sampleMeter, useAudio } from "../../pages/Synth/audio.ts";
import { readingOf, type MeterReading, type MeterSource, type PeakState } from "../../pages/Synth/meters.ts";
import { stripTarget, type Strip } from "./model.ts";

type Sources = { key: string; source: MeterSource }[];
type MeterLoopIO = {
  request: (fn: (now: number) => void) => number; cancel: (id: number) => void;
  sample: typeof sampleMeter; push: (readings: Record<string, MeterReading>) => void;
};

/** One animation frame for every strip. Visibility/audio changes cancel it, rather than poll. */
export function createMeterLoop(sources: Sources, io: MeterLoopIO) {
  let frame: number | undefined, active = false, last = -Infinity;
  const peaks = new Map<string, PeakState | undefined>();
  const tick = (now: number) => {
    frame = undefined;
    if (!active) return;
    if (now - last >= 33) {
      last = now;
      const readings: Record<string, MeterReading> = {};
      for (const { key, source } of sources) {
        const next = readingOf(io.sample(source), source, peaks.get(key), now);
        peaks.set(key, next.state);
        readings[key] = next.reading;
      }
      io.push(readings);
    }
    if (active) frame = io.request(tick);
  };
  return {
    setActive(on: boolean) {
      if (active === on) return;
      active = on;
      if (on) frame = io.request(tick);
      else {
        if (frame !== undefined) io.cancel(frame);
        frame = undefined;
        peaks.clear(); last = -Infinity;
        io.push({});
      }
    },
  };
}

/** The latest reading per strip, outside React state: each meter subscribes to its own key, so a frame re-renders only
 * the meters whose reading changed, never the mixer or its strips (Wave 3, the frame budget). */
export type MeterStore = { get(key: string): MeterReading; subscribe(key: string, fn: () => void): () => void; push(readings: Record<string, MeterReading>): void };
const same = (a: MeterReading, b: MeterReading) => a === b || (a !== undefined && b !== undefined && a.kind === b.kind && a.db === b.db && a.fill === b.fill && (a.kind !== "level" || (b.kind === "level" && a.clip === b.clip)));
export function createMeterStore(): MeterStore {
  let current: Record<string, MeterReading> = {};
  const listeners = new Map<string, Set<() => void>>();
  return {
    get: (key) => current[key],
    subscribe(key, fn) { const set = listeners.get(key) ?? new Set(); set.add(fn); listeners.set(key, set); return () => { set.delete(fn); }; },
    push(readings) {
      const prev = current; current = readings;
      for (const [key, set] of listeners) if (!same(prev[key], readings[key])) for (const fn of set) fn();
    },
  };
}
export function useMeterReading(store: MeterStore, key: string): MeterReading {
  const get = () => store.get(key);
  return useSyncExternalStore((fn) => store.subscribe(key, fn), get, get);
}

/** `host` is an element of the mixer, so frames and visibility follow the window it is drawn in (a detached window's popup). */
export function useMixerMeters(strips: Strip[], visible: boolean, host?: RefObject<Element | null>): MeterStore {
  const ready = useAudio((s) => s.status === "ready");
  const store = useMemo(createMeterStore, []);
  // Sources stay the same across fader and slot edits; changing topology rebuilds the subscription.
  const key = JSON.stringify(strips.map((s) => ({ key: s.key, source: { kind: "strip", target: stripTarget(s.owner, "gainDb") } })));
  useEffect(() => {
    if (!visible || !ready) { store.push({}); return; }
    const view = viewOf(host?.current), doc = view.document;
    const loop = createMeterLoop(JSON.parse(key) as Sources, { request: (fn) => view.requestAnimationFrame(fn), cancel: (id) => view.cancelAnimationFrame(id), sample: sampleMeter, push: store.push });
    const update = () => loop.setActive(doc.visibilityState === "visible");
    doc.addEventListener("visibilitychange", update);
    update();
    return () => { doc.removeEventListener("visibilitychange", update); loop.setActive(false); };
  }, [key, visible, ready, store]);
  return store;
}
