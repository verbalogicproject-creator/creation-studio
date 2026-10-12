// Run: node --import tsx apps/web/scripts/audition-sounds.ts <output-folder>
// Every factory instrument Sound, heard on its own: the psy template with a track of that instrument (added the way the page
// adds it, so it plays its starter line), the Sound applied with apply_sound, that track soloed, four bars at 145 BPM.
// The instrument's own default is rendered once as the reference. The psychedelic pack (bell-, pad-, pluck-, laser-, psy- Sounds) plays a phrase that
// fits its group in place of the starter line (see `phraseFor`). Psy FX uses length-matched phrases (`psyfxPhrase`),
// FX-only measurements in solo/, and an unchanged init reference on each exact phrase.
// Optional second argument: only the Sounds whose id starts with it. --solo-only skips references during calibration;
// --measure-only rechecks existing WAVs; --check fails on FX4 level/distinctness violations. No cloud calls.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyEnvelope, Sound, type Song } from "@creation-studio/synth";
import { renderSongToFile } from "@creation-studio/synth/node";
import { psyTemplate } from "../src/pages/Synth/template.ts";
import { addTrackCommands } from "../src/pages/Synth/addtrack.ts";
import { loadSoundCommands } from "../src/pages/Synth/sounds.ts";

const dir = process.argv[2];
const only = process.argv[3];
const root = new URL("../public/sounds/", import.meta.url);
const index = JSON.parse(fs.readFileSync(new URL("index.json", root), "utf8")) as { sounds: { id: string; module: string; file: string }[] };
const IN_TEMPLATE: Record<string, string> = { kick: "kick", psybass: "bass", drumkit: "drums" };
let key = 0;
const apply = (song: Song, commands: unknown[], label: string) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `audition-sound-${++key}-${label}`.slice(0, 80), commands: commands as never }).song;

/** The template with a track of `module` (the template's own for kick, bass and drums), soloed. Returns the song and the channel. */
function setup(module: string): { song: Song; channel: string } | undefined {
  let song = psyTemplate(() => "2026-10-12");
  song.loop.end = 16;
  song.lanes[0]!.blocks[0]!.length = 16;
  let channel = IN_TEMPLATE[module];
  if (channel === undefined) {
    if (module === "samplesynth") return undefined; // its Sounds carry their own sample; handled below
    const cmds = addTrackCommands(song, module as never);
    if (!cmds) return undefined;
    const before = new Set(song.channels.map((c) => c.id));
    song = apply(song, cmds, `add-${module}`);
    channel = song.channels.find((c) => !before.has(c.id))!.id;
  }
  song = structuredClone(song);
  for (const c of song.channels) c.solo = c.id === channel;
  return { song, channel };
}

