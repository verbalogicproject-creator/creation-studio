// Text for the transport readouts and the Dev panel. Pure.

/** Bar:beat:hundredths, 1-based like a DAW: beat 0 is "001:1:00", beat 4 in 4/4 is "002:1:00". */
export function formatPosition(beat: number, beatsPerBar = 4): string {
  const b = Number.isFinite(beat) && beat > 0 ? beat : 0;
  const perBar = beatsPerBar > 0 ? beatsPerBar : 4;
  const bar = Math.floor(b / perBar + 1e-9) + 1;
  const inBar = Math.max(0, b - (bar - 1) * perBar);
  const whole = Math.min(Math.floor(inBar + 1e-9), perBar - 1);
  const hundredths = Math.min(99, Math.floor((inBar - whole) * 100 + 1e-9));
  return `${String(bar).padStart(3, "0")}:${whole + 1}:${String(hundredths).padStart(2, "0")}`;
}

/** 145 becomes "145.0". */
export const formatBpm = (bpm: number) => (Number.isFinite(bpm) ? bpm.toFixed(1) : "—");

/** Local time of day, "14:03:09". */
export function formatClock(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** A millisecond figure for the Dev panel, or an em dash when the engine doesn't report it. */
export const formatMs = (ms: number | undefined) => (typeof ms === "number" && Number.isFinite(ms) ? `${Math.round(ms)} ms` : "—");
