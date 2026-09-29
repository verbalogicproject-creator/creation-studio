import { describe, expect, it } from "vitest";
import {
  detectKey, gridQuantize, notesFromBeats, quantizeSpans, renderSinger, resampleTo16k, segmentNotes, snapToScale, trackPitch, transcribeSinging,
  type PitchFrame, type SingerOptions, type SingTranscription,
} from "../src/sing/index.ts";

const BPM = 120;
const PITCHES = [60, 60, 67, 67, 69, 69, 67];
const STARTS = [0, 1, 2, 3, 4, 5, 6];
const LENGTHS = [1, 1, 1, 1, 1, 1, 2];
const SEC_PER_BEAT = 60 / BPM;

const abcNotes = () => notesFromBeats(PITCHES, STARTS, LENGTHS, BPM);
const abc = (options: SingerOptions = {}) => renderSinger(abcNotes(), { seed: 11, ...options });
const sing = (pcm: Float32Array, sampleRate: number, extra: Partial<Parameters<typeof transcribeSinging>[2]> = {}) => transcribeSinging(pcm, sampleRate, { bpm: BPM, strength: 0, ...extra });

function expectAbcPitches(result: SingTranscription) {
  expect(result.notes.map((n) => n.pitch)).toEqual(PITCHES);
}

function expectOnsetsNear(result: SingTranscription, toleranceSeconds = 0.05) {
  result.diagnostics.notes.forEach((d, i) => expect(Math.abs(d.rawFrom - STARTS[i] * SEC_PER_BEAT)).toBeLessThan(toleranceSeconds));
}

const cents = (hz: number, ref: number) => 1200 * Math.log2(hz / ref);

describe("McLeod pitch tracking", () => {
  for (const hz of [110, 220, 440, 880]) {
    it(`${hz} Hz pure tone within 5 cents (48 kHz input)`, () => {
      const sr = 48000;
      const pcm = new Float32Array(sr).map((_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / sr));
      const frames = trackPitch(pcm, sr).filter((f) => f.t > 0.1 && f.t < 0.9);
      expect(frames.length).toBeGreaterThan(50);
      for (const f of frames) {
        expect(f.hz).not.toBeNull();
        expect(Math.abs(cents(f.hz as number, hz))).toBeLessThan(5);
        expect(f.clarity).toBeGreaterThan(0.95);
      }
    });
  }

  it("resampling keeps a tone's pitch and removes content above the new Nyquist", () => {
    const sr = 48000;
    const tone = new Float32Array(sr).map((_, i) => Math.sin((2 * Math.PI * 300 * i) / sr) + Math.sin((2 * Math.PI * 12000 * i) / sr));
    const out = resampleTo16k(tone, sr);
    expect(out.length).toBe(16000);
    const middle = out.subarray(2000, 14000);
    const expected = new Float32Array(middle.length).map((_, i) => Math.sin((2 * Math.PI * 300 * (i + 2000)) / 16000));
    let err = 0;
    for (let i = 0; i < middle.length; i++) err += (middle[i] - expected[i]) ** 2;
    expect(Math.sqrt(err / middle.length)).toBeLessThan(0.05);
  });
});