// ---------- phrases for the psychedelic pack ----------
type PhraseNote = { id: string; pitch: number; start: number; duration: number; velocity: number; slide: boolean; accent: boolean };
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const mk = (list: [number, number, number, number?, boolean?, boolean?][]): PhraseNote[] => list.map(([pitch, start, duration, velocity = 0.8, slide = false, accent = false], i) => ({ id: `n${i + 1}`, pitch, start, duration, velocity, slide, accent }));
/** Where in the register a Sound sits: semitones added to its phrase (a gong is played low, water drops high). */
const SHIFT: Record<string, number> = { "laser-fall": -12, "laser-pew": -12, "laser-rise": 12, "psy-cosmic-sweep": 12, "psy-squelch-rise": -12, "laser-zap": 0, "bell-tubular": -12, "bell-ritual": -12, "bell-gong": -24, "pad-drone": -12, "pad-shimmer": 12, "psy-water-drops": 24, "psy-alien-chatter": 12, "psy-ring-drone": -12, "bell-glass": 12, "bell-music-box": 12, "laser-dive": -12, "laser-bubble": 0 };
const A_MINOR = [0, 3, 7, 12, 7, 3];
/** The group's phrase over 4 bars (16 beats), or undefined for Sounds outside the pack (they keep the starter line). */
export function phraseFor(id: string, module: string): PhraseNote[] | undefined {
  const group = id.split("-")[0];
  const shift = SHIFT[id] ?? 0;
  const out = (n: PhraseNote[]) => n.map((x) => ({ ...x, pitch: Math.max(0, Math.min(127, x.pitch + shift)) }));
  if (group === "bell") return out(mk([[76, 0, 3], [79, 3.5, 3], [72, 8, 3], [81, 11, 4]]));
  if (group === "pad") return out(mk([[57, 0, 7.5, 0.8], [60, 0, 7.5, 0.8], [64, 0, 7.5, 0.8], [69, 0, 7.5, 0.8], [55, 8, 7.5, 0.8], [60, 8, 7.5, 0.8], [62, 8, 7.5, 0.8], [67, 8, 7.5, 0.8]]));
  if (group === "pluck") {
    const bars = [0, 0, -4, -2], notes: [number, number, number, number?][] = [];
    for (let i = 0; i < 64; i++) notes.push([57 + bars[Math.floor(i / 16)]! + A_MINOR[i % 6]!, i * 0.25, 0.2, i % 4 === 0 ? 0.95 : 0.7]);
    return out(mk(notes));
  }
  if (group === "laser") {
    const pitches = [76, 72, 79, 69], notes: [number, number, number, number?, boolean?][] = [];
    // Acid's laser is its slide: every note after the first glides in across an octave or more.
    const acid = module === "acid";
    for (let i = 0; i < 16; i++) notes.push([acid ? (i % 2 === 0 ? 62 : 86) : pitches[i % 4]!, i, acid ? 0.9 : 0.5, 0.9, acid && i > 0]);
    return out(mk(notes));
  }
  if (group === "psy") {
    // A rolling 1/16 line: eleven sixteenths then a held beat in every bar, the pitches drawn from a phrygian-flavoured set with octave jumps.
    const r = rng(145), pool = [0, 0, 0, 12, 3, 7, 1, 5, 10, 12, 0, 7], notes: [number, number, number, number?, boolean?, boolean?][] = [];
    for (let bar = 0; bar < 4; bar++) {
      for (let s = 0; s < 12; s++) notes.push([57 + pool[Math.floor(r() * pool.length)]!, bar * 4 + s * 0.25, 0.2, 0.55 + r() * 0.45, r() < 0.15, r() < 0.2]);
      notes.push([57 + [7, 12, 3, 10][bar]!, bar * 4 + 3, 1, 0.9, false, true]);
    }
    return out(mk(notes));
  }
  return undefined;
}

// ---------- FX4 phrases: one-shot sweeps use their actual length, never a repeating starter line. ----------
export function psyfxPhrase(sound: Pick<Sound, "id" | "params" | "tags">) {
  const group = sound.tags.find((tag) => ["riser", "downlifter", "laser", "impact", "texture"].includes(tag));
  const length = (sound.params.length ?? 4) * 4;
  const secondsInBeats = (seconds: number) => seconds * 145 / 60;
  let notes: PhraseNote[], kicks: PhraseNote[] = [], endBeat = 16;
  if (group === "riser" || group === "downlifter") {
    notes = mk([[60, 0, length, 0.9]]);
    endBeat = length + 1;
    // The task's final restriction allows kick accompaniment for risers and impacts only.
    if (group === "riser") kicks = mk([[36, length, 0.25, 0.85]]);
  } else if (group === "laser") {
    notes = mk(Array.from({ length: 16 }, (_, i) => [60, i, Math.min(0.95, secondsInBeats((sound.params.zap_ms ?? 180) / 1000) + 0.03), 0.9]));
  } else if (group === "impact") {
    const reverse = sound.id === "fx-impact-reverse";
    const duration = secondsInBeats((sound.params.zap_ms ?? 650) / 1000);
    const hits = reverse ? [4, 8, 12, 16] : [0, 4, 8, 12];
    notes = mk(hits.map((at) => [48, reverse ? at - duration : at, Math.min(3.95, duration + 0.03), 0.95]));
    kicks = mk(hits.map((at) => [36, at, 0.25, 0.85]));
    endBeat = reverse ? 17 : 16;
  } else {
    notes = mk([[sound.id === "fx-texture-water" ? 72 : 60, 0, 16, 0.9]]);
  }
  return { group: group ?? "texture", notes, kicks, endBeat, tailSeconds: 1.5 };
}

