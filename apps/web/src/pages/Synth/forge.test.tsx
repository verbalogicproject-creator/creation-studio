/// <reference types="node" />
// The Forge: the window maths (ms from the tempo, fractions, nudges, seeded random with Back), the onset detector on a synthetic click train, the window's
// fades, the grab request, the chunk strip, what a chunk becomes (a new track in one envelope, a track's sample, a Sound, a pad), and the view as markup.
// Nothing spends and no real take is needed: a generated WAV stands in for the processed take.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Sound, applyEnvelope, type Command } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  DIVISIONS, backPick, displayPeaks, wavePath, chunkData, chunkSoundDraft, chunkTitle, clampStart, detectOnsets, fractions, freshPicks, grabBody, newTrackCommands, nearestOnset, nudgeKey, padCommand, randomPick, replaceSampleCommand, rootLine, seededUnit, startFromMs, windowLabel, windowMs, windowSeconds, windowSlice, type Chunk,
} from "./forge.ts";
import { createForge, decode, type ForgeDeps } from "./forgeStore.ts";
import { ForgeContent } from "./parts/ForgeView.tsx";
import { midiName } from "./sounds.ts";
import { createSynthStore } from "./store.ts";
import { padsOf } from "./drumkit.ts";
import { psyTemplate } from "./template.ts";

