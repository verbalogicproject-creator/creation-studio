// Pro Gate presets on the material each is for (the user heard only clicks in the first auditions: their generated source was
// 7 ms tone bursts cut off mid-decay, which click with or without the gate). Source: a synthesized kick, the shipped
// psy-starter hats and clap with a decaying noise tail, a rolling bass and a -60 dB hiss floor; never a user song.
// Also counts clicks the gate adds in absolute level (see clicks()), calibrated per source with a planted 0.02 step.
// node --import tsx packages/synth-dsp/scripts/audition-progate-music.ts [outDir]
import fs from "node:fs";
import path from "node:path";
import { Song, ModulePreset, applyCommands, type Song as SongType } from "../../synth/src/index.ts";
import { renderSongToFile } from "../../synth/src/node/render.ts";
import { encodeWav } from "../../synth/src/core/wav.ts";
import { decodeWav } from "../../synth/src/engine/sampler.ts";
import { builtinKitSample } from "../../synth/src/node/faust.ts";

const SR = 48000, BPM = 145, BEATS = 16, SECONDS = BEATS * 60 / BPM, outDir = path.resolve(process.argv[2] ?? "auditions/progate-music");
fs.mkdirSync(outDir, { recursive: true });
const presets = fs.readdirSync("apps/web/public/presets/progate").sort().map((f) => ModulePreset.parse(JSON.parse(fs.readFileSync(`apps/web/public/presets/progate/${f}`, "utf8"))));
const kit = (name: string) => decodeWav(fs.readFileSync(`apps/web/public/kits/psy-starter/${name}.wav`)).channels[0]!;
const hat = kit("hat-closed"), clap = kit("clap");
const N = Math.ceil(SECONDS * SR), beat = 60 / BPM * SR, six = beat / 4;
let seed = 7;
const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 31 - 1; };
const add = (dst: Float32Array, at: number, src: ArrayLike<number>, gain: number) => { for (let i = 0; i < src.length && at + i < N; i++) dst[at + i]! += src[i]! * gain; };
const kickHit = (seconds: number, decay: number) => { const len = Math.round(seconds * SR), k = new Float32Array(len); let ph = 0; for (let i = 0; i < len; i++) { const t = i / SR; ph += 2 * Math.PI * (45 + 105 * Math.exp(-t * 30)) / SR; k[i] = Math.sin(ph) * Math.exp(-t / decay) * Math.min(1, i / 24) * Math.min(1, (len - i) / 240); } return k; };
const tail = (seconds: number, decay: number, bright = 0.35) => { const len = Math.round(seconds * SR), t = new Float32Array(len); let lp = 0; for (let i = 0; i < len; i++) { lp += bright * (noise() - lp); t[i] = lp * Math.exp(-i / SR / decay) * Math.min(1, i / 480) * Math.min(1, (len - i) / 480); } return t; };
const bassNote = (seconds: number, hz: number, decay: number) => { const len = Math.round(seconds * SR), b = new Float32Array(len); for (let i = 0; i < len; i++) { const t = i / SR; b[i] = (2 * ((t * hz) % 1) - 1) * Math.min(1, t / 0.003) * Math.exp(-t / decay) * Math.min(1, (len - i) / 96); } return b; };
const hiss = (x: Float32Array, level: number) => { for (let n = 0; n < N; n++) x[n]! += level * noise(); };
/** One source per preset, the material that preset is for. Each returns [main, key]. */
const SOURCES: Record<string, () => [Float32Array, Float32Array]> = {
  "kick-tight": () => { const m = new Float32Array(N); for (let b = 0; b < BEATS; b++) add(m, Math.round(b * beat), kickHit(0.4, 0.25), 0.7); return [m, m]; },
  "psy-bass-cut": () => { const m = new Float32Array(N); for (let b = 0; b < BEATS; b++) for (const s of [1, 2, 3]) add(m, Math.round(b * beat + s * six), bassNote(0.3, 49, 0.12), 0.3); hiss(m, 0.002); return [m, m]; },
  "sub-safe": () => { const m = new Float32Array(N); for (let b = 0; b < BEATS; b += 2) { const len = Math.round(beat * 1.2), sub = new Float32Array(len); for (let i = 0; i < len; i++) sub[i] = Math.sin(2 * Math.PI * 41 * i / SR) * Math.min(1, i / 480, (len - i) / 2400); add(m, Math.round(b * beat), sub, 0.5); } hiss(m, 0.002); return [m, m]; },
  "drum-room": () => { const m = new Float32Array(N); for (let b = 0; b < BEATS; b++) { add(m, Math.round(b * beat), kickHit(0.3, 0.12), 0.6); add(m, Math.round(b * beat), tail(0.5, 0.15, 0.15), 0.06); if (b % 2) add(m, Math.round(b * beat), clap, 0.5); } return [m, m]; },
  "gated-verb": () => { const m = new Float32Array(N); for (let b = 1; b < BEATS; b += 2) { add(m, Math.round(b * beat), clap, 0.5); add(m, Math.round(b * beat + 0.005 * SR), tail(1.2, 0.5), 0.15); } return [m, m]; },
  "hat-de-bleed": () => { const m = new Float32Array(N); for (let b = 0; b < BEATS; b++) { add(m, Math.round(b * beat), kickHit(0.3, 0.12), 0.08); for (const s of [1, 2, 3]) add(m, Math.round(b * beat + s * six), hat, s === 2 ? 0.45 : 0.25); } return [m, m]; },
  "noise-floor": () => { const m = new Float32Array(N); for (let b = 0; b < BEATS; b += 4) { const len = Math.round(beat * 2.5), pad = new Float32Array(len); for (let i = 0; i < len; i++) { const t = i / SR; pad[i] = (Math.sin(2 * Math.PI * 220 * t) + .5 * Math.sin(2 * Math.PI * 277 * t) + .4 * Math.sin(2 * Math.PI * 330 * t)) * Math.min(1, t / 0.05, (len - i) / SR / 0.3); } add(m, Math.round(b * beat), pad, 0.2); } hiss(m, 0.003); return [m, m]; },
  "trance-chop": () => { const m = new Float32Array(N), k = new Float32Array(N); for (let n = 0; n < N; n++) { const t = n / SR; m[n] = 0.15 * (Math.sin(2 * Math.PI * 220 * t) + .6 * Math.sin(2 * Math.PI * 330 * t) + .4 * Math.sin(2 * Math.PI * 440 * t)) * Math.min(1, n / 2400, (N - n) / 2400); } for (let b = 0; b < BEATS * 4; b++) add(k, Math.round(b * six), kickHit(0.05, 0.03), 0.7); return [m, k]; },
};
function fixture(): SongType {
  return Song.parse({ schemaVersion: 2, id: "progate-music", title: "Pro Gate musical audition", created: "2026-10-12", updated: "2026-10-12", loop: { enabled: false, start: 0, end: BEATS }, channels: [{ id: "main", name: "Drums and bass", kind: "audio" }, { id: "key", name: "Kick key", kind: "audio", volDb: -96 }], patterns: [{ id: "main", name: "Main", kind: "audio", channel: "main", lengthBeats: BEATS, asset: { id: "main", provider: "local-synth", licence: "Apache-2.0" } }, { id: "key", name: "Key", kind: "audio", channel: "key", lengthBeats: BEATS, asset: { id: "key", provider: "local-synth", licence: "Apache-2.0" } }], lanes: [{ id: "main-lane", blocks: [{ id: "main-block", pattern: "main", start: 0, length: BEATS }] }, { id: "key-lane", blocks: [{ id: "key-block", pattern: "key", start: 0, length: BEATS }] }] });
}
/** Clicks the gate adds, in absolute level: per 1 ms window, the wet's second-difference peak beyond the bypass's
 *  scaled by the window's gain (wet peak / dry peak); counted above -40 dBFS. A smooth gain change adds nearly nothing. */
