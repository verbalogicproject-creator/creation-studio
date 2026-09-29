// A stereo meter: two 7 px bars in amber with unlit segments, a peak-hold line that falls after
// two seconds, and a clip warning in tally red. It reads a callback (peak levels, linear, 1 = 0 dBFS)
// on a setInterval, not on requestAnimationFrame, and writes straight to the DOM so a busy mixer
// doesn't re-render React fifty times a second. Only a change of the clip state reaches React.
import { useEffect, useRef } from "react";
import { holdPeak, isClipLevel, meterFraction, smoothFill, type PeakState } from "./logic.ts";

/** Returns the left and right peak since the last call, or nothing when there is no signal source. */
export type MeterRead = () => readonly [number, number] | null | undefined;

export const METER_POLL_MS = 50;

export type StereoMeterProps = {
  read: MeterRead;
  /** Called when either side starts or stops clipping. Clip stays lit until `resetKey` changes. */
  onClipChange?: (clipped: boolean) => void;
  /** Change this to clear the clip indicator (tapping the clip lamp does). */
  resetKey?: number;
  ctl?: string;
};

export function StereoMeter({ read, onClipChange, resetKey = 0, ctl }: StereoMeterProps) {
  const fills = useRef<(HTMLDivElement | null)[]>([null, null]);
  const peaks = useRef<(HTMLElement | null)[]>([null, null]);
  const bars = useRef<(HTMLDivElement | null)[]>([null, null]);
  const state = useRef({ fill: [0, 0], peak: [undefined, undefined] as (PeakState | undefined)[], clip: [false, false] });
  const latest = useRef({ read, onClipChange });
  latest.current = { read, onClipChange };

  useEffect(() => {
    const s = state.current;
    s.clip = [false, false];
    for (const bar of bars.current) bar?.classList.remove("is-clip");
    latest.current.onClipChange?.(false);
  }, [resetKey]);

  useEffect(() => {
    const tick = () => {
      const now = performance.now();
      const levels = latest.current.read() ?? [0, 0];
      const s = state.current;
      const was = s.clip[0] || s.clip[1];
      for (let i = 0; i < 2; i++) {
        const level = levels[i] ?? 0;
        const raw = meterFraction(level);
        s.fill[i] = smoothFill(s.fill[i]!, raw);
        s.peak[i] = holdPeak(s.peak[i], raw, now);
        if (isClipLevel(level) && !s.clip[i]) {
          s.clip[i] = true;
          bars.current[i]?.classList.add("is-clip");
        }
        const fill = fills.current[i], peak = peaks.current[i];
        if (fill !== null && fill !== undefined) fill.style.height = `${(s.fill[i]! * 100).toFixed(1)}%`;
        if (peak !== null && peak !== undefined) {
          const p = s.peak[i]!.peak;
          peak.style.bottom = `${(p * 100).toFixed(1)}%`;
          peak.style.display = p > 0.02 ? "block" : "none";
        }
      }
      const now2 = s.clip[0] || s.clip[1];
      if (now2 !== was) latest.current.onClipChange?.(now2);
    };
    const id = window.setInterval(tick, METER_POLL_MS);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="cs-meter" data-ctl={ctl} aria-hidden="true">
      {[0, 1].map((i) => (
        <div key={i} className="cs-meter__bar" ref={(el) => { bars.current[i] = el; }}>
          <div className="cs-meter__fill" ref={(el) => { fills.current[i] = el; }} />
          <i className="cs-meter__grid" />
          <i className="cs-meter__peak" ref={(el) => { peaks.current[i] = el; }} />
        </div>
      ))}
    </div>
  );
}
