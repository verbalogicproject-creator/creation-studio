// B16, the kick and bass parity audit: why do the audition files sound better than the app's song?
//   flock /root/projects/.heavy.lock npx tsx apps/web/scripts/parity-kickbass.ts
// Renders 4 bars at 145 BPM of (a) the audition's chain and bass sets, exactly as packages/synth-dsp/scripts/audition-a4.ts does it (kick and bass
// straight into two strips, no inserts, velocity 105), (b) the app's template song with the drums muted, then the same song with one stage
// removed at a time, (c) crossovers: the template with the audition's bass sets, the audition chain with the template's values. Then measures each
// render (ffmpeg ebur128 and band levels; peak, crest and the envelope of one 1/16 bass note read from the samples) and null-tests the pairs that
// should be identical. Read-only on engine code; writes only to apps/web/scripts/out/parity/ (git-ignored) and prints a JSON summary.
//
// Everything is rendered stereo float; the "ears" folder holds 16-bit copies at one matched integrated loudness for listening.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { psyPattern } from "../../../packages/synth/src/core/patterns/psy.ts";
import { encodeWav } from "../../../packages/synth/src/core/wav.ts";
import { EngineCore, type EngineEvent, type Program } from "../../../packages/synth/src/engine/core.ts";
import { loadModules } from "../../../packages/synth/src/node/faust.ts";
import { renderSongToFile } from "../../../packages/synth/src/node/render.ts";
import type { Song } from "../../../packages/synth/src/schema/song.ts";
import { PSY_BASS_PARAMS, psyTemplate } from "../src/pages/Synth/template.ts";

const SR = 48000, BPM = 145, BEAT = 60 / BPM, BARS = 4, TAIL = 0.5;
const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "out/parity");
const RAW = path.join(OUT, "raw"), EARS = path.join(OUT, "ears");
for (const d of [RAW, EARS]) fs.mkdirSync(d, { recursive: true });

// ---- the audition sets, copied from audition-a4.ts (the factory Sounds "rolling" and "punchy", link on) ----
const common = { sync: 1, hold: 0.025, attack: 0.001, reso: 0.4 };
export const AUD: Record<string, Record<string, number>> = {
  punchy: { ...common, sync_decay: 0.25, sync_release: 0.1, sustain: 0.1, cutoff: 200, env_amount: 3200, fenv_hold: 0.02, filter_decay: 0.04, env_link: 1 },
  rolling: { ...common, sync_decay: 0.5, sync_release: 0.25, sustain: 0.35, cutoff: 250, env_amount: 2200, fenv_hold: 0.02, filter_decay: 0.09, env_link: 1 },
};
const KICK_APP = { decay: 0.12 };

/** The proposal (step 4): what a NEW song would start with. Filled in from the measurements; see the report. */
export const PROPOSAL = { bass: { ...AUD.rolling! }, kick: { ...KICK_APP }, duckDb: 3, drumsDb: -12, comp: false, limiter: true, eq: true };

// ---- audition-style render ----
type Note = { start: number; duration: number; pitch: number; velocity?: number }; // beats; velocity 0..1 (audition: 105/127)
const fr = (beats: number) => Math.round(beats * BEAT * SR);
const pat = psyPattern({ root: "G1", bars: BARS, style: "roll", idPrefix: "a" });
const notesOf = (ns: typeof pat.bass, flatVel: boolean): Note[] => ns.map((n) => ({ start: n.start, duration: n.duration, pitch: n.pitch, velocity: flatVel ? 105 / 127 : n.velocity }));

function events(key: string, notes: Note[], flatVel: number | undefined): EngineEvent[] {
  const ev: EngineEvent[] = [];
  for (const n of notes) {
    const vel = flatVel ?? Math.max(1, Math.min(127, Math.round((n.velocity ?? 1) * 127)));
    ev.push({ frame: fr(n.start), key, midi: [0x90, n.pitch, vel] });
    ev.push({ frame: fr(n.start + n.duration), key, midi: [0x80, n.pitch, 0] });
  }
  return ev;
}