/** Same phrase and faders for the Sound and init reference; accompaniment never masks the solo measurement. */
export function psyfxAudition(song: Song, channel: string, sound: Pick<Sound, "id" | "params" | "tags">, withKick = true): Song {
  const out = structuredClone(song), phrase = psyfxPhrase(sound);
  const kicks = withKick ? phrase.kicks : [];
  for (const c of out.channels) {
    c.solo = c.id === channel || (c.id === "kick" && kicks.length > 0);
    // A quiet timing marker; the FX track keeps the page's default -3 dB fader.
    if (c.id === "kick") c.volDb = -36;
  }
  out.patterns = [{ id: "fx-audition", kind: "midi", name: sound.id, lengthBeats: phrase.endBeat,
    notes: { [channel]: phrase.notes, ...(kicks.length ? { kick: kicks } : {}) } }];
  out.lanes = [{ id: "fx-audition", name: "Solo audition", muted: false, blocks: [{ id: "fx-audition", pattern: "fx-audition", start: 0, length: phrase.endBeat, offset: 0, muted: false }] }];
  out.loop = { enabled: false, start: 0, end: phrase.endBeat };
  return out;
}

/** Read float WAVs directly: no ffprobe process or codec dependency in this worker. */
export function measurePsyfxWav(file: string) {
  const bytes = fs.readFileSync(file);
  let start = 0, size = 0, channels = 0, rate = 0, format = 0, bits = 0;
  if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") throw new Error(`Not a WAV: ${file}`);
  for (let at = 12; at + 8 <= bytes.length;) {
    const tag = bytes.toString("ascii", at, at + 4), n = bytes.readUInt32LE(at + 4);
    if (tag === "fmt ") { format = bytes.readUInt16LE(at + 8); channels = bytes.readUInt16LE(at + 10); rate = bytes.readUInt32LE(at + 12); bits = bytes.readUInt16LE(at + 22); }
    if (tag === "data") { start = at + 8; size = n; break; }
    at += 8 + n + (n % 2);
  }
  if (format !== 3 || bits !== 32 || channels !== 2 || !size) throw new Error(`Expected stereo float32: ${file}`);
  const frames = size / 8, mono = new Float32Array(frames), envelope = Array(32).fill(0) as number[];
  let square = 0, peak = 0, nonfinite = 0, clipped = 0, sideSquare = 0;
  for (let i = 0; i < frames; i++) {
    const l = bytes.readFloatLE(start + i * 8), r = bytes.readFloatLE(start + i * 8 + 4);
    if (!Number.isFinite(l) || !Number.isFinite(r)) { nonfinite++; continue; }
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    if (Math.max(Math.abs(l), Math.abs(r)) >= 1) clipped++;
    const energy = (l * l + r * r) / 2;
    square += energy; sideSquare += (l - r) ** 2 / 4;
    mono[i] = (l + r) / 2;
    envelope[Math.min(31, Math.floor(i / frames * 32))]! += energy;
  }
  const rms = Math.sqrt(square / frames), db = (n: number) => 20 * Math.log10(Math.max(1e-12, n));
  const env = envelope.map((n) => Math.sqrt(n / Math.ceil(frames / 32)) / Math.max(rms, 1e-12));
  // Time-normalised, gain-normalised samples support the requested group-average difference.
  const wave = Array.from({ length: 65536 }, (_, i) => mono[Math.min(frames - 1, Math.floor(i / 65536 * frames))]! / Math.max(rms, 1e-12));
  // Average Hann-windowed spectra: logarithmic bands + RMS envelope prevent the noise seed
  // alone from passing a pair of perceptually similar noise patches as different sounds.
  const bands = Array(24).fill(0) as number[], n = 2048;
  let centroidNum = 0, centroidDen = 0;
  for (let slice = 0; slice < 64; slice++) {
    const offset = Math.floor(slice / 64 * Math.max(0, frames - n));
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = (mono[offset + i] ?? 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { const v = re[i]!; re[i] = re[j]!; re[j] = v; }
    }
    for (let len = 2; len <= n; len *= 2) {
      for (let at = 0; at < n; at += len) {
        for (let j = 0; j < len / 2; j++) {
          const angle = -2 * Math.PI * j / len, c = Math.cos(angle), s = Math.sin(angle), a = at + j, b = a + len / 2;
          const tr = re[b]! * c - im[b]! * s, ti = re[b]! * s + im[b]! * c;
          re[b] = re[a]! - tr; im[b] = im[a]! - ti; re[a]! += tr; im[a]! += ti;
        }
      }
    }
    for (let i = 1; i < n / 2; i++) {
      const hz = i * rate / n, power = re[i]! ** 2 + im[i]! ** 2;
      const band = Math.max(0, Math.min(23, Math.floor(Math.log(hz / 20) / Math.log(20000 / 20) * 24)));
      bands[band]! += power; centroidNum += hz * power; centroidDen += power;
    }
  }
  const bandSum = bands.reduce((a, b) => a + b, 0);
  const spectrum = bands.map((p) => Math.sqrt(p / Math.max(bandSum, 1e-12)));
  return { file: path.basename(file), seconds: frames / rate, peakDb: db(peak), rmsDb: db(rms), clipped, nonfinite,
    centroidHz: centroidNum / Math.max(centroidDen, 1e-12), stereoSide: Math.sqrt(sideSquare / Math.max(square, 1e-12)), envelope: env, spectrum, wave };
}

