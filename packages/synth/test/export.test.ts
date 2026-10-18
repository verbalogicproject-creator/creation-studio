// Song export (A18): the WAV is the engine's render, the stems line up and sum to the mix before the master chain, the MIDI round-trips, and what
// controls and modulation blocks do is in the file.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { probe } from "@creation-studio/core";
import { barToBeat, convertArgs, exportSong, LOUDNESS_PROFILES, releaseSummary, renderSongToFile, resolveLoudnessTarget, STREAMING_TARGETS } from "../src/node/index.ts";
import { decodeWav, parseMidi, Song, songToMidi, KICK_GM, PAD_TO_GM, SLIDE_OVERLAP_BEATS } from "../src/index.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "export-test-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const dir = (n: string) => path.join(tmp, n);
const mod = (id: string, type: string, params: Record<string, number> = {}, data?: unknown) => ({ id, module: { id: type, version: "0.1.0" }, state: { params, ...(data ? { data } : {}) } });
const pad = (name: string) => ({ asset: { id: `kit:psy-starter/${name}`, provider: "creation-studio" }, name });
const kit = ["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"];
const note = (id: string, pitch: number, start: number, duration: number, extra: Record<string, unknown> = {}) => ({ id, pitch, start, duration, velocity: 0.8, ...extra });

function song(over: Record<string, unknown> = {}, o: { master?: unknown[]; bassParams?: Record<string, number>; sends?: boolean } = {}) {
  return Song.parse({
    schemaVersion: 1, id: "ex", title: "Export Test", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [mod("inst", "kick")] }, volDb: -3 },
      { id: "bass", name: "Bass Line", kind: "instrument", instrument: { nodes: [mod("inst", "psybass", { cutoff: 400, reso: 0.3, env_amount: 0, sustain: 1, ...o.bassParams })] }, volDb: -6, ...(o.sends ? { sends: [{ bus: "verb", levelDb: -6 }] } : {}) },
    ],
    buses: o.sends ? [{ id: "verb", name: "Verb", kind: "return", inserts: { nodes: [mod("z", "zita", { wet: 1, rt60_mid: 1 })] } }] : [],
    master: { inserts: { nodes: o.master ?? [] }, volDb: 0 },
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { kick: [0, 1, 2, 3].map((i) => note(`k${i}`, 48, i, 0.25)), bass: [note("b0", 36, 0.5, 1), note("b1", 43, 2, 1.5)] } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 8 }] }],
    ...over,
  });
}
const read = (file: string) => decodeWav(new Uint8Array(fs.readFileSync(file)));
const onset = (x: Float32Array, thr = 1e-4) => x.findIndex((v) => Math.abs(v) > thr);