function auditionRender(o: { bass: Record<string, number>; kick: Record<string, number>; withKick: boolean; flat: boolean; kickPitch?: number }): [Float32Array, Float32Array] {
  const program: Program = {
    modules: loadModules(["kick", "psybass"]), buffers: 3, output: 2,
    units: [
      { kind: "instrument", key: "k", type: "kick", voices: 2, out: 0 },
      { kind: "instrument", key: "b", type: "psybass", voices: 4, out: 1 },
      { kind: "clear", buf: 2 },
      { kind: "strip", key: "ks", in: 0, out: 2, gainDb: 0 },
      { kind: "strip", key: "bs", in: 1, out: 2, gainDb: -3 },
    ],
    params: { k: o.kick, b: o.bass },
  };
  const core = new EngineCore(program, SR);
  const kicks = o.withKick ? events("k", notesOf(pat.kick, o.flat).map((n) => ({ ...n, pitch: o.kickPitch ?? 36 })), o.flat ? 105 : undefined) : [];
  core.push([...kicks, ...events("b", notesOf(pat.bass, o.flat), o.flat ? 105 : undefined), { frame: 0, key: "b", param: "bpm", value: BPM, rampFrames: 0 }]);
  const len = Math.round((BARS * 4 * BEAT + TAIL) * SR);
  const out = [new Float32Array(len), new Float32Array(len)];
  for (let at = 0; at < len; at += 512) core.render(at, Math.min(512, len - at), out, at);
  return [out[0]!, out[1]!];
}

// ---- song renders (the app's engine path) ----
function readF32(file: string): [Float32Array, Float32Array] {
  const b = fs.readFileSync(file);
  const n = (b.length - 44) / 8;
  const l = new Float32Array(n), r = new Float32Array(n);
  for (let i = 0; i < n; i++) { l[i] = b.readFloatLE(44 + i * 8); r[i] = b.readFloatLE(48 + i * 8); }
  return [l, r];
}
const clone = (s: Song): Song => structuredClone(s);
function songRender(name: string, song: Song): [Float32Array, Float32Array] {
  const file = path.join(RAW, `${name}.wav`);
  renderSongToFile(song, file, { from: 0, to: BARS * 4, tailSeconds: TAIL, format: "f32", sampleRate: SR });
  return readF32(file);
}

// Song edits. Each returns a changed copy of the template.
type Edit = (s: Song) => void;
const ch = (s: Song, id: string) => s.channels.find((c) => c.id === id)!;
const setBass = (p: Record<string, number>): Edit => (s) => { ch(s, "bass").instrument!.nodes[0]!.state.params = { ...p }; };
const setKick = (p: Record<string, number>): Edit => (s) => { ch(s, "kick").instrument!.nodes[0]!.state.params = { ...p }; };
const drumsOff: Edit = (s) => { ch(s, "drums").mute = true; };
const kickMute: Edit = (s) => { ch(s, "kick").mute = true; };
const noComp: Edit = (s) => { for (const n of ch(s, "bass").inserts.nodes) if (n.module.id === "comp") n.bypass = true; };
const compOn: Edit = (s) => { for (const n of ch(s, "bass").inserts.nodes) if (n.module.id === "comp") n.bypass = false; };
const noEq: Edit = (s) => { for (const c of s.channels) for (const n of c.inserts.nodes) if (n.module.id === "eq3") n.bypass = true; };
const noDuck: Edit = (s) => { delete ch(s, "bass").duckFrom; };
const noSends: Edit = (s) => { for (const c of s.channels) c.sends = []; };
const noLimiter: Edit = (s) => { for (const n of s.master.inserts.nodes) if (n.module.id === "limiter") n.bypass = true; };
const vol0: Edit = (s) => { for (const c of s.channels) c.volDb = 0; };
const flatVelocity: Edit = (s) => { for (const p of s.patterns) if (p.kind === "midi") for (const ns of Object.values(p.notes)) for (const n of ns) n.velocity = 105 / 127; };
/** 4 bars of the template: its pattern is one bar looped, so the first 16 beats are the same bar four times. */
const bare: Edit[] = [noComp, noEq, noDuck, noSends, noLimiter];
/** The kick notes' pitch (the template's pattern plays C3 = 48; the audition plays 36). */
const kickPitch = (p: number): Edit => (s) => { for (const pt of s.patterns) if (pt.kind === "midi") for (const n of pt.notes.kick ?? []) n.pitch = p; };
const make = (...edits: Edit[]) => { const s = clone(psyTemplate()); for (const e of [drumsOff, ...edits]) e(s); return s; };