export function psyfxDifferences(rows: ReturnType<typeof measurePsyfxWav>[]) {
  const mean = Array.from({ length: 65536 }, (_, i) => rows.reduce((sum, r) => sum + r.wave[i]!, 0) / rows.length);
  const rmsDiff = (a: number[], b: number[]) => Math.sqrt(a.reduce((sum, n, i) => sum + (n - b[i]!) ** 2, 0) / a.length);
  return rows.map((row) => {
    const distances = rows.filter((other) => other !== row).map((other) => ({ file: other.file,
      // Dimensionless gain-invariant feature distance; separate weight for envelope and spectrum.
      distance: Math.sqrt(rmsDiff(row.spectrum, other.spectrum) ** 2 + (rmsDiff(row.envelope, other.envelope) / 4) ** 2 + (row.stereoSide - other.stereoSide) ** 2 / 4),
      waveDistance: rmsDiff(row.wave, other.wave),
    })).sort((a, b) => a.distance - b.distance);
    const nearest = distances[0] ?? { file: "No other Sound in this filtered group", distance: 1, waveDistance: 1 };
    const { envelope, spectrum, wave, ...measurement } = row;
    void envelope; void spectrum; void wave;
    return { ...measurement, groupDifferenceDb: row.rmsDb + 20 * Math.log10(Math.max(1e-12, rmsDiff(row.wave, mean))), nearest,
      nearlyIdentical: distances.some((d) => d.distance < 0.05 || d.waveDistance < 0.1) };
  });
}

