// SPDX-License-Identifier: Apache-2.0
// Ported from SAG-synth src/core/duck.ts (Copyright 2026 Eyal Nof, Apache-2.0).
// Changes: own DuckConfig type; otherwise the same maths.
//
// The gain curve a note-triggered duck writes. Every kick dips the ducked channel down to
// -depthDb over attackMs and back to unity over releaseMs: the psytrance "sidechain"
// (2–4 dB, fastest attack, 40–70 ms, back at 0 dB before the first bass 16th, 103 ms after
// the kick at 145 BPM), computed from the kick's KNOWN note times, so it lands on the sample
// instead of lagging like an envelope follower. Points are linear in gain.

export interface DuckConfig {
  depthDb: number;
  attackMs: number;
  releaseMs: number;
}

export interface DuckPoint {
  /** Seconds, on whatever clock the kick times were given in. */
  time: number;
  /** Linear gain. */
  gain: number;
  /** `set` jumps (only used to anchor a curve); `ramp` is a linear ramp ending here. */
  kind: "set" | "ramp";
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

/**
 * The automation for a run of kick hits (ascending seconds). A hit that arrives before the
 * previous recovery finished starts its dip from where the curve stands, so overlapping hits
 * never step the gain and never dip deeper than depthDb. `startGain` continues an earlier window.
 */
export function duckPoints(kickTimes: readonly number[], duck: DuckConfig, startGain = 1): DuckPoint[] {
  const floor = dbToGain(-Math.max(0, duck.depthDb));
  const attack = Math.max(0, duck.attackMs) / 1000;
  const release = Math.max(0, duck.releaseMs) / 1000;
  const points: DuckPoint[] = [];

  for (let index = 0; index < kickTimes.length; index += 1) {
    const t = kickTimes[index]!;
    const from = index === 0 ? startGain : gainAt(points, t);
    const next = kickTimes[index + 1];

    points.push({ time: t, gain: from, kind: "set" });
    const bottom = t + attack;
    const top = bottom + release;

    if (next !== undefined && next < bottom) {
      points.push({ time: next, gain: lerp(from, floor, (next - t) / (attack || 1)), kind: "ramp" });
      continue;
    }
    points.push({ time: bottom, gain: floor, kind: "ramp" });
    if (next !== undefined && next < top) {
      points.push({ time: next, gain: lerp(floor, 1, (next - bottom) / (release || 1)), kind: "ramp" });
      continue;
    }
    points.push({ time: top, gain: 1, kind: "ramp" });
  }
  return points;
}

/** The curve's value at `time`, by the same linear interpolation AudioParam performs. */
export function gainAt(points: readonly DuckPoint[], time: number): number {
  let previous: DuckPoint | undefined;
  for (const point of points) {
    if (point.time > time) {
      if (previous === undefined) return 1;
      if (point.kind === "set") return previous.gain;
      const span = point.time - previous.time;
      return span <= 0 ? point.gain : lerp(previous.gain, point.gain, (time - previous.time) / span);
    }
    previous = point;
  }
  return previous?.gain ?? 1;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.min(1, Math.max(0, t));
}