type Render = { name: string; group: string; l: Float32Array; r: Float32Array; bassOnly: boolean };
const renders: Render[] = [];
const add = (name: string, group: string, bassOnly: boolean, [l, r]: [Float32Array, Float32Array]) => { renders.push({ name, group, l, r, bassOnly }); process.stderr.write(`rendered ${name}\n`); };

const bassOnlyToo = (name: string, group: string, song: Song, bassOnlyEdits: Edit[] = [kickMute]) => {
  add(name, group, false, songRender(name, song));
  const s = clone(song);
  for (const e of bassOnlyEdits) e(s);
  add(`${name}-bass`, group, true, songRender(`${name}-bass`, s));
};

// (a) the audition
for (const set of ["rolling", "punchy"] as const) {
  add(`a-${set}`, "audition", false, auditionRender({ bass: AUD[set]!, kick: {}, withKick: true, flat: true }));
  add(`a-${set}-bass`, "audition", true, auditionRender({ bass: AUD[set]!, kick: {}, withKick: false, flat: true }));
}
// (c, second half) the audition chain with the template's values: parameters only
add("a-template-params", "audition chain, template values", false, auditionRender({ bass: PSY_BASS_PARAMS, kick: KICK_APP, withKick: true, flat: true }));
add("a-template-params-bass", "audition chain, template values", true, auditionRender({ bass: PSY_BASS_PARAMS, kick: KICK_APP, withKick: false, flat: true }));
add("a-template-params-appvel", "audition chain, template values", false, auditionRender({ bass: PSY_BASS_PARAMS, kick: KICK_APP, withKick: true, flat: false, kickPitch: 48 }));
// (b) the app as it is, and one stage removed at a time
bassOnlyToo("s00-template", "app", make());
add("s01-comp-on", "app", false, songRender("s01-comp-on", make(compOn)));
add("s02-no-eq", "app", false, songRender("s02-no-eq", make(noEq)));
add("s03-no-duck", "app", false, songRender("s03-no-duck", make(noDuck)));
add("s04-no-sends", "app", false, songRender("s04-no-sends", make(noSends)));
add("s05-no-limiter", "app", false, songRender("s05-no-limiter", make(noLimiter)));
add("s06-volumes-0db", "app", false, songRender("s06-volumes-0db", make(vol0)));
add("s07-flat-velocity", "app", false, songRender("s07-flat-velocity", make(flatVelocity)));
bassOnlyToo("s08-bare", "app", make(...bare));
// (c, first half) the template with the audition's bass sets: parameters only (chain as it is), and both bare
for (const set of ["rolling", "punchy"] as const) {
  bassOnlyToo(`s09-template-${set}-params`, "template chain, audition values", make(setBass(AUD[set]!)));
  // The wiring check: chain bare (volumes kept: bass -3 dB, as in the audition), audition values, flat velocity, kick pitch 36: should null against a-<set>.
  bassOnlyToo(`s10-bare-${set}-params-flatvel`, "bare chain, audition values", make(...bare, setBass(AUD[set]!), flatVelocity, kickPitch(36)));
}
// The factory Sound files themselves (they omit fenv_hold and filter_decay on the "link" sets): do they sound like the audition set?
for (const set of ["rolling", "punchy"] as const) {
  const sound = JSON.parse(fs.readFileSync(path.join(here, `../public/sounds/psybass/bass-${set}-link.json`), "utf8")) as { params: Record<string, number> };
  add(`s13-bare-factory-${set}-link`, "bare chain, factory Sound", false, songRender(`s13-bare-factory-${set}-link`, make(...bare, setBass(sound.params), flatVelocity, kickPitch(36))));
}
add("s11-bare-rolling-kick48", "bare chain, audition values", false, songRender("s11-bare-rolling-kick48", make(...bare, setBass(AUD.rolling!), flatVelocity)));
add("s12-bare-volumes-0db", "app", false, songRender("s12-bare-volumes-0db", make(...bare, vol0)));
// The audition files as delivered: peak-normalised to 0.89 and left channel only (audition-a4's `write`), here as dual mono, which is how a phone plays a mono file.
for (const set of ["rolling", "punchy"] as const) {
  const [l] = auditionRender({ bass: AUD[set]!, kick: {}, withKick: true, flat: true });
  const pk = l.reduce((m, v) => Math.max(m, Math.abs(v)), 0), g = pk > 0.89 ? 0.89 / pk : 1;
  const d = l.map((v) => v * g);
  add(`a-${set}-delivered`, "audition as delivered", false, [d, d]);
}
// the song as the user hears it in the app: the Drum Kit's groove (hats on every 16th, snare, clap) on top
add("s20-template-with-drums", "app with drums", false, songRender("s20-template-with-drums", clone(psyTemplate())));
{
  const s0 = clone(psyTemplate());
  noLimiter(s0);
  add("s22-with-drums-no-limiter", "app with drums", false, songRender("s22-with-drums-no-limiter", s0));
  // How far down must the drums go for the mix to need no limiter? (no limiter, drums at -6, -9, -12 dB)
  for (const d of [-6, -9, -12]) {
    const sd = clone(psyTemplate());
    noLimiter(sd);
    ch(sd, "drums").volDb = d;
    add(`s23-drums${d}-no-limiter`, "app with drums", false, songRender(`s23-drums${d}-no-limiter`, sd));
  }
  const s = clone(psyTemplate());
  setBass(AUD.rolling!)(s);
  add("s21-rolling-params-with-drums", "app with drums", false, songRender("s21-rolling-params-with-drums", s));
}
// the proposal (a new song as it should start)
{
  const P = PROPOSAL;
  const edits: Edit[] = [setBass(P.bass), setKick(P.kick)];
  if (P.duckDb === 0) edits.push(noDuck); else edits.push((s) => { ch(s, "bass").duckFrom!.depthDb = P.duckDb; });
  if (!P.comp) edits.push(noComp);
  if (!P.limiter) edits.push(noLimiter);
  if (!P.eq) edits.push(noEq);
  bassOnlyToo("p-proposal", "proposal", make(...edits));
  // The proposal with the drums on (the Drum Kit lowered so the master limiter is not the thing shaping the kick and bass).
  const withDrums = clone(psyTemplate());
  for (const e of edits) e(withDrums);
  ch(withDrums, "drums").volDb = P.drumsDb;
  add("p-proposal-with-drums", "proposal", false, songRender("p-proposal-with-drums", withDrums));
}

