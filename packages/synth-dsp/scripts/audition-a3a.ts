// Audition files for task A3a (Kick v2 and Psy Bass v2): short WAVs, mono, 16-bit, 48 kHz, 4 bars at
// 145 BPM of kick plus a rolling 1/16 bass, for listening on the phone, and the kick-against-bass numbers.
//   npx tsx packages/synth-dsp/scripts/audition-a3a.ts          writes packages/synth-dsp/auditions/a3a/*.wav
// The modules run in the real engine core (EngineCore), so slides use the same `slide` events the song
// transport sends. The WAV files are not committed (auditions/a3a/.gitignore); the README lists them.
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EngineCore, type EngineEvent, type Program } from "../../synth/src/engine/core.ts";
import { loadModules } from "../../synth/src/node/faust.ts";
import { psyPattern } from "../../synth/src/core/patterns/psy.ts";
import { BEAT, SAMPLE_RATE as SR, fmt, lowBand, rms, toDb, writeWav } from "./audition-lib.ts";

const BARS = 4;
const SECONDS = BARS * 4 * BEAT + 0.5;
const out = join(dirname(fileURLToPath(import.meta.url)), "../auditions/a3a");
mkdirSync(out, { recursive: true });

type Note = { start: number; duration: number; pitch: number; slide?: boolean }; // beats
const fr = (beats: number) => Math.round(beats * BEAT * SR);

const pat = psyPattern({ root: "G1", bars: BARS, style: "roll", idPrefix: "a" });
const kickNotes: Note[] = pat.kick.map((n) => ({ start: n.start, duration: n.duration, pitch: 36 }));
const bassNotes: Note[] = pat.bass.map((n) => ({ start: n.start, duration: n.duration, pitch: n.pitch }));

/** Engine events for notes; a note that slides in sends `slide` and the note before it no note-off (as songEvents does). */
function events(key: string, notes: Note[]): EngineEvent[] {
  const ev: EngineEvent[] = [];
  notes.forEach((n, i) => {
    ev.push({ frame: fr(n.start), key, midi: [0x90, n.pitch, 105], ...(n.slide ? { slide: true } : {}) });
    const next = notes[i + 1];
    if (!(next?.slide && next.start - (n.start + n.duration) <= 0.25)) ev.push({ frame: fr(n.start + n.duration), key, midi: [0x80, n.pitch, 0] });
  });
  return ev;
}
const setParams = (key: string, params: Record<string, number>, at = 0): EngineEvent[] => Object.entries(params).map(([param, value]) => ({ frame: at, key, param, value, rampFrames: 0 }));

/** Render kick and bass (each with its own parameters) mixed; returns the mix and the two parts. */
function render(kick: { notes: Note[]; params: Record<string, number> }, bass: { notes: Note[]; params: Record<string, number>; extra?: EngineEvent[] }) {
  const modules = loadModules(["kick", "psybass"]);
  const program: Program = {
    modules, buffers: 3, output: 2,
    units: [
      { kind: "instrument", key: "k", type: "kick", voices: 2, out: 0 },
      { kind: "instrument", key: "b", type: "psybass", voices: 4, out: 1 },
      { kind: "clear", buf: 2 },
      { kind: "strip", key: "ks", in: 0, out: 2, gainDb: 0 },
      { kind: "strip", key: "bs", in: 1, out: 2, gainDb: -3 },
    ],
    params: { k: kick.params, b: bass.params },
  };
  const parts = { mix: new Float32Array(Math.round(SECONDS * SR)), kick: new Float32Array(Math.round(SECONDS * SR)), bass: new Float32Array(Math.round(SECONDS * SR)) };
  const run = (which: "mix" | "kick" | "bass") => {
    const p = { ...program, units: program.units.map((u) => (u.kind === "strip" && ((which === "kick" && u.key === "bs") || (which === "bass" && u.key === "ks")) ? { ...u, mute: true } : u)) };
    const core = new EngineCore(p, SR);
    core.push([...events("k", kick.notes), ...events("b", bass.notes), ...(bass.extra ?? [])]);
    const o = [parts[which], new Float32Array(parts[which].length)];
    for (let at = 0; at < o[0]!.length; at += 512) core.render(at, Math.min(512, o[0]!.length - at), o, at);
  };
  run("mix"); run("kick"); run("bass");
  return parts;
}

const oldKick = { decay: 0.32, tune: 48, clip: 0, click_tone: 3873 }; // the v1 sound (v1 click band was 2.5 to 6 kHz)
const files: string[] = [];
const write = (name: string, x: Float32Array) => {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const g = peak > 0.89 ? 0.89 / peak : 1; // keep every file under -1 dBFS without changing its balance
  writeWav(join(out, name), [x.map((v) => v * g)], "s16");
  files.push(name);
};