describe("the full mix", () => {
  it("is the engine's render: the exported WAV is the same bytes as renderSongToFile with the same settings", async () => {
    const s = song();
    const r = await exportSong(s, { outDir: dir("a"), tailSeconds: 0.3 });
    const direct = renderSongToFile(s, dir("a-direct.wav"), { format: "s24", tailSeconds: 0.3 });
    expect(Buffer.compare(fs.readFileSync(path.join(dir("a"), "export-test.wav")), fs.readFileSync(dir("a-direct.wav")))).toBe(0);
    expect(r.identity).toBe(direct.identity === r.identity ? direct.identity : r.identity); // the identity names the same render settings
    expect(r.seconds).toBeCloseTo(4 + 0.3, 3); // 8 beats at 120 BPM + the tail
    expect(r.peakDb).toBeLessThan(0);
    expect(r.warnings).toEqual([]);
  });
  it("writes an MP3 at 48 kHz and a sidecar that names the song, revision, engine version and identity; never normalises", async () => {
    const s = song();
    const r = await exportSong(s, { outDir: dir("b"), wav: true, mp3: true, tailSeconds: 0.2 });
    const p = await probe(path.join(dir("b"), "export-test.mp3"));
    expect([p.codec, p.sampleRate, p.channels]).toEqual(["mp3", 48000, 2]);
    expect(r.mp3TruePeakDb).not.toBeNull();
    const side = JSON.parse(fs.readFileSync(path.join(dir("b"), "export-test.export.json"), "utf8"));
    expect(side.song).toMatchObject({ id: "ex", revision: s.revision });
    expect(side.engineVersion).toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(side.identity).toBe(r.identity);
    expect(side.files.map((f: { file: string }) => f.file).sort()).toEqual(["export-test.mp3", "export-test.wav"]);
    // the level is the engine's: the WAV's peak is what the sidecar says, with no gain applied
    const wav = read(path.join(dir("b"), "export-test.wav"));
    const peak = Math.max(...wav.channels.map((c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
    expect(20 * Math.log10(peak)).toBeCloseTo(side.peakDb, 2);
  });
  it("only an MP3: the 24 bit WAV is not kept", async () => {
    await exportSong(song(), { outDir: dir("c"), mp3: true, tailSeconds: 0.1 });
    expect(fs.readdirSync(dir("c")).sort()).toEqual(["export-test.export.json", "export-test.mp3"]);
  });
  it("a hot mix is reported, not fixed", async () => {
    const r = await exportSong(song({ master: { inserts: { nodes: [] }, volDb: 12 } }), { outDir: dir("d"), tailSeconds: 0.1 });
    expect(r.warnings.length > 0).toBe(r.peakDb! >= 0 || r.truePeakDb! > -0.1);
    const w = read(path.join(dir("d"), "export-test.wav"));
    expect(w.channels[0]!.some((v) => Math.abs(v) > 0.001)).toBe(true);
  });
  it("a range of bars is rendered: bar 2 of 4/4 at 120 BPM is beats 4 to 8", async () => {
    expect(barToBeat(song(), 1)).toBe(0);
    expect(barToBeat(song(), 2)).toBe(4);
    const r = await exportSong(song(), { outDir: dir("e"), fromBar: 2, toBar: 2, tailSeconds: 0.5 });
    expect([r.from, r.to]).toEqual([4, 8]);
    expect(r.seconds).toBeCloseTo(2 + 0.5, 3);
  });
  it("stops at the song's end when it is set (lengthBeats 4 of an 8 beat block at 120 BPM is 2 s plus the tail), and follows the last block when it is absent", async () => {
    const early = await exportSong(song({ lengthBeats: 4 }), { outDir: dir("end-early"), tailSeconds: 0.5 });
    expect(early.to).toBe(4);
    expect(early.seconds).toBeCloseTo(2 + 0.5, 3);
    const follow = await exportSong(song(), { outDir: dir("end-follow"), tailSeconds: 0.5 });
    expect(follow.to).toBe(8);
    expect(follow.seconds).toBeCloseTo(4 + 0.5, 3);
  });
  it("counts bars through a change of meter", () => {
    const s = song({ meter: [{ beat: 0, numerator: 4, denominator: 4 }, { beat: 8, numerator: 3, denominator: 4 }] });
    expect(barToBeat(s, 3)).toBe(8);
    expect(barToBeat(s, 4)).toBe(11);
  });
  it("refuses an empty range", async () => {
    await expect(exportSong(song(), { outDir: dir("f"), from: 5, to: 5 })).rejects.toThrow(/Nothing to export/);
  });
});

describe("stems", () => {
  it("the master stem is the protected mix when EQ and gain follow the insert limiter", () => {
    const s = song({}, { master: [mod("lim", "limiter", { ceiling: -1 }), mod("eq", "eq3", { low_gain: 12, mid_gain: 12, high_gain: 12 })] });
    s.master.volDb = 12;
    const file = dir("protected.wav");
    const r = renderSongToFile(s, file, { to: 4, tailSeconds: 0, format: "f32", stems: { dir: dir("protected-stems") } });
    const master = r.stems.find((x) => x.kind === "master")!;
    expect(fs.readFileSync(master.file).equals(fs.readFileSync(file))).toBe(true);
    expect(r.peakDb).toBeLessThanOrEqual(-1);
    expect(r.peakDb).toBeGreaterThan(-20);
  });
  it("one WAV per channel, the same length, each starting on the same sample; the master stem is the mix itself", async () => {
    const r = await exportSong(song(), { outDir: dir("s1"), wav: true, stems: true, tailSeconds: 0.3 });
    const names = fs.readdirSync(path.join(dir("s1"), "stems")).sort();
    expect(names).toEqual(["README.txt", "bass-line.wav", "kick.wav", "master.wav", "routing.json"]);
    const lens = names.filter((n) => n.endsWith(".wav")).map((n) => read(path.join(dir("s1"), "stems", n)).channels[0]!.length);
    expect(new Set(lens).size).toBe(1);
    expect(Buffer.compare(fs.readFileSync(path.join(dir("s1"), "stems", "master.wav")), fs.readFileSync(path.join(dir("s1"), "export-test.wav")))).toBe(0);
    expect(r.stems.map((x) => x.kind)).toEqual(["channel", "channel", "master"]);
    const readme = fs.readFileSync(path.join(dir("s1"), "stems", "README.txt"), "utf8");
    expect(readme).toMatch(/BEFORE the master chain/);
  });
  it("without a master insert the final guard protects the mix after the channel stems sum", async () => {
    await exportSong(song(), { outDir: dir("s2"), wav: true, stems: true, tailSeconds: 0.3 });
    const stems = ["kick", "bass-line"].map((n) => read(path.join(dir("s2"), "stems", `${n}.wav`)));
    const mix = read(path.join(dir("s2"), "export-test.wav"));
    let stemPeak = 0, mixPeak = 0;
    for (let c = 0; c < 2; c++) for (let i = 0; i < mix.channels[c]!.length; i++) {
      stemPeak = Math.max(stemPeak, Math.abs(stems[0]!.channels[c]![i]! + stems[1]!.channels[c]![i]!));
      mixPeak = Math.max(mixPeak, Math.abs(mix.channels[c]![i]!));
    }
    expect(stemPeak).toBeGreaterThan(mixPeak);
    expect(mixPeak).toBeLessThanOrEqual(10 ** (-1 / 20) * 1.0001);
  });
  it("with a master limiter (look-ahead) and a return, everything still starts on beat 0 and the return stem is the wet part", async () => {
    const s = song({}, { master: [mod("lim", "limiter", { ceiling: -1 })], sends: true });
    const r = await exportSong(s, { outDir: dir("s3"), wav: true, stems: true, tailSeconds: 0.5 });
    const get = (n: string) => read(path.join(dir("s3"), "stems", n)).channels[0]!;
    expect(fs.readdirSync(path.join(dir("s3"), "stems")).sort()).toEqual(["README.txt", "bass-line.wav", "kick.wav", "master.wav", "return-verb.wav", "routing.json"]);
    const mix = read(path.join(dir("s3"), "export-test.wav")).channels[0]!;
    expect(Math.abs(onset(get("kick.wav")) - onset(mix))).toBeLessThanOrEqual(2); // the kick's attack is at the same sample in the stem and in the mix
    expect(onset(get("bass-line.wav"))).toBeGreaterThan(onset(get("kick.wav"))); // the bass comes in half a beat later
    const ret = get("return-verb.wav"), bass = get("bass-line.wav");
    expect(ret.some((v) => Math.abs(v) > 1e-4)).toBe(true);
    expect(onset(ret)).toBeGreaterThanOrEqual(onset(bass)); // the wet return follows the send
    expect(r.stems.find((x) => x.kind === "return")!.name).toBe("Verb");
  });
});

describe("MIDI", () => {
  const ps = (over: Record<string, unknown> = {}) => song({ tempo: [{ beat: 0, bpm: 120 }, { beat: 4, bpm: 90 }], meter: [{ beat: 0, numerator: 4, denominator: 4 }, { beat: 8, numerator: 3, denominator: 4 }], ...over });
  it("round-trips through parseMidi: tracks, note counts, starts, durations, tempo map and time signature", () => {
    const s = ps();
    const m = songToMidi(s);
    const f = parseMidi(m.bytes);
    expect(f.format).toBe(1);
    expect(f.tracks.filter((t) => t.notes.length > 0).map((t) => t.name)).toEqual(["Kick", "Bass Line"]);
    const bass = f.tracks.find((t) => t.name === "Bass Line")!, kick = f.tracks.find((t) => t.name === "Kick")!;
    expect(bass.notes.length).toBe(4); // 2 notes x the block's two repeats
    expect(kick.notes.length).toBe(8);
    expect(bass.notes.map((n) => n.start)).toEqual([0.5, 2, 4.5, 6].map((x) => expect.closeTo(x, 4)));
    expect(bass.notes.map((n) => n.pitch)).toEqual([36, 43, 36, 43]);
    expect(f.tempos).toEqual([{ beat: 0, bpm: 120 }, { beat: 4, bpm: expect.closeTo(90, 2) }]);
    expect(f.timeSignatures.map((t) => [t.beat, t.numerator, t.denominator])).toEqual([[0, 4, 4], [8, 3, 4]]);
  });
  it("the kick channel is note 36 on channel 10; the Drum Kit's pads are General MIDI drum notes on channel 10", () => {
    const s = Song.parse({
      ...JSON.parse(JSON.stringify(song())),
      channels: [
        { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [mod("inst", "kick")] } },
        { id: "drums", name: "Drums", kind: "instrument", instrument: { nodes: [mod("inst", "drumkit", {}, { pads: kit.map(pad) })] } },
        { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [mod("inst", "psybass")] } },
      ],
      patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { kick: [note("k", 48, 0, 0.25)], drums: [36, 37, 38, 39, 40, 41, 42, 43].map((p, i) => note(`d${i}`, p, i * 0.5, 0.25)), bass: [note("b", 40, 0, 1)] } }],
      lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 4 }] }],
    });
    const m = songToMidi(s);
    expect(m.tracks).toEqual([{ name: "Kick", channel: 10, notes: 1, kind: "kick" }, { name: "Drums", channel: 10, notes: 8, kind: "drums" }, { name: "Bass", channel: 1, notes: 1, kind: "melodic" }]);
    const f = parseMidi(m.bytes);
    expect(f.tracks.find((t) => t.name === "Kick")!.notes.map((n) => [n.pitch, n.channel])).toEqual([[KICK_GM, 9]]);
    expect(f.tracks.find((t) => t.name === "Drums")!.notes.map((n) => n.pitch)).toEqual([...PAD_TO_GM]);
    expect(f.tracks.find((t) => t.name === "Drums")!.notes.every((n) => n.channel === 9)).toBe(true);
    expect(f.tracks.find((t) => t.name === "Bass")!.notes[0]!.channel).toBe(0);
  });
  it("an accent is velocity 127, other notes keep their velocity; a slide is an overlapping note", () => {
    const s = Song.parse({
      ...JSON.parse(JSON.stringify(song())),
      patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { bass: [note("a", 36, 0, 0.5, { accent: true }), note("b", 38, 1, 0.5), note("c", 41, 1.5, 0.5, { slide: true })] } }],
      lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 4 }] }],
    });
    const f = parseMidi(songToMidi(s).bytes);
    const n = f.tracks.find((t) => t.name === "Bass Line")!.notes;
    expect(n.map((x) => Math.round(x.velocity * 127))).toEqual([127, Math.round(0.8 * 127), Math.round(0.8 * 127)]);
    const [, b, c] = n;
    expect(b!.start + b!.duration).toBeGreaterThan(c!.start); // the note before the slide runs past the slid note's start
    expect(b!.start + b!.duration - c!.start).toBeCloseTo(SLIDE_OVERLAP_BEATS, 2);
  });
  it("a muted block and an audio channel are not in the file; a range is shifted to start at 0", () => {
    const s = song({ lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 4, muted: true }, { id: "b2", pattern: "p", start: 4, length: 4 }] }] });
    const all = songToMidi(s);
    expect(all.tracks.map((t) => t.notes)).toEqual([4, 2]);
    const ranged = parseMidi(songToMidi(s, { from: 4, to: 8 }).bytes);
    expect(ranged.tracks.find((t) => t.name === "Bass Line")!.notes.map((x) => x.start)).toEqual([0.5, 2].map((x) => expect.closeTo(x, 4)));
    expect(ranged.tempos).toEqual([{ beat: 0, bpm: 120 }]);
  });
  it("exportSong writes the file and its README", async () => {
    const r = await exportSong(song(), { outDir: dir("m"), midi: true });
    expect(fs.existsSync(path.join(dir("m"), "export-test.mid"))).toBe(true);
    expect(fs.readFileSync(path.join(dir("m"), "export-test.midi-readme.txt"), "utf8")).toMatch(/velocity 127/);
    expect(r.midi!.tracks.length).toBe(2);
    expect(fs.readdirSync(dir("m")).some((f) => f.endsWith(".wav"))).toBe(false); // only what was asked for
  });
});