// ---- measuring ----
const mono = (r: Render) => { const m = new Float32Array(r.l.length); for (let i = 0; i < m.length; i++) m[i] = (r.l[i]! + r.r[i]!) / 2; return m; };
const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const rms = (x: Float32Array) => { let s = 0; for (const v of x) s += v * v; return Math.sqrt(s / Math.max(1, x.length)); };
const peak = (a: Float32Array, b: Float32Array) => { let p = 0; for (let i = 0; i < a.length; i++) p = Math.max(p, Math.abs(a[i]!), Math.abs(b[i]!)); return p; };
const ff = (file: string, af: string) => spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", af, "-f", "null", "-"], { encoding: "utf8" }).stderr;
const BANDS: [string, number | null, number | null][] = [["sub<60", null, 60], ["60-120", 60, 120], ["120-300", 120, 300], ["300-2k", 300, 2000], [">2k", 2000, null]];
function bandsOf(file: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [name, lo, hi] of BANDS) {
    const f = [lo === null ? "" : `highpass=f=${lo}:poles=2`, hi === null ? "" : `lowpass=f=${hi}:poles=2`].filter(Boolean).join(",");
    const txt = ff(file, `${f},astats=metadata=0`);
    const overall = txt.slice(txt.indexOf("Overall"));
    out[name] = Number(/RMS level dB:\s*(-?[\d.inf]+)/.exec(overall)?.[1] ?? NaN);
  }
  return out;
}
function loudness(file: string) {
  const txt = ff(file, "ebur128=peak=true");
  const summary = txt.slice(txt.lastIndexOf("Summary:"));
  return { lufs: Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1] ?? NaN), truePeak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)?.[1] ?? NaN) };
}