const t = psyTemplate();
let n = 0;
const apply = (song: Parameters<typeof applyEnvelope>[0], ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `forge-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });

/** A mono 16-bit PCM WAV of samples. */
function wav(samples: Float32Array, rate = 48000): Uint8Array {
  const data = new Uint8Array(samples.length * 2);
  const dv = new DataView(data.buffer);
  samples.forEach((v, i) => dv.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, v)) * 32767), true));
  const head = new Uint8Array(44);
  const h = new DataView(head.buffer);
  const tag = (o: number, s: string) => [...s].forEach((c, i) => (head[o + i] = c.charCodeAt(0)));
  tag(0, "RIFF"); h.setUint32(4, 36 + data.length, true); tag(8, "WAVE"); tag(12, "fmt "); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); tag(36, "data"); h.setUint32(40, data.length, true);
  const out = new Uint8Array(44 + data.length);
  out.set(head); out.set(data, 44);
  return out;
}
const sine = (seconds: number, hz = 440, rate = 48000) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => 0.6 * Math.sin((2 * Math.PI * hz * i) / rate));
/** Short noisy clicks every `every` seconds. */
function clicks(seconds: number, every: number, rate = 48000): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  let seed = 7;
  for (let t0 = 0.1; t0 < seconds - 0.05; t0 += every) for (let k = 0; k < rate * 0.01; k++) out[Math.round(t0 * rate) + k] = (((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1) * 0.9 * (1 - k / (rate * 0.01));
  return out;
}

describe("the window", () => {
  it("is exactly 15000 / BPM ms for a 1/16, twice that for a 1/8, half for a 1/32", () => {
    expect(windowMs(145)).toBeCloseTo(15000 / 145, 9);
    expect(windowMs(120)).toBe(125);
    expect(windowMs(120, "1/8")).toBe(250);
    expect(windowMs(120, "1/32")).toBe(62.5);
    expect(windowSeconds(145)).toBeCloseTo(0.10345, 4);
    expect(DIVISIONS).toEqual(["1/8", "1/16", "1/32"]);
  });
  it("is labelled with its division, its width and the tempo", () => {
    expect(windowLabel(145)).toBe("1/16 · 103 ms @ 145");
    expect(windowLabel(120, "1/8")).toBe("1/8 · 250 ms @ 120");
    expect(windowLabel(138.5)).toBe("1/16 · 108 ms @ 138.5");
  });
  it("starts inside the take, and a take shorter than the window starts at 0", () => {
    expect(clampStart(-1, 0.1, 2)).toBe(0);
    expect(clampStart(5, 0.1, 2)).toBeCloseTo(1.9, 9);
    expect(clampStart(1, 0.1, 2)).toBe(1);
    expect(clampStart(1, 0.5, 0.2)).toBe(0);
    expect(clampStart(Number.NaN, 0.1, 2)).toBe(0);
  });
  it("is fractions of the take for the trim step, held to 0..1", () => {
    expect(fractions(1, 0.5, 4)).toEqual({ start: 0.25, end: 0.375 });
    expect(fractions(9, 0.5, 4)).toEqual({ start: 0.875, end: 1 });
    expect(fractions(1, 0.5, 0)).toEqual({ start: 0, end: 1 });
  });
  it("moves 10 ms with the arrows and 1 ms with Shift, held inside the take; other keys do nothing; a typed start is in ms", () => {
    expect(nudgeKey(1, "ArrowRight", false, 0.1, 2)).toBe(1.01);
    expect(nudgeKey(1, "ArrowLeft", true, 0.1, 2)).toBe(0.999);
    expect(nudgeKey(0, "ArrowLeft", false, 0.1, 2)).toBe(0);
    expect(nudgeKey(1.9, "ArrowRight", false, 0.1, 2)).toBeCloseTo(1.9, 9);
    expect(nudgeKey(1, "a", false, 0.1, 2)).toBeUndefined();
    expect(startFromMs(2340, 0.1, 5)).toBe(2.34);
    expect(startFromMs(99999, 0.1, 5)).toBeCloseTo(4.9, 9);
  });
});

describe("Random, seeded, with a way back", () => {
  it("is the same for the same take and counter, differs by take and by counter, and is in [0, 1)", () => {
    expect(seededUnit("take-a", 0)).toBe(seededUnit("take-a", 0));
    expect(seededUnit("take-a", 0)).not.toBe(seededUnit("take-a", 1));
    expect(seededUnit("take-a", 0)).not.toBe(seededUnit("take-b", 0));
    for (let i = 0; i < 200; i++) {
      const u = seededUnit("take-x", i);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
    }
    const spread = Array.from({ length: 50 }, (_, i) => seededUnit("spread", i));
    expect(Math.max(...spread) - Math.min(...spread)).toBeGreaterThan(0.5);
  });
  it("picks a start inside the take, remembers where it came from, and Back returns there (the next Random is new)", () => {
    let picks = freshPicks();
    const a = randomPick(picks, "t1", 0.5, 0.1, 3);
    expect(a.start).toBeGreaterThanOrEqual(0);
    expect(a.start).toBeLessThanOrEqual(2.9);
    picks = a.picks;
    const b = randomPick(picks, "t1", a.start, 0.1, 3);
    expect(b.start).not.toBe(a.start);
    const back = backPick(b.picks)!;
    expect(back.start).toBe(a.start);
    const again = backPick(back.picks)!;
    expect(again.start).toBe(0.5);
    expect(backPick(again.picks)).toBeUndefined();
    const c = randomPick(back.picks, "t1", a.start, 0.1, 3);
    expect(c.start).not.toBe(b.start);
  });
});

describe("onsets and the window's audio", () => {
  it("finds the clicks of a click train, each at its own time, and nothing in silence; Snap goes to the nearest", () => {
    const rate = 48000;
    const on = detectOnsets(clicks(2, 0.25, rate), rate);
    const expected = [0.1, 0.35, 0.6, 0.85, 1.1, 1.35, 1.6, 1.85];
    expect(on).toHaveLength(expected.length);
    on.forEach((o, i) => expect(Math.abs(o - expected[i]!)).toBeLessThan(0.012));
    expect(detectOnsets(new Float32Array(rate), rate)).toEqual([]);
    expect(detectOnsets(new Float32Array(10), rate)).toEqual([]);
    expect(Math.abs(nearestOnset(on, 0.62)! - 0.6)).toBeLessThan(0.012);
    expect(nearestOnset([], 1)).toBeUndefined();
  });
  it("does not report a steady tone as a string of onsets", () => {
    expect(detectOnsets(sine(1), 48000).length).toBeLessThanOrEqual(1);
  });
  it("cuts the window with a 2 ms fade at both ends, so a loop of it does not click", () => {
    const rate = 48000;
    const ones = new Float32Array(rate).fill(1);
    const [s] = windowSlice([ones], rate, 0.5, 0.1);
    expect(s!.length).toBe(4800);
    expect(s![0]!).toBeLessThan(0.05);
    expect(s![4799]!).toBeLessThan(0.05);
    expect(s![2400]).toBe(1);
    expect(s![96]).toBeCloseTo(1, 1);
    expect(windowSlice([ones, ones], rate, 0, 0.01)).toHaveLength(2);
    expect(windowSlice([ones], rate, 10, 0.01)[0]!.every((v) => v === 0)).toBe(true);
  });
});

describe("the grab request", () => {
  it("is the recipe, then a trim to the window as fractions and a 2 ms fade, saved, titled with its parent and window, with the window recorded", () => {
    const b = grabBody({ source: "take9", takeTitle: "Glassy", recipe: [{ step: "reverse" }], start: 2.34, window: windowSeconds(145), total: 6, division: "1/16", bpm: 145 });
    expect(b.save).toBe(true);
    expect(b.source).toBe("take9");
    expect(b.recipe.slice(0, 1)).toEqual([{ step: "reverse" }]);
    const trim = b.recipe.at(-2)!;
    expect(trim.step).toBe("trim");
    expect(trim.start).toBeCloseTo(2.34 / 6, 9);
    expect(trim.end).toBeCloseTo((2.34 + 15 / 145) / 6, 9);
    expect(b.recipe.at(-1)).toEqual({ step: "fade", inMs: 2, outMs: 2 });
    expect(b.title).toBe("Glassy · 1/16 @ 2.340 s");
    expect(b.meta.chunk).toMatchObject({ start: 2.34, division: "1/16", bpm: 145, total: 6 });
    expect(b.meta.chunk.length).toBeCloseTo(15 / 145, 9);
    expect(chunkTitle("T", "1/32", 0.5)).toBe("T · 1/32 @ 0.500 s");
  });
  it("holds the window inside the take", () => {
    const b = grabBody({ source: "x", takeTitle: "T", recipe: [], start: 99, window: 0.1, total: 2, division: "1/16", bpm: 145 });
    expect(b.recipe[0]).toMatchObject({ step: "trim" });
    expect((b.recipe[0] as unknown as { end: number }).end).toBe(1);
    expect(b.meta.chunk.start).toBeCloseTo(1.9, 9);
  });
});

/** Fake server deps: the preview is a generated take, the chunk a generated tone. */
function fake(take: Float32Array = sine(2, 440), chunk: Float32Array = sine(0.1034, 440)) {
  const calls: { source: string; recipe: { step: string }[]; save: boolean; title?: string; meta?: Record<string, unknown> }[] = [];
  const deps: ForgeDeps = {
    process: async (body) => {
      calls.push(body as never);
      return body.save ? { asset: { id: `chunk${calls.filter((c) => c.save).length}`, title: body.title ?? "" }, ref: { licence: "yours" }, seconds: 0.1 } : { url: "/api/samples/preview/preview-abc.wav", seconds: 2 };
    },
    bytes: async (what) => ("url" in what ? wav(take) : wav(chunk)),
    bpm: () => 145,
  };
  return { deps, calls };
}
const source = { id: "take1", title: "Glassy sequence", duration: 2, bpm: 101.3, key: "A minor" };

describe("the Forge store", () => {
  it("previews the whole take through the recipe (free, save false), decodes it, and keeps the window inside it", async () => {
    const f = fake();
    const s = createForge(f.deps);
    s.open(source);
    s.add("reverse");
    s.add("pitch");
    await s.preview();
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toMatchObject({ source: "take1", save: false });
    expect(f.calls[0]!.recipe.map((x) => x.step)).toEqual(["reverse", "pitch"]);
    const st = s.getState();
    expect(st.status).toBe("idle");
    expect(st.decoded!.seconds).toBeCloseTo(2, 2);
    expect(st.decoded!.peaks).toHaveLength(240);
    expect(st.decoded!.rate).toBe(48000);
    s.setStart(99);
    expect(s.getState().start).toBeCloseTo(2 - 15 / 145, 3);
    s.setStartMs(1000);
    expect(s.getState().start).toBe(1);
    expect(s.nudge("ArrowRight", false)).toBe(true);
    expect(s.getState().start).toBe(1.01);
    expect(s.nudge("x", false)).toBe(false);
    s.setDivision("1/8");
    expect(s.windowLength()).toBeCloseTo(30 / 145, 9);
    s.setDivision("1/32");
    expect(s.windowLength()).toBeCloseTo(7.5 / 145, 9);
  });
  it("says so when the preview fails, and when there is nothing to grab yet", async () => {
    const s = createForge({ ...fake().deps, process: async () => { throw new Error("The studio server did not answer."); } });
    s.open(source);
    await s.preview();
    expect(s.getState()).toMatchObject({ status: "error", message: "The studio server did not answer." });
    const g = createForge(fake().deps);
    g.open(source);
    expect(await g.grab()).toBeUndefined();
    expect(g.getState().notice).toMatch(/Preview the take first/);
  });
  it("Random and Back, and Snap to onset, move the start", async () => {
    const rate = 48000;
    const f = fake(clicks(3, 0.25, rate));
    const s = createForge(f.deps);
    s.open(source);
    await s.preview();
    const a = s.getState().start;
    s.random();
    const b = s.getState().start;
    expect(b).not.toBe(a);
    s.random();
    s.back();
    expect(s.getState().start).toBe(b);
    s.back();
    expect(s.getState().start).toBe(a);
    s.setStart(0.62);
    s.snap();
    expect(Math.abs(s.getState().start - 0.6)).toBeLessThan(0.012);
    const quiet = createForge(fake(new Float32Array(rate)).deps);
    quiet.open(source);
    await quiet.preview();
    quiet.snap();
    expect(quiet.getState().notice).toMatch(/No clear transient/);
  });
  it("Grab posts the recipe plus the trim to the window, reads the chunk back, finds its root, and adds it to the strip (grab many)", async () => {
    const f = fake();
    const s = createForge(f.deps);
    s.open(source);
    s.add("reverse");
    await s.preview();
    s.setStartMs(1000);
    const c1 = (await s.grab())!;
    const saved = f.calls.filter((c) => c.save);
    expect(saved).toHaveLength(1);
    expect(saved[0]!.recipe.map((x) => x.step)).toEqual(["reverse", "trim", "fade"]);
    expect(saved[0]!.title).toBe("Glassy sequence · 1/16 @ 1.000 s");
    expect(c1).toMatchObject({ n: 1, name: "Chunk 1", parent: "take1", division: "1/16", licence: "yours" });
    expect(c1.root.midi).toBe(69); // a 440 Hz tone
    expect(c1.root.pitched).toBe(true);
    s.setStartMs(500);
    const c2 = (await s.grab())!;
    expect(c2.name).toBe("Chunk 2");
    expect(s.getState().chunks.map((c) => c.asset.id)).toEqual(["chunk1", "chunk2"]);
    expect(s.getState().status).toBe("idle");
  });
  it("marks a chunk with no pitch as unpitched (its root is a guess)", async () => {
    const s = createForge(fake(sine(2), clicks(0.1, 0.5)).deps);
    s.open(source);
    await s.preview();
    const c = (await s.grab())!;
    expect(c.root.pitched).toBe(false);
    expect(rootLine(c, midiName)).toBe("unpitched");
    expect(rootLine({ root: { midi: 45, confidence: 0.83, pitched: true } }, midiName)).toBe("A2 · 83 % sure");
  });
  it("decodes a WAV into samples, a waveform and onsets", () => {
    const d = decode(wav(clicks(1, 0.25)));
    expect(d.seconds).toBeCloseTo(1, 2);
    expect(d.onsets.length).toBeGreaterThan(2);
    expect(Math.max(...d.peaks)).toBeGreaterThan(0.5);
  });
});

const chunk = (over: Partial<Chunk> = {}): Chunk => ({ n: 1, name: "Chunk 1", asset: { id: "chunk1", title: "Glassy · 1/16 @ 1.000 s" }, parent: "take1", start: 1, length: 15 / 145, division: "1/16", recipe: [{ step: "reverse" }, { step: "trim", start: 0.5, end: 0.55 }, { step: "fade", inMs: 2, outMs: 2 }], root: { midi: 57, confidence: 0.8, pitched: true }, licence: "yours", ...over });

describe("what a chunk becomes", () => {
  it("New Sample Synth track is ONE envelope: a channel with the chunk as its sample (root, recipe, source), sync and hold, an EQ, sends off, and a one-bar pattern of sixteenths on the root note in a lane of its own; undo takes it all back", () => {
    const s = createSynthStore(t);
    const before = s.getState().song;
    expect(s.getState().edit("Forge", newTrackCommands(before, chunk()))).toBe(true);
    const st = s.getState();
    expect(st.undoStack).toHaveLength(1);
    const ch = st.song.channels.find((c) => c.id === "forge1")!;
    const node = ch.instrument!.nodes[0]!;
    expect(node.module.id).toBe("samplesynth");
    expect(node.state.params).toEqual({ sync: 1, hold: 0.025 });
    expect(node.state.data).toMatchObject({ sample: { id: "chunk1", provider: "magic", parentAsset: "take1" }, root: 57, rootConfidence: 0.8, pitched: true, loop: "off", source: { asset: { id: "take1" }, start: 1 } });
    expect((node.state.data.recipe as { step: string }[]).map((x) => x.step)).toEqual(["reverse", "trim", "fade"]);
    expect(ch.inserts.nodes.map((x) => x.module.id)).toEqual(["eq3"]);
    expect(ch.sends.length).toBe(before.buses.length);
    expect(ch.sends.every((x) => x.on === false)).toBe(true);
    const pat = st.song.patterns.find((p) => p.id === "forge1")!;
    expect(pat.kind).toBe("midi");
    const notes = (pat as { notes: Record<string, { pitch: number; start: number; duration: number }[]> }).notes.forge1!;
    expect(notes).toHaveLength(16);
    expect(notes.every((x) => x.pitch === 57 && x.duration === 0.25)).toBe(true);
    expect(notes.map((x) => x.start)).toEqual(Array.from({ length: 16 }, (_, i) => i * 0.25));
    expect(st.song.lanes.find((l) => l.id === "F1")!.blocks).toMatchObject([{ pattern: "forge1", start: 0 }]);
    st.undo();
    expect(JSON.stringify(s.getState().song.channels)).toBe(JSON.stringify(before.channels));
    expect(s.getState().song.patterns.some((p) => p.id === "forge1")).toBe(false);
  });
  it("a second chunk gets its own ids; the Sample Synth data validates as SampleSynthData", () => {
    const s = createSynthStore(t);
    s.getState().edit("a", newTrackCommands(s.getState().song, chunk()));
    expect(s.getState().edit("b", newTrackCommands(s.getState().song, chunk({ n: 2, name: "Chunk 2" })))).toBe(true);
    expect(s.getState().song.channels.map((c) => c.id)).toEqual(expect.arrayContaining(["forge1", "forge2"]));
    expect(chunkData(chunk()).root).toBe(57);
    expect(chunkData(chunk({ root: { midi: 500, confidence: 0, pitched: false } })).root).toBe(127);
  });
  it("Replace this track's sample changes the sample and keeps the sound: ONE command; it needs a Sample Synth track", () => {
    const s = createSynthStore(t);
    s.getState().edit("a", newTrackCommands(s.getState().song, chunk()));
    s.getState().setInstrumentParam("forge1", "sustain", 0.4);
    const cmd = replaceSampleCommand(s.getState().song, "forge1", chunk({ asset: { id: "chunk2", title: "x" }, n: 2, root: { midi: 40, confidence: 0.5, pitched: true } }))!;
    const before = s.getState().undoStack.length;
    s.getState().edit("Replace", [cmd]);
    const node = s.getState().song.channels.find((c) => c.id === "forge1")!.instrument!.nodes[0]!;
    expect(node.state.data).toMatchObject({ sample: { id: "chunk2" }, root: 40 });
    expect(node.state.params).toMatchObject({ sync: 1, hold: 0.025, sustain: 0.4 });
    expect(s.getState().undoStack).toHaveLength(before + 1);
    expect(replaceSampleCommand(t, "bass", chunk())).toBeUndefined();
    expect(replaceSampleCommand(t, "nope", chunk())).toBeUndefined();
  });
  it("Add to the Drum Kit pad N puts the chunk on the pad with its recipe and parent: ONE command", () => {
    const cmd = padCommand(t, "drums", 3, chunk())!;
    const r = apply(t, cmd);
    const pad = padsOf(r.song, "drums")[2]!;
    expect(pad.asset).toMatchObject({ id: "chunk1", provider: "magic", parentAsset: "take1", licence: "yours" });
    expect(pad.recipe).toHaveLength(3);
    expect(pad.name).toBe("Closed hat"); // the pad keeps its name
    expect(r.changes).toHaveLength(1);
  });
  it("Save as Sound is a Sample Synth Sound with the chunk's data and the forge's sync and hold", () => {
    const d = chunkSoundDraft(chunk());
    const s = Sound.parse({ ...d, id: "user-x", origin: "user", created: "now" });
    expect(s).toMatchObject({ name: "Chunk 1", module: { id: "samplesynth" }, params: { sync: 1, hold: 0.025 }, tags: ["forge", "chunk"], licence: "yours" });
    expect(s.data).toMatchObject({ sample: { id: "chunk1" }, root: 57, source: { start: 1 } });
    expect(s.description).toMatch(/cut from take1 \(1\/16 @ 1\.000 s\)/);
  });
});

describe("the Forge as markup", () => {
  const html = (seed: Parameters<typeof createForge>[1]) => renderToStaticMarkup(<ForgeContent store={createForge(fake().deps, seed)} />);
  const tag = (m: string, ctl: string) => {
    const at = m.indexOf(`data-ctl="${ctl}"`);
    if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
    return m.slice(m.lastIndexOf("<", at), m.indexOf(">", at) + 1);
  };
  const decoded = { channels: [sine(2)], rate: 48000, seconds: 2, peaks: Array.from({ length: 240 }, (_, i) => (i % 10) / 10), onsets: [0.5] };
  it("shows the source take, the recipe with its add keys, and Preview; nothing to grab until the take is previewed", () => {
    const m = html({ source, recipe: [{ step: "reverse" }, { step: "pitch", semitones: 7 }] });
    expect(m).toContain("Glassy sequence");
    expect(m).toMatch(/data-ctl="forge.source.measured"[^>]*>Measured: 101\.3 BPM · A minor\. The window follows the SONG&#x27;s tempo, 145 BPM\./);
    expect(tag(m, "forge.source.audio")).toContain("<audio");
    expect(m).toContain("1. Reverse");
    expect(m).toContain("2. Pitch +7 st");
    for (const k of ["pitch", "stretch", "reverse", "fade", "filter", "normalize", "fx"]) expect(m).toContain(`data-ctl="forge.add.${k}"`);
    expect(m).not.toContain('data-ctl="forge.add.trim"');
    expect(m).toContain('data-ctl="forge.step.2.semitones"');
    expect(tag(m, "forge.up.1")).toContain("disabled");
    expect(m).toMatch(/data-ctl="forge.preview"[^>]*><span class="cs-key__label">Preview the take/);
    expect(m).not.toContain("forge.grab");
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("after the preview: the waveform with the window (its label, size keys, Start field, nudges, hold to hear, Random, Back, Snap) and Grab", () => {
    const m = html({ source, decoded, start: 0.5 });
    expect(tag(m, "forge.wave")).toContain('role="slider"');
    expect(tag(m, "forge.wave")).toContain('aria-valuetext="Window starts at 500 ms"');
    expect(tag(m, "forge.window")).toMatch(/left:25%/);
    expect(m).toMatch(/data-ctl="forge.label"[^>]*>1\/16 · 103 ms @ 145/);
    expect(tag(m, "forge.div.1-16")).toContain('aria-pressed="true"');
    expect(tag(m, "forge.div.1-8")).toContain('aria-pressed="false"');
    expect(tag(m, "forge.start")).toContain('value="500"');
    for (const k of ["nudge.m10", "nudge.m1", "nudge.p1", "nudge.p10", "hear", "random", "snap", "grab"]) expect(m).toContain(`data-ctl="forge.${k}"`);
    expect(tag(m, "forge.back")).toContain("disabled");
    expect(m).toMatch(/data-ctl="forge.preview"[^>]*><span class="cs-key__label">Preview again/);
  });
  it("the chunk strip: name, play, root with its confidence or unpitched, size, and the four things a chunk becomes", () => {
    const m = html({ source, decoded, chunks: [chunk(), chunk({ n: 2, name: "Chunk 2", root: { midi: 60, confidence: 0.1, pitched: false } })] });
    expect(m).toContain('data-ctl="forge.chunks"');
    expect(m).toMatch(/data-ctl="forge.chunk.1.root"[^>]*>A3 · 80 % sure/);
    expect(m).toMatch(/data-ctl="forge.chunk.2.root"[^>]*>unpitched/);
    expect(m).toContain("1/16 · 103 ms");
    for (const id of [1, 2]) for (const k of ["play", "track", "sound"]) expect(tag(m, `forge.chunk.${id}.${k}`)).toContain("<button");
    expect(m).toContain("New Sample Synth track");
    expect(m).not.toContain("Replace this track");
    // A Drum Kit in the song offers its pads.
    expect(tag(m, "forge.chunk.1.pad")).toContain("<select");
    expect(m).toContain("Add to the Drum Kit pad 1");
  });
  it("a failure shows as an alert", () => {
    const m = html({ source, status: "error", message: "The preview could not be read. Preview again." });
    expect(tag(m, "forge.error")).toContain('role="alert"');
    expect(m).toContain("Preview again.");
  });
});

describe("the waveform draws once the peaks exist, and says what it is doing until then", () => {
  const tag = (m: string, ctl: string) => {
    const at = m.indexOf(`data-ctl="${ctl}"`);
    if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
    return m.slice(m.lastIndexOf("<", at), m.indexOf(">", at) + 1);
  };
  const html2 = (seed: Parameters<typeof createForge>[1]) => renderToStaticMarkup(<ForgeContent store={createForge(fake().deps, seed)} />);
  const dec = { channels: [sine(1)], rate: 48000, seconds: 1, peaks: Array.from({ length: 240 }, (_, i) => 0.1 + (i % 7) / 100), onsets: [] };
  const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "synth.css"), "utf8");
  it("scales a quiet take so its shape shows, keeps a hairline for a flat one, and calls a silent take silent", () => {
    const quiet = displayPeaks([0.01, 0.02, 0.005]);
    expect(Math.max(...quiet.peaks)).toBe(1);
    expect(quiet.silent).toBe(false);
    const flat = displayPeaks([0, 0, 0]);
    expect(flat.silent).toBe(true);
    expect(flat.peaks.every((p) => p === 0.02)).toBe(true);
    expect(displayPeaks([]).silent).toBe(true);
    expect(wavePath([0, 1])).toBe("M0,30.00 V30.00 M1,0.00 V60.00");
  });
  it("draws a stroked path of one stroke per peak inside a box that has a size (the box was empty when nothing styled it)", () => {
    const m = html2({ source, decoded: dec });
    const d = /data-ctl="forge.waveform"[^>]*>\s*<path d="([^"]+)" stroke="var\(--cs-alu\)"/.exec(m);
    expect(d).not.toBeNull();
    expect(d![1]!.match(/M/g)).toHaveLength(240);
    expect(m).not.toContain("forge.silent");
    const flat = (s: string) => s.replace(/\s+/g, " ").replace(/\s*([{}:;,])\s*/g, "$1");
    const sheet = flat(css);
    expect(sheet).toMatch(/\.cs-forge__wave\{[^}]*height:\d+px/);
    expect(sheet).toMatch(/\.cs-forge__svg\{[^}]*width:100%;height:100%/);
    expect(sheet).toMatch(/\.cs-forge__win\{[^}]*position:absolute/);
  });
  it("says a silent take is silent", () => {
    expect(html2({ source, decoded: { ...dec, peaks: Array(240).fill(0) } })).toContain("This take is silent.");
  });
  it("shows 'Preparing the take' with the step and a progress bar while it is made, and nothing of the sort once there is a waveform", () => {
    const m = html2({ source, status: "working", progress: { step: 2, of: 3, text: "Fetching the processed take" } });
    expect(m).toMatch(/data-ctl="forge.preparing"[^>]*role="status"/);
    expect(m).toContain("Preparing the take… (step 2 of 3) Fetching the processed take.");
    expect(tag(m, "forge.progress")).toContain('value="2"');
    expect(tag(m, "forge.progress")).toContain('max="3"');
    expect(m).not.toContain("forge.wave");
    expect(html2({ source, status: "working", decoded: dec, progress: { step: 3, of: 3, text: "x" } })).not.toContain("forge.preparing");
  });
  it("walks the three steps in order while the preview is made, then clears them", async () => {
    const seen: string[] = [];
    const f = fake();
    const s = createForge(f.deps);
    s.subscribe((st) => st.progress !== undefined && seen.push(`${st.progress.step}/${st.progress.of}`));
    s.open(source);
    await s.preview();
    expect([...new Set(seen)]).toEqual(["1/3", "2/3", "3/3"]);
    expect(s.getState().progress).toBeUndefined();
    expect(s.getState().decoded).toBeDefined();
    const failing = createForge({ ...f.deps, bytes: async () => undefined });
    failing.open(source);
    await failing.preview();
    expect(failing.getState().progress).toBeUndefined();
    expect(failing.getState().status).toBe("error");
  });
  it("the source player reads the length from the file (metadata), so it does not sit at 0:00", () => {
    expect(tag(html2({ source }), "forge.source.audio")).toContain('preload="metadata"');
  });
});
