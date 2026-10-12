// Run: node --import tsx apps/web/scripts/audition-fx0.ts <output-folder>
// FX0 effect presets (Phaser, Flanger, Chorus, Shifter): 4 bars at 145 BPM, each preset soloed on the part it is meant for,
// one bypassed reference per module and source, then a measured table (level, difference from the reference, nearest sibling,
// spectral centroid movement). No cloud calls.
import fs from "node:fs";
import path from "node:path";
import { applyEnvelope, chainOf, Song, type NodeAddress } from "@creation-studio/synth";
import { factoryPresets, renderSongToFile } from "@creation-studio/synth/node";
import { inst, psyTemplate } from "../src/pages/Synth/template.ts";
const dir = process.argv[2];
if (!dir) throw new Error("Give an output folder as the first argument.");
fs.mkdirSync(dir, { recursive: true });
const modules = ["phaser", "flanger", "chorus", "shifter"];
type Source = "pad" | "lead" | "drums" | "bass" | "mix";
/** The part each preset is meant for. */
const sourceMap: Record<string, Source> = {
  "pad-sweep": "pad", "lead-1-16": "lead", "deep-sweep": "pad", "soft-widener": "pad", "liquid-acid": "lead", "hat-swirl": "drums",
  "jet-sweep": "mix", "riser-flange": "lead", "metal-comb": "lead", "hat-flange": "drums", "pad-ribbon": "pad", "acid-whoosh": "lead",
  "dimension-pad": "pad", "wide-lead": "lead", "bass-narrow": "bass", "seasick": "pad", "hat-shimmer": "drums",
  "detune-widener": "pad", "barber-rise": "lead", "alien-ring": "lead", "down-spiral": "lead", "lead-shimmer": "lead",
};
const sound = (mod: string, file: string) => { const s = JSON.parse(fs.readFileSync(new URL(`../public/sounds/${mod}/${file}.json`, import.meta.url), "utf8")); return { version: s.module.version as string, params: s.params as Record<string, number> }; };
const acid = sound("acid", "acid-classic"), pad = sound("litesynth", "lite-soft-pad");
const instrument = (type: string, s: { version: string; params: Record<string, number> }) => { const i = inst(type, s.params); i.nodes[0]!.module.version = s.version; return i; };
// Sixteenth acid riff and a four-chord pad progression over 4 bars (16 beats).
const riff = [45, 45, 57, 45, 48, 45, 60, 45, 43, 43, 55, 43, 52, 48, 50, 45];
const leadNotes = Array.from({ length: 64 }, (_, i) => ({ id: `l${i}`, pitch: riff[i % 16]! + 12, start: i * 0.25, duration: 0.22, velocity: i % 4 === 0 ? 1 : 0.8, slide: i % 8 === 7, accent: i % 4 === 0 }));
const chords = [[57, 60, 64], [53, 57, 60], [55, 59, 62], [57, 60, 64]];
const padNotes = chords.flatMap((c, bar) => c.map((pitch, k) => ({ id: `p${bar}${k}`, pitch, start: bar * 4, duration: 3.9, velocity: 0.7, slide: false, accent: false })));
function setup(moduleDesc: { id: string; version: string }, source: Source, bypass: boolean): { song: Song; address: NodeAddress } {
  const song = psyTemplate(() => "2026-10-11");
  song.seed = 731; song.loop.end = 16; song.lanes[0]!.blocks[0]!.length = 16;
  song.buses = []; song.master.inserts = chainOf([]);
  for (const c of song.channels) { c.inserts = chainOf([]); c.sends = []; }
  // Parse a whole song with the two extra channels so every default is filled in.
  const raw = JSON.parse(JSON.stringify(song));
  raw.channels.push({ id: "lead", name: "Lead", kind: "instrument", instrument: instrument("acid", acid), volDb: -6 }, { id: "pad", name: "Pad", kind: "instrument", instrument: instrument("litesynth", pad), volDb: -8 });
  const full = Song.parse(raw);
  Object.assign(song, { channels: full.channels });
  song.patterns[0]!.notes = { ...song.patterns[0]!.notes, lead: leadNotes, pad: padNotes };
  song.patterns[0]!.lengthBeats = 16;
  const node = { id: "audition", module: moduleDesc, state: { params: {}, data: {} }, bypass };
  if (source === "mix") { song.master.inserts = chainOf([node]); return { song: Song.parse(song), address: { owner: { kind: "master" }, patch: "inserts", node: node.id } }; }
  const owner = song.channels.find((c) => c.id === source)!;
  owner.solo = true; owner.inserts = chainOf([node]);
  return { song: Song.parse(song), address: { owner: { kind: "channel", id: source }, patch: "inserts", node: node.id } };
}
const wavs = new Map<string, Float64Array>();
function render(song: Song, file: string) {
  const out = path.join(dir, file);
  renderSongToFile(song, out, { from: 0, to: 16, tailSeconds: 0, format: "s24", resolveSample: (id) => id.startsWith("kitwav-") ? fs.readFileSync(new URL(`../public/kits/psy-starter/${id.slice(7)}.wav`, import.meta.url)) : undefined });
  wavs.set(file, readMono(out));
}
/** Mono mix of a 24 bit (or 16 or float) PCM WAV. */
function readMono(file: string): Float64Array {
  const b = fs.readFileSync(file); let p = 12, fmt = 1, ch = 2, bits = 24, data = 0, len = 0;
  while (p + 8 <= b.length) { const id = b.toString("ascii", p, p + 4), n = b.readUInt32LE(p + 4); if (id === "fmt ") { fmt = b.readUInt16LE(p + 8); ch = b.readUInt16LE(p + 10); bits = b.readUInt16LE(p + 22); } if (id === "data") { data = p + 8; len = Math.min(n, b.length - data); break; } p += 8 + n + (n & 1); }
  const bytes = bits / 8, frames = Math.floor(len / (bytes * ch)), out = new Float64Array(frames * 2);
  for (let i = 0; i < frames; i++) for (let c = 0; c < 2; c++) { const o = data + (i * ch + Math.min(c, ch - 1)) * bytes; out[i * 2 + c] = fmt === 3 ? b.readFloatLE(o) : bits === 24 ? b.readIntLE(o, 3) / 8388608 : b.readInt16LE(o) / 32768; }
  return out;
}
const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-9));
const rms = (a: Float64Array) => { let s = 0; for (const v of a) s += v * v; return Math.sqrt(s / a.length); };
const diffRms = (a: Float64Array, b: Float64Array) => { const n = Math.min(a.length, b.length), d = new Float64Array(n); for (let i = 0; i < n; i++) d[i] = a[i]! - b[i]!; return rms(d); };
/** Spectral centroid per 4096-sample hop (left channel), as the standard deviation in Hz: how much the tone moves. */
function centroidMove(a: Float64Array): number {
  const N = 2048, c: number[] = [];
  for (let s = 0; s + N <= a.length / 2; s += N * 2) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = a[(s + i) * 2]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    fft(re, im);
    let num = 0, den = 0;
    for (let k = 1; k < N / 2; k++) { const m = Math.hypot(re[k]!, im[k]!); num += m * k; den += m; }
    if (den > 1e-6) c.push((num / den) * (44100 / N));
  }
  const mean = c.reduce((x, y) => x + y, 0) / Math.max(1, c.length);
  return Math.sqrt(c.reduce((x, y) => x + (y - mean) ** 2, 0) / Math.max(1, c.length));
}
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k), a = i + k, b = i + k + len / 2;
      const tr = re[b]! * wr - im[b]! * wi, ti = re[b]! * wi + im[b]! * wr;
      re[b] = re[a]! - tr; im[b] = im[a]! - ti; re[a] = re[a]! + tr; im[a] = im[a]! + ti;
    }
  }
}
const presets = factoryPresets().filter((p) => modules.includes(p.module.id));
const rows: { file: string; module: string; source: Source; level: number; peak: number; diff: number; sibling: string; siblingDiff: number; move: number; refMove: number }[] = [];
for (const m of modules) {
  const set = presets.filter((p) => p.module.id === m);
  for (const src of new Set(set.map((p) => sourceMap[p.id]!))) render(setup(set[0]!.module, src, true).song, `${m}-bypassed-${src}.wav`);
  for (const preset of set) {
    const src = sourceMap[preset.id]; if (!src) throw new Error(`No source for ${preset.id}`);
    const { song, address } = setup(preset.module, src, false);
    const applied = applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `fx0-${m}-${preset.id}`, commands: [{ op: "apply_preset", address, preset }] });
    render(applied.song, `${m}-${preset.id}-on-${src}.wav`);
  }
}
for (const m of modules) for (const preset of presets.filter((p) => p.module.id === m)) {
  const src = sourceMap[preset.id]!, file = `${m}-${preset.id}-on-${src}.wav`, ref = wavs.get(`${m}-bypassed-${src}.wav`)!, w = wavs.get(file)!;
  let sibling = "-", siblingDiff = Infinity;
  for (const o of presets.filter((p) => p.module.id === m && p.id !== preset.id && sourceMap[p.id] === src)) { const d = db(diffRms(w, wavs.get(`${m}-${o.id}-on-${src}.wav`)!) / rms(w)); if (d < siblingDiff) { siblingDiff = d; sibling = o.id; } }
  rows.push({ file, module: m, source: src, level: db(rms(w)), peak: db(w.reduce((x, y) => Math.max(x, Math.abs(y)), 0)), diff: db(diffRms(w, ref) / rms(ref)), sibling, siblingDiff, move: centroidMove(w), refMove: centroidMove(ref) });
}
console.log("file | rms dBFS | peak dBFS | diff vs ref (dB re ref) | nearest sibling on same source (diff dB re self) | centroid sd Hz (ref)");
for (const r of rows) console.log(`${r.file} | ${r.level.toFixed(1)} | ${r.peak.toFixed(1)} | ${r.diff.toFixed(1)} | ${r.sibling} ${Number.isFinite(r.siblingDiff) ? r.siblingDiff.toFixed(1) : "n/a"} | ${r.move.toFixed(0)} (${r.refMove.toFixed(0)})`);
fs.writeFileSync(path.join(dir, "manifest.json"), `${JSON.stringify({ bars: 4, bpm: 145, rows }, null, 2)}\n`);
console.log("references: file | rms dBFS | peak dBFS");
for (const [f, w] of wavs) if (f.includes("bypassed")) console.log(`${f} | ${db(rms(w)).toFixed(1)} | ${db(w.reduce((x, y) => Math.max(x, Math.abs(y)), 0)).toFixed(1)}`);