/** The envelope of one bass note: 1 ms peak blocks from the note-on. Mean over the full-velocity notes of beats 4..15 (the second 16th of a beat: pattern steps 2). */
function noteEnvelope(m: Float32Array) {
  const blk = Math.round(SR / 1000), step = fr(0.25);
  const rows: { attack: number; atHoldEnd: number; t20: number; spill: number; peakDb: number }[] = [];
  for (let beat = 4; beat < 16; beat++) {
    const t0 = fr(beat + 0.5);
    const env: number[] = [];
    for (let i = 0; i < step; i += blk) { let p = 0; for (let j = i; j < Math.min(step, i + blk); j++) p = Math.max(p, Math.abs(m[t0 + j] ?? 0)); env.push(p); }
    const top = Math.max(...env), pk = env.indexOf(top);
    const attack = env.findIndex((v) => v >= top * 0.9);
    const t20 = env.findIndex((v, i) => i > pk && v <= top * 0.1);
    const endMs = Math.round((step / SR) * 1000);
    const lastBlocks = env.slice(-6, -1);
    rows.push({ attack, atHoldEnd: db(env[26] ?? 0) - db(top), t20: t20 < 0 ? endMs : t20, spill: db(Math.max(...lastBlocks)) - db(top), peakDb: db(top) });
  }
  const mean = (k: keyof (typeof rows)[0]) => rows.reduce((a, r) => a + r[k], 0) / rows.length;
  return { attackMs: mean("attack"), levelAtHoldEndDb: mean("atHoldEnd"), msTo20dB: mean("t20"), levelBeforeNextStepDb: mean("spill"), notePeakDb: mean("peakDb"), stepMs: (step / SR) * 1000 };
}

const results: Record<string, unknown>[] = [];
for (const r of renders) {
  const file = path.join(RAW, `${r.name}.wav`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, encodeWav([r.l, r.r], SR, { format: "f32" }));
  const m = mono(r);
  const ld = loudness(file), bands = bandsOf(file);
  const pk = peak(r.l, r.r), tot = rms(m);
  results.push({
    name: r.name, group: r.group, bassOnly: r.bassOnly, lufs: ld.lufs, truePeakDb: ld.truePeak, samplePeakDb: db(pk), rmsDb: db(tot), crestDb: db(pk) - db(rms(r.l)),
    bandsDb: bands, bandsRelTotalDb: Object.fromEntries(Object.entries(bands).map(([k, v]) => [k, v - db(rms(r.l))])),
    ...(r.bassOnly ? { note: noteEnvelope(m) } : {}),
  });
}

