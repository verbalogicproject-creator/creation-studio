// Chopping a long file into hits: ffmpeg's stderr parsed (canned text), gaps to regions, the onset trim, the type guess (synthetic sounds and the
// starter kit's real files), and one real run on a generated file of five tone bursts. The type guess is a guess: the starter-kit test counts the
// right ones and reports the wrong ones by name instead of hiding them.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeWav } from "../../synth/src/engine/sampler.ts";
import { chopHits, cutHitToWav, DEFAULTS, guessType, hitFeatures, hitsFromRegions, parseSilence, regionsFromGaps, trimToOnset, type HitType } from "../src/chop.ts";

const RATE = 48000;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chop-test-"));

const STDERR = `Input #0, mp3, from 'kit.mp3':
[silencedetect @ 0x1] silence_start: 0
[silencedetect @ 0x1] silence_end: 0.42 | silence_duration: 0.42
[silencedetect @ 0x1] silence_start: 1.25
[silencedetect @ 0x1] silence_end: 2.5 | silence_duration: 1.25
[silencedetect @ 0x1] silence_start: 3.1
size=N/A time=00:00:04.00 bitrate=N/A speed= 300x`;

describe("parsing silencedetect", () => {
  it("reads starts and ends in order, and a start with no end (silence to the file's end)", () => {
    expect(parseSilence(STDERR)).toEqual([{ start: 0, end: 0.42 }, { start: 1.25, end: 2.5 }, { start: 3.1 }]);
  });
  it("is empty for text with no silences, and tolerates a negative start", () => {
    expect(parseSilence("size=N/A time=00:00:04.00")).toEqual([]);
    expect(parseSilence("silence_start: -0.0012\nsilence_end: 0.5")).toEqual([{ start: 0, end: 0.5 }]);
  });
});

describe("regions between the gaps", () => {
  it("is the sound between silences, from the file's start to its end", () => {
    expect(regionsFromGaps(parseSilence(STDERR), 4)).toEqual([{ start: 0.42, end: 1.25 }, { start: 2.5, end: 3.1 }]);
  });
  it("starts at 0 when the file opens with sound, and ends at the duration when it ends with sound", () => {
    expect(regionsFromGaps([{ start: 0.5, end: 1 }], 2)).toEqual([{ start: 0, end: 0.5 }, { start: 1, end: 2 }]);
  });
  it("a file with no silence is one region", () => {
    expect(regionsFromGaps([], 3)).toEqual([{ start: 0, end: 3 }]);
  });
});

/** Mono samples of `seconds` with `burst(i/rate)` placed at `at`. */
function render(total: number, parts: { at: number; len: number; amp: number; f: (t: number) => number }[]): Float32Array {
  const x = new Float32Array(Math.round(total * RATE));
  for (const p of parts) for (let i = 0; i < Math.round(p.len * RATE); i++) x[Math.round(p.at * RATE) + i] = p.f(i / RATE) * p.amp;
  return x;
}
const tone = (hz: number, decay: number) => (t: number) => Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / decay);
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
/** Noise from the middle of the spectrum (white noise through a one-pole low-pass near 1.5 kHz), as a snare or a clap has, not the hiss of a hat. Stateful: call it in time order. */
const lowNoise = () => {
  let y = 0;
  return () => (y += 0.2 * (rnd() - y)) * 4;
};
const noise = (decay: number) => {
  const n = lowNoise();
  return (t: number) => n() * Math.exp(-t / decay);
};

describe("trimming to the onset", () => {
  it("moves the start to the first sample above -45 dB of the hit's own peak, less 2 ms", () => {
    const x = render(1, [{ at: 0.3, len: 0.2, amp: 0.8, f: tone(200, 0.05) }]);
    x[Math.round(0.1 * RATE)] = 0.0001; // a speck far under -45 dB of 0.8
    const r = trimToOnset(x, RATE, { start: 0.05, end: 0.6 });
    expect(r.start).toBeCloseTo(0.3 - 0.002, 3);
    expect(r.end).toBe(0.6);
  });
  it("never goes before the region's own start", () => {
    const x = render(1, [{ at: 0.1, len: 0.2, amp: 0.8, f: tone(200, 0.05) }]);
    expect(trimToOnset(x, RATE, { start: 0.099, end: 0.4 }).start).toBeCloseTo(0.099, 4);
  });
});