describe("ABC golden (120 BPM, C C G G A A G)", () => {
  it("gives exactly 7 notes, onsets within 50 ms, exact starts after quantising, 8 beats long", () => {
    const pcm = abc();
    const raw = sing(pcm, 48000);
    expectAbcPitches(raw);
    expectOnsetsNear(raw);
    const tight = transcribeSinging(pcm, 48000, { bpm: BPM, grid: 0.25, strength: 1 });
    expectAbcPitches(tight);
    expect(tight.notes.map((n) => n.start)).toEqual(STARTS);
    const last = tight.notes[tight.notes.length - 1];
    expect(last.start + last.duration).toBe(8);
    expect(tight.notes.map((n) => n.id)).toEqual(PITCHES.map((_, i) => `sing-${i}`));
    for (const n of tight.notes) {
      expect(n.velocity).toBeGreaterThan(0);
      expect(n.velocity).toBeLessThanOrEqual(1);
    }
  });

  it("keeps the raw timing beside the quantised notes", () => {
    const result = transcribeSinging(abc(), 48000, { bpm: BPM, strength: 0.5 });
    result.diagnostics.notes.forEach((d, i) => expect(Math.abs(d.rawStart - STARTS[i])).toBeLessThan(0.1));
  });

  const variants: [string, SingerOptions, number?][] = [
    ["vibrato 40 cents at 5.5 Hz", { vibrato: { depthCents: 40, rateHz: 5.5 } }],
    ["60-cent scoops", { scoop: { cents: 60, ms: 80 } }],
    ["global -35 cent detune", { detuneCents: -35 }],
    ["gradual flattening of 30 cents", { flattenCents: 30 }],
    ["strong 2nd harmonic (octave-error bait)", { secondHarmonic: 2 }],
    ["breath noise", { breath: 0.08 }],
    ["44.1 kHz input", { sampleRate: 44100 }],
    ["everything at once", { vibrato: { depthCents: 30, rateHz: 5 }, scoop: { cents: 40, ms: 70 }, detuneCents: -20, breath: 0.05 }],
  ];
  for (const [name, options] of variants) {
    it(`variant: ${name}`, () => {
      const sr = options.sampleRate ?? 48000;
      const result = sing(abc(options), sr);
      expectAbcPitches(result);
      expectOnsetsNear(result);
      const tight = transcribeSinging(abc(options), sr, { bpm: BPM, grid: 0.25, strength: 1 });
      expect(tight.notes.map((n) => n.start)).toEqual(STARTS);
    });
  }

  it("estimates a −35 cent detune", () => {
    const result = sing(abc({ detuneCents: -35 }), 48000);
    expect(result.tuningCents).toBeGreaterThan(-45);
    expect(result.tuningCents).toBeLessThan(-25);
  });

  it("a well-tuned singer reports about 0 cents", () => {
    expect(Math.abs(sing(abc(), 48000).tuningCents)).toBeLessThan(10);
  });

  it("breath before the first note and a count-in offset land on the right beats", () => {
    const lead = 0.5;
    const pcm = renderSinger(notesFromBeats(PITCHES, STARTS, LENGTHS, BPM).map((n) => ({ ...n, start: n.start + lead })), { seed: 5, breath: 0.06 });
    const result = transcribeSinging(pcm, 48000, { bpm: BPM, originBeat: -lead / SEC_PER_BEAT, grid: 0.25, strength: 1 });
    expectAbcPitches(result);
    expect(result.notes.map((n) => n.start)).toEqual(STARTS);
  });

  it("finds C major as the best key, with two alternatives", () => {
    const result = sing(abc(), 48000);
    expect(result.key?.best.name).toBe("C major");
    expect(result.key?.alternatives).toHaveLength(2);
  });

  it("carries sourceSpan when a take id is given", () => {
    const result = sing(abc(), 48000, { takeId: "take-1" });
    expect(result.notes[0].sourceSpan?.take).toBe("take-1");
    expect(result.notes[0].sourceSpan?.from).toBeLessThan(0.05);
    expect(sing(abc(), 48000).notes[0].sourceSpan).toBeUndefined();
  });

  it("is deterministic", () => {
    const a = transcribeSinging(abc({ breath: 0.05 }), 48000, { bpm: BPM, includeFrames: true });
    const b = transcribeSinging(abc({ breath: 0.05 }), 48000, { bpm: BPM, includeFrames: true });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe("repeated notes and rests", () => {
  it("four same-pitch syllables become four notes", () => {
    const notes = notesFromBeats([64, 64, 64, 64], [0, 1, 2, 3], [1, 1, 1, 1], BPM);
    const result = sing(renderSinger(notes, { seed: 3 }), 48000);
    expect(result.notes.map((n) => n.pitch)).toEqual([64, 64, 64, 64]);
    expectOnsetsNear(result);
  });

  it("fast sixteenth-note repeats at 120 BPM split too", () => {
    const notes = notesFromBeats([62, 62, 62, 62, 62, 62], [0, 0.5, 1, 1.5, 2, 2.5], [0.5, 0.5, 0.5, 0.5, 0.5, 0.5], BPM);
    const result = sing(renderSinger(notes, { seed: 3 }), 48000);
    expect(result.notes).toHaveLength(6);
  });

  it("a rest between notes separates them and keeps the gap", () => {
    const notes = notesFromBeats([60, 64], [0, 2], [1, 1], BPM);
    const result = transcribeSinging(renderSinger(notes, { seed: 3 }), 48000, { bpm: BPM, grid: 0.25, strength: 1 });
    expect(result.notes.map((n) => [n.pitch, n.start])).toEqual([[60, 0], [64, 2]]);
    expect(result.notes[0].duration).toBeLessThanOrEqual(1.25);
  });

  it("a sung interval without a dip splits on the pitch change", () => {
    const notes = notesFromBeats([60, 64], [0, 2], [2, 2], BPM);
    const result = sing(renderSinger(notes, { seed: 3, lDipDepth: 0 }), 48000);
    expect(result.notes.map((n) => n.pitch)).toEqual([60, 64]);
  });

  it("silence gives no notes", () => {
    expect(sing(new Float32Array(48000), 48000).notes).toEqual([]);
  });
});

/** Hand-made pitch frames (10 ms hop): one semitone value per frame, or null for a breath. */
function frames(semis: (number | null)[], rms = 0.1, clarity = 0.95): PitchFrame[] {
  return semis.map((p, i) => ({ t: i * 0.01, hz: p === null ? null : 440 * 2 ** ((p - 69) / 12), clarity: p === null ? 0 : clarity, rms }));
}
const hold = (p: number, count: number) => new Array<number>(count).fill(p);

describe("segmentation on hand-made frames", () => {
  it("vibrato of ±50 cents does not split a note", () => {
    const wobble = Array.from({ length: 120 }, (_, i) => 60 + 0.5 * Math.sin((2 * Math.PI * 5.5 * i) / 100));
    const notes = segmentNotes(frames(wobble));
    expect(notes).toHaveLength(1);
    expect(notes[0].semitones).toBeCloseTo(60, 1);
  });

  it("an isolated octave flip inside a note is folded back", () => {
    const track = [...hold(60, 40), ...hold(72, 4), ...hold(60, 40)];
    const notes = segmentNotes(frames(track));
    expect(notes).toHaveLength(1);
    expect(notes[0].semitones).toBeCloseTo(60, 1);
  });

  it("a genuine octave leap that is held stays", () => {
    const notes = segmentNotes(frames([...hold(60, 40), ...hold(72, 40)]));
    expect(notes.map((n) => Math.round(n.semitones))).toEqual([60, 72]);
  });

  it("a sustained pitch change splits, and a short glide belongs to the destination", () => {
    const glide = [63.4, 63.6, 63.8];
    const notes = segmentNotes(frames([...hold(60, 40), ...glide, ...hold(64, 40)]));
    expect(notes.map((n) => Math.round(n.semitones))).toEqual([60, 64]);
    expect(notes[1].start).toBeLessThan(0.43);
  });

  it("a 4-frame excursion of a semitone does not split", () => {
    const notes = segmentNotes(frames([...hold(60, 30), ...hold(61.2, 3), ...hold(60, 30)]));
    expect(notes).toHaveLength(1);
  });

  it("an energy dip splits a repeated pitch; a shallow dip does not", () => {
    const deep = frames(hold(60, 80)).map((f, i) => ({ ...f, rms: i >= 38 && i <= 44 ? 0.04 : 0.1 }));
    expect(segmentNotes(deep)).toHaveLength(2);
    const shallow = frames(hold(60, 80)).map((f, i) => ({ ...f, rms: i >= 38 && i <= 44 ? 0.085 : 0.1 }));
    expect(segmentNotes(shallow)).toHaveLength(1);
  });

  it("breath and noise (low clarity) make no notes; a short dropout inside a note is bridged", () => {
    const noise = frames(hold(55, 60), 0.05, 0.3);
    expect(segmentNotes(noise)).toEqual([]);
    const gap = frames([...hold(60, 30), null, null, ...hold(60, 30)]);
    expect(segmentNotes(gap)).toHaveLength(1);
  });

  it("notes shorter than the minimum are dropped or absorbed, and it is tunable", () => {
    const blip = frames([...hold(60, 30), ...hold(64, 2), ...hold(60, 30)]);
    expect(segmentNotes(blip)).toHaveLength(1);
    const brief = frames([...hold(60, 6), ...new Array<null>(10).fill(null), ...hold(64, 30)], 0.1);
    expect(segmentNotes(brief, { minNoteMs: 40 }).length).toBeGreaterThanOrEqual(1);
    expect(segmentNotes(brief, { minNoteMs: 200 })).toHaveLength(1);
  });
});

describe("tuning, key and quantise helpers", () => {
  it("scores keys by duration, not by note count", () => {
    // Many short E notes but a long, held A: A minor, not E-something.
    const notes = [...Array.from({ length: 8 }, () => ({ pitch: 64, duration: 0.1 })), { pitch: 69, duration: 4 }, { pitch: 72, duration: 2 }, { pitch: 64, duration: 1 }];
    expect(detectKey(notes)?.best.name).toBe("A minor");
    expect(detectKey([])).toBeNull();
  });

  it("gridQuantize moves toward the grid by strength", () => {
    expect(gridQuantize(1.1, 0.25, 0)).toBeCloseTo(1.1);
    expect(gridQuantize(1.1, 0.25, 1)).toBeCloseTo(1.0);
    expect(gridQuantize(1.1, 0.25, 0.5)).toBeCloseTo(1.05);
  });

  it("never merges notes that round to the same grid point", () => {
    const spans = [{ start: 1.02, end: 1.04 }, { start: 1.05, end: 1.3 }, { start: 1.06, end: 2 }];
    const q = quantizeSpans(spans, 1, 1, 0.25);
    expect(q).toHaveLength(3);
    for (let i = 1; i < q.length; i++) expect(q[i].start).toBeGreaterThan(q[i - 1].start);
    for (let i = 0; i + 1 < q.length; i++) expect(q[i].start + q[i].duration).toBeLessThanOrEqual(q[i + 1].start + 1e-9);
    for (const s of q) expect(s.duration).toBeGreaterThan(0);
  });

  it("snaps to a scale only when asked, ties downward", () => {
    expect(snapToScale(61, { tonic: 0, mode: "major" })).toBe(60);
    expect(snapToScale(64, { tonic: 0, mode: "major" })).toBe(64);
    expect(snapToScale(66, { tonic: 0, mode: "major" })).toBe(65);
    const detuned = sing(abc(), 48000, { snapScale: "key" });
    expect(detuned.notes.map((n) => n.pitch)).toEqual(PITCHES);
  });
});

describe("performance", () => {
  it("transcribes 10 s at 48 kHz quickly enough for a phone", () => {
    const pcm = renderSinger(notesFromBeats([...PITCHES, ...PITCHES], [...STARTS, ...STARTS.map((s) => s + 8)], [...LENGTHS, ...LENGTHS], BPM), { seed: 2, sampleRate: 48000, tailSeconds: 2 });
    const seconds = pcm.length / 48000;
    expect(seconds).toBeGreaterThan(9.5);
    const started = performance.now();
    const result = sing(pcm, 48000);
    const elapsed = performance.now() - started;
    console.log(`sing: ${seconds.toFixed(1)} s of audio transcribed in ${elapsed.toFixed(0)} ms, ${result.notes.length} notes`);
    expect(result.notes).toHaveLength(14);
    expect(elapsed).toBeLessThan(6000);
  });
});