// null tests: [a, b] should be identical (or show exactly what the stage does)
const byName = new Map(renders.map((r) => [r.name, r]));
function nullDb(a: string, b: string) {
  const x = byName.get(a)!, y = byName.get(b)!;
  const n = Math.min(x.l.length, y.l.length);
  let d = 0, ref = 0, maxd = 0;
  for (let i = 0; i < n; i++) for (const [p, q] of [[x.l[i]!, y.l[i]!], [x.r[i]!, y.r[i]!]] as const) { const e = p - q; d += e * e; ref += p * p; maxd = Math.max(maxd, Math.abs(e)); }
  return { a, b, differenceDb: maxd === 0 ? "bit-identical" : Number((10 * Math.log10(d / Math.max(ref, 1e-30))).toFixed(1)), maxDiffDb: maxd === 0 ? null : Number(db(maxd).toFixed(1)) };
}
const pairs: [string, string][] = [
  ["s00-template", "s02-no-eq"], ["s00-template", "s04-no-sends"], ["s00-template", "s03-no-duck"], ["s00-template", "s05-no-limiter"], ["s00-template", "s06-volumes-0db"], ["s00-template", "s01-comp-on"], ["s00-template", "s07-flat-velocity"], ["s00-template", "s08-bare"],
  ["s10-bare-rolling-params-flatvel", "a-rolling"], ["s10-bare-punchy-params-flatvel", "a-punchy"], ["s10-bare-rolling-params-flatvel-bass", "a-rolling-bass"], ["s10-bare-punchy-params-flatvel-bass", "a-punchy-bass"],
  ["s13-bare-factory-rolling-link", "a-rolling"], ["s13-bare-factory-punchy-link", "a-punchy"], ["s20-template-with-drums", "s22-with-drums-no-limiter"], ["s11-bare-rolling-kick48", "a-rolling"], ["s00-template", "s12-bare-volumes-0db"], ["p-proposal", "s09-template-rolling-params"],
  ["s08-bare", "a-template-params-appvel"], ["a-template-params", "a-template-params-appvel"],
];
const nulls = pairs.filter(([a, b]) => byName.has(a) && byName.has(b)).map(([a, b]) => nullDb(a, b));

// ears: 16-bit copies at one integrated loudness (the audition's rolling), peak held under -1 dBFS
const target = (results.find((r) => r.name === "a-rolling") as { lufs: number }).lufs;
for (const r of renders) {
  if (r.bassOnly) continue;
  const res = results.find((x) => x.name === r.name) as { lufs: number; samplePeakDb: number };
  const gainDb = Math.min(target - res.lufs, -1 - res.samplePeakDb);
  const g = 10 ** (gainDb / 20);
  fs.writeFileSync(path.join(EARS, `${r.name}.wav`), encodeWav([r.l.map((v) => v * g), r.r.map((v) => v * g)], SR, { format: "s16" }));
  (res as Record<string, unknown>).earsGainDb = Number(gainDb.toFixed(2));
}
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ results, nulls, targetLufs: target }, null, 1));
console.log(JSON.stringify({ nulls }, null, 1));
for (const r of results as { name: string; lufs: number; truePeakDb: number; crestDb: number; bandsRelTotalDb: Record<string, number>; note?: Record<string, number> }[]) {
  console.log(r.name.padEnd(42), `I ${r.lufs.toFixed(1)}  TP ${r.truePeakDb.toFixed(1)}  crest ${r.crestDb.toFixed(1)}  `, Object.entries(r.bandsRelTotalDb).map(([k, v]) => `${k} ${v.toFixed(1)}`).join("  "), r.note ? ` | atk ${r.note.attackMs.toFixed(1)}ms hold ${r.note.levelAtHoldEndDb.toFixed(1)}dB t-20 ${r.note.msTo20dB.toFixed(1)}ms spill ${r.note.levelBeforeNextStepDb.toFixed(1)}dB peak ${r.note.notePeakDb.toFixed(1)}` : "");
}