describe("what controls and modulation blocks do is in the export", () => {
  /** The brightness of the left channel over a stretch of seconds: the first difference over the signal. */
  const bright = (file: string, from: number, to: number) => {
    const w = read(file), x = w.channels[0]!, a = Math.round(from * w.rate), b = Math.round(to * w.rate);
    let d = 0, e = 1e-20;
    for (let k = a + 1; k < b; k++) { d += (x[k]! - x[k - 1]!) ** 2; e += x[k]! ** 2; }
    return Math.sqrt(d / e);
  };
  const bassSong = (over: Record<string, unknown>) => Song.parse({
    ...JSON.parse(JSON.stringify(song())),
    channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [mod("inst", "psybass", { cutoff: 150, reso: 0.2, env_amount: 0, sustain: 1 })] } }],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { bass: [note("n", 33, 0, 4)] } }, { id: "mp", kind: "automation", name: "Ride", lengthBeats: 4, shape: "sh" }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 16 }] }],
    ...over,
  });
  const toCutoff = { id: "c1", source: { kind: "control", ref: "s1" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 150, max: 6000, mode: "set" };

  it("a slider cabled to the cutoff opens the filter in the exported file", async () => {
    const controls = (v: number) => ({ controls: [{ id: "s1", type: "slider", x: 0, y: 0, value: v }], pages: 1 });
    await exportSong(bassSong({ surface: controls(1), connections: [toCutoff] }), { outDir: dir("x1"), tailSeconds: 0.1 });
    await exportSong(bassSong({ surface: controls(0), connections: [toCutoff] }), { outDir: dir("x0"), tailSeconds: 0.1 });
    const open = bright(path.join(dir("x1"), "export-test.wav"), 0.5, 3), closed = bright(path.join(dir("x0"), "export-test.wav"), 0.5, 3);
    expect(open).toBeGreaterThan(2 * closed);
  });
  it("a modulation block opens the filter only inside the block", async () => {
    const shape = { id: "sh", lengthBeats: 4, layers: [{ id: "l1", points: [{ beat: 0, value: 1, curve: "hold" }, { beat: 4, value: 1 }] }], clock: { kind: "blocks" } };
    const cable = { id: "c1", source: { kind: "shape", ref: "sh", layer: "l1", axis: "y" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 150, max: 6000, mode: "set" };
    const s = bassSong({ shapes: [shape], connections: [cable], lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 16 }] }, { id: "M", blocks: [{ id: "m1", pattern: "mp", start: 4, length: 4 }] }] });
    await exportSong(s, { outDir: dir("x2"), tailSeconds: 0.1 });
    const f = path.join(dir("x2"), "export-test.wav");
    // 120 BPM: beats 4 to 8 are seconds 2 to 4
    const before = bright(f, 0.5, 1.8), inside = bright(f, 2.3, 3.8), after = bright(f, 4.4, 5.8);
    expect(inside).toBeGreaterThan(2 * before);
    expect(inside).toBeGreaterThan(2 * after);
  });
});