function clicks(wetFile: string, dryFile: string) {
  const wet = decodeWav(fs.readFileSync(wetFile)).channels[0]!, dry = decodeWav(fs.readFileSync(dryFile)).channels[0]!, W = 48;
  const d2 = (x: Float32Array, i: number) => Math.abs(x[i]! - 2 * x[i - 1]! + x[i - 2]!);
  let count = 0, worst = 0; const at: number[] = [];
  for (let w = 2; w + W < Math.min(wet.length, dry.length); w += W) {
    let pw = 0, pd = 0, aw = 0, ad = 0;
    for (let i = w; i < w + W; i++) { pw = Math.max(pw, d2(wet, i)); pd = Math.max(pd, d2(dry, i)); aw = Math.max(aw, Math.abs(wet[i]!)); ad = Math.max(ad, Math.abs(dry[i]!)); }
    const excess = Math.max(0, pw - pd * Math.min(1, aw / (ad + 1e-12)));
    if (excess > worst) worst = excess;
    if (excess > 0.01) { count++; if (at.length < 5) at.push(+(w / SR).toFixed(3)); }
  }
  return { count, worstDbfs: +(20 * Math.log10(worst + 1e-12)).toFixed(1), firstAtSeconds: at };
}
const rows = [];
const ONLY = process.env.ONLY?.split(","), OVR = JSON.parse(process.env.OVR ?? "{}");
for (const preset0 of presets) {
  if (ONLY && !ONLY.includes(preset0.id)) continue;
  const preset = { ...preset0, params: { ...preset0.params, ...OVR } };
  const [main, key] = (SOURCES[preset.id] ?? SOURCES["drum-room"]!)();
  const assets = new Map([["main", encodeWav([main, main], SR, { format: "f32" })], ["key", encodeWav([key, key], SR, { format: "f32" })]]);
  const address = { owner: { kind: "channel" as const, id: "main" }, patch: "inserts" as const, node: "progate" };
  let wet = applyCommands(fixture(), [{ op: "add_insert", owner: address.owner, patch: "inserts", node: { id: "progate", module: preset.module, params: {} } }, { op: "apply_preset", address, preset }]).song;
  if (preset.params?.key_on === 1 || preset.id === "trance-chop") wet = applyCommands(wet, [{ op: "set_key", address, from: { kind: "channel", id: "key" }, tap: "pre" }]).song;
  const bypass = applyCommands(wet, [{ op: "set_bypass", address, on: true }]).song;
  const opts = { to: BEATS, sampleRate: SR, format: "f32" as const, tailSeconds: 0, resolveSample: (id: string) => assets.get(id) ?? builtinKitSample(id) };
  const wetFile = path.join(outDir, `${preset.id}.wav`), bypassFile = path.join(outDir, `${preset.id}-bypass.wav`);
  renderSongToFile(wet, wetFile, opts); renderSongToFile(bypass, bypassFile, opts);
  const found = clicks(wetFile, bypassFile);
  // Calibration: the same detector must find a 0.02 step planted in this preset's own wet render.
  const planted = path.join(outDir, `${preset.id}-planted.wav`), wav = decodeWav(fs.readFileSync(wetFile)), at = Math.round(N * 0.37);
  for (const c of wav.channels) for (let i = at; i < c.length; i++) c[i]! += 0.02;
  fs.writeFileSync(planted, encodeWav(wav.channels, SR, { format: "f32" }));
  const calib = clicks(planted, bypassFile).count - found.count; fs.rmSync(planted);
  rows.push({ id: preset.id, ...found, detectorFindsPlantedStep: calib > 0 });
}
fs.writeFileSync(path.join(outDir, "clicks.json"), JSON.stringify({ sampleRate: SR, bpm: BPM, beats: BEATS, rows }, null, 2) + "\n");
console.log(JSON.stringify(rows, null, 1));