describe("regions to hits", () => {
  const five = () =>
    render(4, [0.2, 0.9, 1.6, 2.3, 3.0].map((at, i) => ({ at, len: 0.3, amp: 0.7, f: tone(300 + i * 400, 0.06) })));
  const regions = [0.2, 0.9, 1.6, 2.3, 3.0].map((a) => ({ start: a - 0.01, end: a + 0.3 }));
  it("makes one hit per region, trimmed to its onset, numbered in order", () => {
    const hits = hitsFromRegions(five(), RATE, regions);
    expect(hits).toHaveLength(5);
    hits.forEach((h, i) => {
      expect(h.index).toBe(i);
      expect(h.start).toBeCloseTo(0.2 + i * 0.7 - 0.002, 2);
      expect(h.peakDb).toBeGreaterThan(-6);
      expect(h.features.length).toBeGreaterThan(0.25);
    });
  });
  it("drops a region shorter than 30 ms and one quieter than -50 dB, and caps the count", () => {
    const x = render(4, [{ at: 0.2, len: 0.2, amp: 0.7, f: tone(500, 0.05) }, { at: 1, len: 0.2, amp: 0.001, f: tone(500, 0.05) }, { at: 2, len: 0.02, amp: 0.7, f: tone(500, 0.05) }]);
    const hits = hitsFromRegions(x, RATE, [{ start: 0.19, end: 0.45 }, { start: 0.99, end: 1.25 }, { start: 1.99, end: 2.01 }]);
    expect(hits).toHaveLength(1);
    const many = render(40, Array.from({ length: 39 }, (_, i) => ({ at: 0.1 + i, len: 0.2, amp: 0.7, f: tone(500, 0.05) })));
    const rs = Array.from({ length: 39 }, (_, i) => ({ start: i + 0.09, end: i + 0.4 }));
    expect(hitsFromRegions(many, RATE, rs, { max: 10 })).toHaveLength(10);
    expect(hitsFromRegions(many, RATE, rs)).toHaveLength(39);
  });
});

describe("the type guess on synthetic sounds", () => {
  const guess = (x: Float32Array) => guessType(hitFeatures(x, RATE, 0, x.length / RATE));
  const kick = render(0.6, [{ at: 0, len: 0.6, amp: 0.9, f: (t) => Math.sin(2 * Math.PI * (45 * t + 105 * 0.04 * (1 - Math.exp(-t / 0.04)))) * Math.exp(-t / 0.16) }]);
  it("a low sweep that dies in a fraction of a second is a kick", () => {
    expect(guess(kick).type).toBe("kick");
  });
  it("a short burst of bright noise is a closed hat; a longer one an open hat; a very long one a cymbal", () => {
    const bright = (decay: number, len: number) => render(len, [{ at: 0, len, amp: 0.6, f: (t) => rnd() * Math.exp(-t / decay) }]);
    // white noise is bright enough for the test: the share above 5 kHz is large
    expect(guess(bright(0.015, 0.1)).type).toBe("hat-closed");
    expect(guess(bright(0.12, 0.6)).type).toBe("hat-open");
    expect(guess(bright(0.6, 2.4)).type).toBe("cymbal");
  });
  it("noise with a body in the middle of the spectrum is a snare; the same in separate bursts is a clap", () => {
    const body = (t: number) => Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t / 0.07) * 0.8;
    const grit = noise(0.08);
    const snare = render(0.3, [{ at: 0, len: 0.3, amp: 0.7, f: (t) => body(t) + grit(t) * 0.6 }]);
    expect(guess(snare).type).toBe("snare");
    const clapBursts = [0, 0.011, 0.022, 0.033].map((at) => ({ at, len: 0.006, amp: 0.8, f: lowNoise() }));
    const clap = render(0.3, [...clapBursts, { at: 0.044, len: 0.2, amp: 0.5, f: noise(0.07) }]);
    expect(hitFeatures(clap, RATE, 0, 0.3).bursts).toBeGreaterThanOrEqual(3);
    expect(guess(clap).type).toBe("clap");
  });
  it("is never certain, whatever the sound", () => {
    expect(guess(kick).confidence).toBeLessThanOrEqual(0.9);
    expect(guess(kick).confidence).toBeGreaterThan(0.2);
  });
});