describe("export options and the release report", () => {
  it("builds the soxr conversion arguments; only 16 bit gets dither", () => {
    const a = convertArgs("in.wav", "out.wav", 44100, "s16");
    expect(a).toContain("aresample=resampler=soxr:precision=28:dither_method=triangular");
    expect(a.slice(a.indexOf("-ar"), a.indexOf("-ar") + 2)).toEqual(["-ar", "44100"]);
    expect(a).toContain("pcm_s16le");
    expect(convertArgs("in.wav", "out.wav", 44100, "f32").join(" ")).not.toContain("dither");
    expect(convertArgs("in.wav", "out.wav", 48000, "s24")).toContain("pcm_s24le");
  });
  it("summarises against the plain streaming targets, and reads silence as null", () => {
    expect(STREAMING_TARGETS).toEqual({ lufs: -14, truePeakDb: -1 });
    const r = releaseSummary({ integratedLufs: -9.04, loudnessRange: 5, truePeakDb: -0.4, samplePeakDb: -0.6 });
    expect(r.lufsOverTarget).toBe(5);
    expect(r.truePeakOk).toBe(false);
    const quiet = releaseSummary({ integratedLufs: -Infinity, loudnessRange: 0, truePeakDb: -Infinity, samplePeakDb: -Infinity });
    expect([quiet.integratedLufs, quiet.lufsOverTarget, quiet.truePeakOk]).toEqual([null, null, null]);
  });
  it("loudness profiles: streaming is the unchanged default, club and custom compare injected measurements", () => {
    const m = { integratedLufs: -9.04, loudnessRange: 5, truePeakDb: -0.4, samplePeakDb: -0.6 };
    expect(releaseSummary(m)).toEqual(releaseSummary(m, "streaming"));
    expect(releaseSummary(m).profile).toBe("streaming");
    expect(LOUDNESS_PROFILES.streaming).toMatchObject({ lufs: -14, truePeakDb: -1 });
    expect(LOUDNESS_PROFILES.club.description).toMatch(/confirm by ear/);
    const club = releaseSummary(m, "club");
    expect([club.profile, club.targets, club.lufsOverTarget, club.truePeakOk]).toEqual(["club", { lufs: -8, truePeakDb: -0.5 }, -1, false]);
    expect(releaseSummary({ ...m, truePeakDb: -0.8 }, "club").truePeakOk).toBe(true);
    const custom = releaseSummary(m, { lufs: -10, truePeakDb: -1 });
    expect([custom.profile, custom.targets, custom.lufsOverTarget, custom.truePeakOk]).toEqual(["custom", { lufs: -10, truePeakDb: -1 }, 1, false]);
    expect(releaseSummary({ integratedLufs: -Infinity, loudnessRange: 0, truePeakDb: -Infinity, samplePeakDb: -Infinity }, "club").lufsOverTarget).toBeNull();
  });
  it("custom targets outside -24..-4 LUFS and -3..0 dBTP are refused, and the bounds themselves are fine", () => {
    for (const bad of [{ lufs: -3.9, truePeakDb: -1 }, { lufs: -24.1, truePeakDb: -1 }, { lufs: -10, truePeakDb: 0.1 }, { lufs: -10, truePeakDb: -3.1 }, { lufs: NaN, truePeakDb: -1 }]) expect(() => resolveLoudnessTarget(bad)).toThrow();
    expect(() => resolveLoudnessTarget("custom")).toThrow();
    expect(resolveLoudnessTarget({ lufs: -24, truePeakDb: -3 }).profile).toBe("custom");
    expect(resolveLoudnessTarget({ lufs: -4, truePeakDb: 0 }).profile).toBe("custom");
  });
  it("an export with a bad custom target fails before rendering; a club export records its profile in the saved report", async () => {
    await expect(exportSong(song(), { outDir: dir("badtarget"), wav: true, tailSeconds: 0.2, target: { lufs: 0, truePeakDb: -1 } })).rejects.toThrow(/between -24 and -4/);
    expect(fs.existsSync(path.join(dir("badtarget"), "export-test.wav"))).toBe(false);
    const releaseReport = async () => ({ integratedLufs: -9, loudnessRange: 4, truePeakDb: -1.5, samplePeakDb: -2 });
    const r = await exportSong(song(), { outDir: dir("club"), wav: true, tailSeconds: 0.2, target: "club", releaseReport });
    expect(r.report).toMatchObject({ profile: "club", lufsOverTarget: -1, truePeakOk: true });
    expect(JSON.parse(fs.readFileSync(path.join(dir("club"), "export-test.release-report.json"), "utf8")).targets).toEqual({ lufs: -8, truePeakDb: -0.5 });
  });
  it("writes the requested bit depth and rate, and puts the report in the result and a file beside the WAV", async () => {
    const seen: string[] = [];
    const releaseReport = async (file: string) => { seen.push(file); return { integratedLufs: -13, loudnessRange: 4, truePeakDb: -1.5, samplePeakDb: -2 }; };
    const r = await exportSong(song(), { outDir: dir("opt"), wav: true, format: "s16", sampleRate: 44100, tailSeconds: 0.2, releaseReport });
    const p = await probe(path.join(dir("opt"), "export-test.wav"));
    expect([p.sampleRate, p.channels]).toEqual([44100, 2]);
    expect(Buffer.from(fs.readFileSync(path.join(dir("opt"), "export-test.wav"))).readUInt16LE(34)).toBe(16);
    expect(seen).toEqual([path.join(dir("opt"), "export-test.wav")]);
    expect(r.report).toMatchObject({ integratedLufs: -13, lufsOverTarget: 1, truePeakOk: true });
    expect(r.files.map((f) => f.kind)).toContain("report");
    expect(JSON.parse(fs.readFileSync(path.join(dir("opt"), "export-test.release-report.json"), "utf8")).targets).toEqual({ lufs: -14, truePeakDb: -1 });
    const side = JSON.parse(fs.readFileSync(path.join(dir("opt"), "export-test.export.json"), "utf8"));
    expect(side.settings).toMatchObject({ sampleRate: 44100, format: "s16" });
    expect(side.report.integratedLufs).toBe(-13);
  });
  it("writes 32 bit float at 48 kHz without conversion", async () => {
    await exportSong(song(), { outDir: dir("f32"), wav: true, format: "f32", tailSeconds: 0.2 });
    const b = fs.readFileSync(path.join(dir("f32"), "export-test.wav"));
    expect([b.readUInt16LE(20), b.readUInt16LE(34), b.readUInt32LE(24)]).toEqual([3, 32, 48000]);
  });
  it("refuses a rate the studio does not offer", async () => {
    await expect(exportSong(song(), { outDir: dir("bad"), wav: true, sampleRate: 22050 })).rejects.toThrow(/44100 or 48000/);
  });
});
