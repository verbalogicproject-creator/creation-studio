import { useEffect, useState } from "react";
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

export function useMixerMeters(strips: Strip[], visible: boolean) {
  const ready = useAudio((s) => s.status === "ready");
  const [readings, setReadings] = useState<Record<string, MeterReading>>({});
  // Sources stay the same across fader and slot edits; changing topology rebuilds the subscription.
  const key = JSON.stringify(strips.map((s) => ({ key: s.key, source: { kind: "strip", target: stripTarget(s.owner, "gainDb") } })));
  useEffect(() => {
    if (!visible || !ready) { setReadings({}); return; }
    const loop = createMeterLoop(JSON.parse(key) as Sources, { request: requestAnimationFrame, cancel: cancelAnimationFrame, sample: sampleMeter, push: setReadings });
    const update = () => loop.setActive(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", update);
    update();
    return () => { document.removeEventListener("visibilitychange", update); loop.setActive(false); };
  }, [key, visible, ready]);
  return readings;
}