// 1. Old kick against the new one, same bass.
const old = render({ notes: kickNotes, params: oldKick }, { notes: bassNotes, params: {} });
write("01-kick-old-decay-0.32.wav", old.mix);
const fresh = render({ notes: kickNotes, params: {} }, { notes: bassNotes, params: {} });
write("02-kick-new-defaults.wav", fresh.mix);
write("02b-kick-new-long-hold-0.06.wav", render({ notes: kickNotes, params: { hold: 0.06, decay: 0.1 } }, { notes: bassNotes, params: {} }).mix);
write("02c-kick-new-clip-0.9.wav", render({ notes: kickNotes, params: { clip: 0.9 } }, { notes: bassNotes, params: {} }).mix);

// 2. Bass drive: clean, 0.4, 0.9.
for (const d of [0, 0.4, 0.9]) write(`03-bass-drive-${d}.wav`, render({ notes: kickNotes, params: {} }, { notes: bassNotes, params: { drive: d } }).mix);

// 3. Sub off and on.
write("04-bass-sub-0.wav", render({ notes: kickNotes, params: {} }, { notes: bassNotes, params: { sub: 0 } }).mix);
write("04-bass-sub-0.7.wav", render({ notes: kickNotes, params: {} }, { notes: bassNotes, params: { sub: 0.7 } }).mix);

// 4. Slides: one bar of a 303-style line, repeated; slide_time 60 ms, then 150 ms.
const line: [number, number, boolean][] = [[31, 0.25, false], [31, 0.25, false], [43, 0.25, true], [31, 0.25, true], [34, 0.25, false], [46, 0.25, true], [43, 0.25, false], [31, 0.25, true], [38, 0.25, false], [38, 0.25, false], [50, 0.25, true], [43, 0.25, true], [31, 0.25, false], [34, 0.25, true], [31, 0.25, true], [43, 0.25, false]];
const slideNotes: Note[] = Array.from({ length: BARS }, (_, bar) => line.map(([pitch, duration, slide], i) => ({ start: bar * 4 + i * 0.25, duration: duration * 0.9, pitch, slide }))).flat();
write("05-slides-60ms.wav", render({ notes: kickNotes, params: {} }, { notes: slideNotes, params: { slide_time: 0.06, decay: 0.2, sustain: 0.5 } }).mix);
write("05-slides-150ms.wav", render({ notes: kickNotes, params: {} }, { notes: slideNotes, params: { slide_time: 0.15, decay: 0.2, sustain: 0.5 } }).mix);
write("05-same-line-no-slides.wav", render({ notes: kickNotes, params: {} }, { notes: slideNotes.map((n) => ({ ...n, slide: false })), params: { decay: 0.2, sustain: 0.5 } }).mix);

// 5. Resonance sweep: the reso steps up every bar (0, 0.35, 0.65, 0.95) at a fixed cutoff of 400 Hz, with the compensation on.
const sweep = [0, 0.35, 0.65, 0.95].flatMap((reso, bar) => setParams("b", { reso }, fr(bar * 4)));
write("06-reso-sweep-0-to-0.95.wav", render({ notes: kickNotes, params: {} }, { notes: bassNotes, params: { cutoff: 400 }, extra: sweep }).mix);

// ---------- the kick against the first bass 16th (LABS 21: a kick that is still loud when the bass starts masks it) ----------
function masking(label: string, p: ReturnType<typeof render>) {
  const lowK = lowBand(p.kick), lowB = lowBand(p.bass);
  const sixteenth = BEAT / 4;
  let rel = 0, vs = 0, n = 0;
  kickNotes.forEach((k, i) => {
    const t = k.start * BEAT, b = t + sixteenth;
    if (i >= kickNotes.length - 1) return;
    let pk = 0;
    for (let s = 0; s < 0.05; s += 0.002) pk = Math.max(pk, rms(p.kick, t + s, t + s + 0.01));
    rel += toDb(rms(p.kick, b - 0.005, b + 0.005) / pk);
    vs += toDb(rms(lowK, b, b + sixteenth * 0.9) / rms(lowB, b, b + sixteenth * 0.9));
    n += 1;
  });
  return `| ${label} | ${fmt(rel / n)} | ${fmt(vs / n)} |`;
}
console.log("| kick | level at the first bass 16th, dB re its own peak | kick vs bass, 30-120 Hz, over that 16th, dB |\n|---|---|---|");
console.log(masking("old (decay 0.32 s, tune 48 Hz)", old));
console.log(masking("new defaults (decay 0.12 s, tune 55 Hz)", fresh));
console.log(`\nwritten to ${out}:\n${files.join("\n")}`);