function runAuditions() {
  if (!dir) throw new Error("Give an output folder as the first argument.");
  fs.mkdirSync(dir, { recursive: true });
  const soloOnly = process.argv.includes("--solo-only");
  const measureOnly = process.argv.includes("--measure-only");
  const files: string[] = [], failures: { file: string; error: string }[] = [];
  const resolveSample = (id: string) => (id.startsWith("kitwav-") ? fs.readFileSync(new URL(`../public/kits/psy-starter/${id.slice(7)}.wav`, import.meta.url)) : undefined);
  function render(song: Song, file: string, to = 16, tailSeconds = 2, float = false) {
    try {
      renderSongToFile(song, path.join(dir!, file), { from: 0, to, tailSeconds, format: float ? "f32" : "s24", resolveSample });
      files.push(file); console.log(file);
    } catch (e) { failures.push({ file, error: String(e) }); console.error(`${file}: ${e}`); }
  }

  if (!measureOnly) for (const module of [...new Set(index.sounds.map((s) => s.module))]) {
    const base = setup(module === "samplesynth" ? "litesynth" : module);
    if (!base) continue;
    if (module !== "samplesynth" && !only) render(base.song, `${module}-0-default.wav`);
    for (const entry of index.sounds.filter((s) => s.module === module)) {
      const sound = Sound.parse(JSON.parse(fs.readFileSync(new URL(entry.file, root), "utf8")));
      try {
        // The Sample Synth has no starter track of its own here: its Sound replaces the Lite Synth track's instrument.
        if (only && !entry.id.startsWith(only)) continue;
        const commands = loadSoundCommands(base.song, base.channel, sound) ?? [{ op: "apply_sound", channel: base.channel, sound }];
        let song = apply(base.song, commands, entry.id);
        if (module === "psyfx" && entry.id.startsWith("fx-")) {
          const phrase = psyfxPhrase(sound), soloDir = path.join(dir!, "solo");
          fs.mkdirSync(soloDir, { recursive: true });
          const file = `${module}-${entry.id}.wav`;
          renderSongToFile(psyfxAudition(song, base.channel, sound, false), path.join(soloDir, file), { to: phrase.endBeat, tailSeconds: phrase.tailSeconds, format: "f32", resolveSample });
          if (!soloOnly) {
            render(psyfxAudition(song, base.channel, sound), file, phrase.endBeat, phrase.tailSeconds, true);
            render(psyfxAudition(base.song, base.channel, sound), `${module}-${entry.id}-init.wav`, phrase.endBeat, phrase.tailSeconds, true);
          } else { files.push(`solo/${file}`); console.log(`solo/${file}`); }
          fs.writeFileSync(path.join(soloDir, `${entry.id}.song.json`), `${JSON.stringify(psyfxAudition(song, base.channel, sound, false), null, 2)}\n`);
          continue;
        }
        const phrase = phraseFor(entry.id, module);
        if (phrase) {
          song = structuredClone(song);
          const pat = song.patterns.find((p) => p.kind === "midi" && p.notes[base.channel] !== undefined && p.id !== "roll");
          if (!pat || pat.kind !== "midi") throw new Error(`No MIDI pattern for ${entry.id}`);
          pat.lengthBeats = 16;
          pat.notes[base.channel] = phrase;
        }
        render(song, `${module}-${entry.id}.wav`);
      } catch (e) { failures.push({ file: `${module}-${entry.id}.wav`, error: String(e) }); }
    }
  }
  if (!measureOnly) fs.writeFileSync(path.join(dir, "manifest.json"), `${JSON.stringify({ bars: "4 except length-matched Psy FX sweeps", bpm: 145, files, failures }, null, 2)}\n`);
  const fxEntries = index.sounds.filter((s) => s.module === "psyfx" && s.id.startsWith("fx-") && (!only || s.id.startsWith(only)));
  if (fxEntries.length) {
    const groups = new Map<string, ReturnType<typeof measurePsyfxWav>[]>();
    for (const entry of fxEntries) {
      const sound = Sound.parse(JSON.parse(fs.readFileSync(new URL(entry.file, root), "utf8")));
      const file = path.join(dir, "solo", `psyfx-${entry.id}.wav`);
      if (!fs.existsSync(file)) continue;
      const group = psyfxPhrase(sound).group;
      groups.set(group, [...(groups.get(group) ?? []), measurePsyfxWav(file)]);
    }
    const measured = [...groups].flatMap(([group, rows]) => psyfxDifferences(rows).map((row) => {
      const final = soloOnly ? row : measurePsyfxWav(path.join(dir, row.file));
      return { group, ...row, finalPeakDb: final.peakDb, finalRmsDb: final.rmsDb, finalClipped: final.clipped, finalNonfinite: final.nonfinite,
        level: JSON.parse(fs.readFileSync(new URL(`psyfx/${row.file.slice(6, -4)}.json`, root), "utf8")).params.level as number,
      };
    }));
    fs.writeFileSync(path.join(dir, "measurements.json"), `${JSON.stringify(measured, null, 2)}\n`);
    fs.writeFileSync(path.join(dir, "measurements.md"), "| File | Solo peak dBFS | Solo RMS dBFS | Final peak dBFS | Group difference dBFS | Centroid Hz | Nearest feature distance | Nearest Sound |\n|---|---:|---:|---:|---:|---:|---:|---|\n" + measured.map((r) => `| ${r.file} | ${r.peakDb.toFixed(2)} | ${r.rmsDb.toFixed(2)} | ${r.finalPeakDb.toFixed(2)} | ${r.groupDifferenceDb.toFixed(2)} | ${Math.round(r.centroidHz)} | ${r.nearest.distance.toFixed(3)} | ${r.nearest.file} |`).join("\n") + "\n");
    const rejected = measured.filter((r) => r.peakDb < -20 || r.peakDb > -12 || r.rmsDb < -30 || r.finalPeakDb < -20 || r.finalPeakDb > -12
      || r.clipped > 0 || r.nonfinite > 0 || r.finalClipped > 0 || r.finalNonfinite > 0 || r.nearlyIdentical).map((r) => r.file);
    const passed = rejected.length === 0 && measured.length === fxEntries.length && failures.length === 0;
    fs.writeFileSync(path.join(dir, "quality.json"), `${JSON.stringify({ passed, expected: fxEntries.length, measured: measured.length, rejected,
      thresholds: { peakDb: [-20, -12], minimumWholeFileRmsDb: -30, minimumFeatureDistance: 0.05, minimumNormalisedWaveDifference: 0.1 } }, null, 2)}\n`);
    if (process.argv.includes("--check") && !passed) process.exitCode = 1;
  }
  console.log(measureOnly ? "Existing Psy FX WAVs measured." : `${files.length} WAVs; ${failures.length} failures.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runAuditions();
