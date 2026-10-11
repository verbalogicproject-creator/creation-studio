// How loud is each Lite Synth factory Sound, and what does it sound like? Not a test: nothing here is pinned.
//   level: renders one note of each lite-* Sound alone (the master limiter bypassed, the track fader at 0) and prints the sample peak and the `level`
//          that would put it at the target; the result is read by hand into make-sounds.mjs.
//   demo:  renders a 4-bar 145 BPM phrase per Sound and joins them into one WAV, with a list of the order.
//   flock /root/projects/.heavy.lock npx tsx apps/web/scripts/lite-level.ts [level|demo] [outDir]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { applyCommands } from "../../../packages/synth/src/commands.ts";
import { renderSongToFile } from "../../../packages/synth/src/node/render.ts";
import { addTrackCommands } from "../src/pages/Synth/addtrack.ts";
import { psyTemplate } from "../src/pages/Synth/template.ts";

const TARGET_DB = -8;
const here = path.dirname(fileURLToPath(import.meta.url));
const mod = process.argv[2] === "fm" ? "fm" : "litesynth"; // `fm` as the first argument levels the FM synth's Sounds instead (then: fm level|demo [outDir])
if (process.argv[2] === "fm") process.argv.splice(2, 1);
const dir = path.join(here, `../public/sounds/${mod}`);
const chan = `${mod}1`, pat = mod === "fm" ? "fm1" : "lite1";
const mode = process.argv[2] ?? "level";
const out = process.argv[3] ?? path.join(here, "out/lite-level");
fs.mkdirSync(out, { recursive: true });

type Sound = { id: string; name: string; params: Record<string, number>; tags: string[] };
const ORDER = mod === "fm" ? ["glass-pluck", "laser-blip", "metal-lead", "wide-lead", "bell", "epiano", "soft-pad", "dark-atmos", "test"].map((n) => `fm-${n}`) : ["bright-lead", "hollow-lead", "super-lead", "psy-pluck", "reso-pluck", "round-pluck", "warm-pad", "dark-pad", "evolving-pad", "bell-key", "organ-key", "tight-arp"].map((n) => `lite-${n}`); // the demo's order; the older stab and pad are not part of it
const sounds = ORDER.map((id) => JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), "utf8")) as Sound);

type Note = { id: string; pitch: number; start: number; duration: number; velocity: number; slide: boolean };
const note = (i: number, pitch: number, start: number, duration: number, slide = false): Note => ({ id: `n${i}`, pitch, start, duration, velocity: 0.85, slide });
const seq = (pitches: number[], step: number, dur: number, beats: number): Note[] => {
  const notes: Note[] = [];
  for (let i = 0; i * step < beats; i++) notes.push(note(i + 1, pitches[i % pitches.length]!, i * step, dur));
  return notes;
};
// A minor, C4 = 60.
function phrase(s: Sound): Note[] {
  const has = (t: string) => s.tags.includes(t);
  if (has("pad") || has("atmos")) return [[57, 60, 64], [55, 59, 62], [53, 57, 60], [52, 55, 59]].flatMap((chord, bar) => chord.map((p, k) => note(bar * 3 + k + 1, p, bar * 4, 3.9)));
  if (has("arp") || has("pluck") || has("blip")) return seq([57, 57, 60, 57, 64, 57, 60, 62], 0.25, 0.2, 16);
  if (has("lead") || has("test")) return [[69, 1], [72, 1], [71, 0.5], [69, 0.5], [67, 1], [64, 2], [67, 1], [69, 1], [72, 1], [76, 1], [74, 1], [72, 1], [69, 2], [64, 2]].reduce<{ t: number; notes: Note[] }>((a, [p, d], i) => ({ t: a.t + d!, notes: [...a.notes, note(i + 1, p!, a.t, d! * 0.95, i % 3 === 2)] }), { t: 0, notes: [] }).notes;
  return seq([69, 72, 76, 72, 71, 67, 71, 74], 0.5, 0.45, 16); // keys
}

function renderSound(s: Sound, notes: Note[], beats: number, tag: string, volDb: number, level?: number): string {
  const base = psyTemplate();
  let song = structuredClone(applyCommands(base, addTrackCommands(base, mod)!).song);
  for (const c of song.channels) c.mute = c.id !== chan;
  const ch = song.channels.find((c) => c.id === chan)!;
  ch.volDb = volDb;
  ch.instrument!.nodes[0]!.state.params = { ...s.params, ...(level !== undefined ? { level } : {}) };
  song.patterns.find((p) => p.id === pat)!.notes = { [chan]: notes };
  song.patterns.find((p) => p.id === pat)!.lengthBeats = beats;
  for (const l of song.lanes) for (const b of l.blocks) if (b.pattern === pat) b.length = beats;
  for (const n of song.master.inserts.nodes) if (n.module.id === "limiter") n.bypass = true;
  const file = path.join(out, `${s.id}-${tag}.wav`);
  renderSongToFile(song, file, { from: 0, to: beats, tailSeconds: 2, format: "f32" });
  return file;
}
function peakDb(file: string): number {
  const b = fs.readFileSync(file);
  let pk = 0;
  for (let i = 44; i + 4 <= b.length; i += 4) pk = Math.max(pk, Math.abs(b.readFloatLE(i)));
  return 20 * Math.log10(pk);
}

if (mode === "level") {
  for (const s of sounds) {
    const long = s.tags.includes("pad");
    const file = renderSound(s, [note(1, 60, 0, long ? 3 : 1)], long ? 4 : 2, "one", 0);
    const pk = peakDb(file);
    const level = s.params.level ?? -8;
    console.log(s.id.padEnd(20), "level", String(level).padStart(4), "peak", pk.toFixed(1).padStart(6), "dBFS -> level", (level + TARGET_DB - pk).toFixed(1));
  }
} else {
  // The demo: each Sound plays its phrase at the fader the Sound's level was tuned for (0 dB), then all are joined with a half-second of silence.
  const files: string[] = [];
  const lines: string[] = [];
  sounds.forEach((s, i) => {
    files.push(renderSound(s, phrase(s), 16, "demo", 0));
    lines.push(`${i + 1}. ${s.name} (${s.id})`);
  });
  const list = path.join(out, "concat.txt");
  fs.writeFileSync(list, files.map((f) => `file '${f}'\n`).join(""));
  const wav = path.join(out, "lite-sounds-demo.wav");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-c:a", "pcm_s24le", wav]);
  fs.writeFileSync(path.join(out, "lite-sounds-demo.txt"), `${lines.join("\n")}\n`);
  console.log(`${wav}\n${lines.join("\n")}`);
}
