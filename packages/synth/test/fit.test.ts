// INV-036: the kick and bass fit, on generated signals whose tails and starts are known.
import { describe, expect, it } from "vitest";
import { LiveFit, SPECTRUM, bandHz, feedHopMs, fitFixes, fitFromPower, fitLabel, fitSentence, measureFit } from "../src/index.ts";

const SR = 48000;
/** A 50 Hz kick starting at `at` seconds whose amplitude falls 30 dB in `tail` seconds. */
const kick = (len: number, hits: number[], tail: number) => {
  const x = new Float32Array(Math.round(len * SR));
  for (const at of hits) for (let i = Math.round(at * SR); i < x.length; i++) {
    const t = i / SR - at;
    x[i]! += 10 ** ((-30 * t) / tail / 20) * Math.sin(2 * Math.PI * 50 * t);
  }
  return x;
};
/** A 55 Hz bass note of amplitude `amp`, from `at` for `dur` seconds, with a 3 ms fade in so it does not click. */
const bass = (len: number, notes: { at: number; dur: number; amp: number }[]) => {
  const x = new Float32Array(Math.round(len * SR));
  for (const n of notes) for (let i = Math.round(n.at * SR); i < Math.min(x.length, Math.round((n.at + n.dur) * SR)); i++) {
    const t = i / SR - n.at;
    x[i]! += n.amp * Math.min(1, t / 0.003) * Math.sin(2 * Math.PI * 55 * t);
  }
  return x;
};

describe("the fit measurement", () => {
  const tail = 0.12;
  it("reads a bass note that starts after the kick's tail as clean", () => {
    const f = measureFit(kick(0.5, [0.01], tail), bass(0.5, [{ at: 0.2, dur: 0.1, amp: 0.8 }]), SR);
    expect(f.verdict).toBe("clean");
    expect(f.overlapMs).toBe(0);
    expect(f.tailMs).toBeGreaterThan(tail * 1000 * 0.7);
    expect(f.tailMs).toBeLessThan(tail * 1000 * 1.5);
    expect(f.bassStartMs!).toBeGreaterThan(f.tailMs);
  });
  it("reads a quiet bass note inside the tail as tight and a loud one as muddy", () => {
    const k = kick(0.5, [0.01], tail);
    const tight = measureFit(k, bass(0.5, [{ at: 0.06, dur: 0.15, amp: 0.05 }]), SR);
    const muddy = measureFit(k, bass(0.5, [{ at: 0.06, dur: 0.15, amp: 1 }]), SR);
    expect(tight.verdict).toBe("tight");
    expect(muddy.verdict).toBe("muddy");
    for (const f of [tight, muddy]) {
      expect(f.overlapMs).toBeGreaterThan(0);
      expect(f.bassStartMs!).toBeLessThan(f.tailMs);
    }
    expect(tight.overlapDb!).toBeLessThan(muddy.overlapDb!);
  });
  it("follows the tail: a longer kick tail turns the same bass note from clean to a clash", () => {
    const b = bass(0.6, [{ at: 0.18, dur: 0.1, amp: 0.8 }]);
    expect(measureFit(kick(0.6, [0.01], 0.1), b, SR).verdict).toBe("clean");
    expect(measureFit(kick(0.6, [0.01], 0.3), b, SR).verdict).not.toBe("clean");
  });
  it("measures the start from the kick, not from the start of the signal", () => {
    const early = measureFit(kick(0.8, [0.01], tail), bass(0.8, [{ at: 0.21, dur: 0.1, amp: 0.8 }]), SR);
    const late = measureFit(kick(0.8, [0.31], tail), bass(0.8, [{ at: 0.51, dur: 0.1, amp: 0.8 }]), SR);
    expect(late.kickAtMs - early.kickAtMs).toBeCloseTo(300, -1);
    expect(late.bassStartMs! - early.bassStartMs!).toBeLessThan(2);
  });
  it("picks the hit asked for, and finds no bass note when none follows before the next kick", () => {
    const k = kick(1, [0.01, 0.5], tail), b = bass(1, [{ at: 0.6, dur: 0.1, amp: 0.8 }]);
    expect(measureFit(k, b, SR, 0).bassStartMs).toBeUndefined();
    expect(measureFit(k, b, SR, 0).verdict).toBe("clean");
    expect(measureFit(k, b, SR, 1).bassStartMs!).toBeGreaterThan(0);
  });
  it("says unknown for silence on either side", () => {
    const z = new Float32Array(SR / 2);
    expect(measureFit(z, bass(0.5, [{ at: 0.1, dur: 0.1, amp: 1 }]), SR).verdict).toBe("unknown");
    expect(measureFit(kick(0.5, [0.01], tail), z, SR).verdict).toBe("unknown");
  });
  it("is deterministic, and ignores highs above the band", () => {
    const k = kick(0.5, [0.01], tail), b = bass(0.5, [{ at: 0.06, dur: 0.15, amp: 0.3 }]);
    expect(measureFit(k, b, SR)).toEqual(measureFit(k, b, SR));
    const hiss = Float32Array.from(b, (v, i) => v + 0.9 * Math.sin((2 * Math.PI * 3000 * i) / SR));
    expect(measureFit(k, hiss, SR).verdict).toBe(measureFit(k, b, SR).verdict);
  });
});

describe("the fit words", () => {
  it("states the numbers and offers the fixes only for a clash", () => {
    const clash = fitFromPower([0, 4, 3, 2, 1, 0.5, 0.01, 0, 0, 0], [0, 0, 0, 1, 1, 1, 1, 0, 0, 0], 10);
    expect(clash.verdict).not.toBe("clean");
    expect(fitSentence(clash)).toMatch(/kick's tail lasts \d+ ms; the first bass note starts at \d+ ms/);
    expect(fitFixes(clash).length).toBe(3);
    const clean = fitFromPower([0, 4, 0.001, 0, 0, 0], [0, 0, 0, 0, 1, 1], 10);
    expect(clean.verdict).toBe("clean");
    expect(fitFixes(clean)).toEqual([]);
    expect(fitLabel(clean)).toBe("Clean");
  });
});

describe("the live reader", () => {
  const row = (hz: number, db: number) => {
    const r = new Float32Array(SPECTRUM.BANDS).fill(SPECTRUM.FLOOR_DB);
    let best = 0;
    for (let i = 0; i < SPECTRUM.BANDS; i++) if (Math.abs(bandHz(i) - hz) < Math.abs(bandHz(best) - hz)) best = i;
    r[best] = db;
    return r;
  };
  it("builds the same verdicts from feed rows", () => {
    const hop = feedHopMs(SR);
    // A kick that drops 10 dB a hop from hop 2, and a bass that starts at hop 8 (after the tail) or hop 4 (inside it).
    const run = (bassFrom: number, bassDb: number) => {
      const live = new LiveFit(hop);
      for (let h = 0; h < 20; h++) live.push(h < 2 ? row(60, -90) : row(60, Math.max(-90, -10 * (h - 2))), h < bassFrom ? row(60, -90) : row(60, bassDb));
      return live.fit();
    };
    expect(run(8, -6).verdict).toBe("clean");
    expect(run(4, -6).verdict).toBe("muddy");
    expect(run(4, -40).verdict).toBe("tight");
    expect(new LiveFit(hop).fit().verdict).toBe("unknown");
  });
  it("keeps only the window it was told to", () => {
    const live = new LiveFit(21, 8);
    for (let i = 0; i < 20; i++) live.push(row(60, -30), row(60, -30));
    expect(live.length).toBe(8);
    live.reset();
    expect(live.length).toBe(0);
  });
});