describe("the type guess on the starter kit's eight files", () => {
  const kitDir = path.join(__dirname, "../../../apps/web/public/kits/psy-starter");
  // Accepted answers per file: the type it is meant to be, and a near neighbour that is not an error worth reporting.
  const expected: Record<string, HitType[]> = { snare: ["snare"], clap: ["clap"], "hat-closed": ["hat-closed"], "hat-open": ["hat-open"], crash: ["cymbal"], ride: ["cymbal"], rim: ["perc"], zap: ["perc", "other"] };
  it("gets at least six of eight right, and names the wrong ones", () => {
    const wrong: string[] = [];
    let right = 0;
    for (const [name, ok] of Object.entries(expected)) {
      const d = decodeWav(new Uint8Array(fs.readFileSync(path.join(kitDir, `${name}.wav`))));
      const g = guessType(hitFeatures(d.channels[0]!, d.rate, 0, d.channels[0]!.length / d.rate));
      if (ok.includes(g.type)) right += 1;
      else wrong.push(`${name} guessed ${g.type} (${g.confidence})`);
    }
    if (wrong.length > 0) console.log(`starter-kit guesses, ${right} of 8 right; wrong: ${wrong.join(", ")}`);
    expect(right).toBeGreaterThanOrEqual(6);
  });
});

describe("a real run on a generated file", () => {
  /** Five tone bursts of different length with a gap of silence between them, as a 16-bit mono WAV. */
  function burstsWav(): Buffer {
    const x = render(6, [[0.5, 0.2], [1.4, 0.35], [2.5, 0.15], [3.3, 0.6], [4.6, 0.25]].map(([at, len], i) => ({ at: at!, len: len!, amp: 0.6, f: (t: number) => Math.sin(2 * Math.PI * (220 + i * 300) * t) })));
    const data = Buffer.alloc(x.length * 2);
    x.forEach((v, i) => data.writeInt16LE(Math.round(v * 32767), i * 2));
    const head = Buffer.alloc(44);
    head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
    head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
  }
  const file = path.join(dir, "bursts.wav");
  fs.writeFileSync(file, burstsWav());
  it("finds the five hits at their places, with the defaults", async () => {
    const hits = await chopHits(file);
    expect(hits).toHaveLength(5);
    [[0.5, 0.2], [1.4, 0.35], [2.5, 0.15], [3.3, 0.6], [4.6, 0.25]].forEach(([at, len], i) => {
      expect(hits[i]!.start).toBeGreaterThan(at! - 0.02);
      expect(hits[i]!.start).toBeLessThan(at! + 0.005);
      expect(hits[i]!.end - hits[i]!.start).toBeGreaterThan(len! - 0.03);
      expect(hits[i]!.end - hits[i]!.start).toBeLessThan(len! + 0.05);
    });
    expect(DEFAULTS.thresholdDb).toBe(-40);
  });
  it("a longer minimum gap joins hits that are closer than it; a quieter threshold changes nothing for a clean file", async () => {
    expect(await chopHits(file, { minGapMs: 720 })).toHaveLength(2); // only the 0.75 s gap is still a gap
    expect(await chopHits(file, { thresholdDb: -60 })).toHaveLength(5);
    expect(await chopHits(file, { max: 2 })).toHaveLength(2);
  });
  it("cuts a hit to a 48 kHz WAV with 2 ms fades at both ends", async () => {
    const out = path.join(dir, "hit.wav");
    await cutHitToWav(file, 0.498, 0.7, out);
    const d = decodeWav(new Uint8Array(fs.readFileSync(out)));
    const x = d.channels[0]!;
    expect(d.rate).toBe(48000);
    expect(x.length / d.rate).toBeCloseTo(0.202, 2);
    expect(Math.abs(x[0]!)).toBeLessThan(0.01);
    expect(Math.abs(x[x.length - 1]!)).toBeLessThan(0.02);
    expect(Math.max(...Array.from(x.slice(2000, 4000), Math.abs))).toBeGreaterThan(0.5);
  });
});
