// DK1b spike: live monitoring (docs/reviews/how-it-works-2026-10-11.md §7.1). Two questions, on a real song:
//   1. Cost: can the MAIN engine render the whole song in 128-frame blocks fast enough to run at a short
//      render-ahead while a track is armed (option A, the shared graph)? Per-block time against the 2.667 ms quantum.
//   2. Sound: how far is each other option from the shared graph, where the played line goes through the
//      same sends, buses and master limiter as everything else?
//        A  shared graph: the whole song, the line inside it (the reference).
//        B  approximate monitor: the song without the line + the line through its own copy of its chain, sends,
//           buses and the master chain, summed after both limiters.
//        C  today's live path (engine/live.ts): the song without the line + the line dry (its chain and strip only:
//           no sends, no master inserts).
//      Writes A, B and C to ~/Downloads for the user's ear, and prints how far B and C are from A.
//   node --import tsx packages/synth/scripts/spike-live.ts <song.json> <line channel id> [beats]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compileSong, sampleAssets } from "../src/engine/compile.ts";
import { EngineCore } from "../src/engine/core.ts";
import { shiftEvent, songEvents } from "../src/engine/events.ts";
import { liveSong } from "../src/engine/live.ts";
import { decodeWav } from "../src/engine/sampler.ts";
import { installedModules, loadModules, loadSamples } from "../src/node/faust.ts";
import { renderSongToFile } from "../src/node/render.ts";
import { WavSink } from "../src/node/wavsink.ts";
import { Song } from "../src/schema/song.ts";
import { secondsAt } from "../src/time.ts";
import { unroll } from "../src/unroll.ts";

const [file, line, beatsArg] = process.argv.slice(2);
if (!file || !line) throw new Error("usage: spike-live.ts <song.json> <line channel id> [beats]");
const song = Song.parse(JSON.parse(fs.readFileSync(file, "utf8")));
const beats = Number(beatsArg ?? 64), SR = 48000, Q = 128;
if (!song.channels.some((c) => c.id === line)) throw new Error(`No channel ${line}.`);

/** The song with only these channels' notes (the others are silent but keep their chains, sends and buses). */
const onlyNotes = (s: Song, keep: (ch: string) => boolean): Song => ({
  ...s,
  patterns: s.patterns.map((p) => (p.kind === "midi" ? { ...p, notes: Object.fromEntries(Object.entries(p.notes).filter(([ch]) => keep(ch))) } : p)),
});
// The live engine renders only what is played; in a render the line's notes play as the song's do.
const lineDry = (s: Song): Song => { const l = liveSong(s, line)!; return { ...l, patterns: onlyNotes(s, (ch) => ch === line).patterns, lanes: s.lanes }; };

// ---------- 1. cost per block of the whole song ----------
{
  const linear: Song = { ...song, loop: { ...song.loop, enabled: false } };
  const u = unroll(linear);
  const compiled = compileSong(linear, installedModules(), { quality: "hq" });
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types), samples: loadSamples(sampleAssets(linear)) }, SR);
  const frame = (b: number) => Math.round(secondsAt(linear.tempo, b) * SR);
  const frames = frame(beats), out = [new Float32Array(Q), new Float32Array(Q)], times: number[] = [];
  let sent = 0;
  for (let at = 0; at < frames; at += Q) {
    while (sent < beats && frame(sent) <= at + Q) { core.push(songEvents(linear, compiled, sent, sent + 4, SR, u).map((e) => shiftEvent(e, 0))); sent += 4; }
    const t0 = performance.now();
    core.render(at, Q, out);
    times.push(performance.now() - t0);
  }
  const warm = times.slice(200).sort((a, b) => a - b);
  const mean = warm.reduce((s, x) => s + x, 0) / warm.length, budget = (Q / SR) * 1000;
  const pct = (q: number) => warm[Math.min(warm.length - 1, Math.floor(warm.length * q))]!;
  console.log(`Whole song, ${song.channels.length} channels, ${song.buses.length} buses, master [${song.master.inserts.nodes.map((n) => n.module.id).join(", ")}], ${warm.length} blocks:`);
  console.log(`  per 128-frame block: mean ${mean.toFixed(3)} ms (${((100 * mean) / budget).toFixed(1)} % of ${budget.toFixed(2)} ms), p99 ${pct(0.99).toFixed(3)} ms (${((100 * pct(0.99)) / budget).toFixed(1)} %), max ${warm.at(-1)!.toFixed(3)} ms`);
}

// ---------- 2. the three options, rendered ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spike-live-"));
const render = (s: Song, name: string) => {
  const f = path.join(tmp, `${name}.wav`);
  renderSongToFile(s, f, { to: beats, tailSeconds: 1, format: "f32" });
  return decodeWav(fs.readFileSync(f)).channels;
};
const A = render(song, "a");
const rest = render(onlyNotes(song, (ch) => ch !== line), "rest");
const lineFull = render(onlyNotes(song, (ch) => ch === line), "line-full");
const lineToday = render(lineDry(song), "line-dry");
const sum = (x: Float32Array[], y: Float32Array[]) => x.map((c, i) => { const o = new Float32Array(Math.max(c.length, y[i]!.length)); o.set(c); const d = y[i]!; for (let k = 0; k < d.length; k++) o[k]! += d[k]!; return o; });
const B = sum(rest, lineFull), C = sum(rest, lineToday);

const rmsDb = (x: Float32Array[]) => { let s = 0, n = 0; for (const c of x) for (const v of c) { s += v * v; n++; } return 10 * Math.log10(s / n + 1e-30); };
const diff = (x: Float32Array[], y: Float32Array[]) => x.map((c, i) => { const n = Math.min(c.length, y[i]!.length), o = new Float32Array(n); for (let k = 0; k < n; k++) o[k] = c[k]! - y[i]![k]!; return o; });
const peak = (x: Float32Array[]) => Math.max(...x.map((c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
const report = (name: string, x: Float32Array[]) => console.log(`  ${name}: difference from A ${(rmsDb(diff(A, x)) - rmsDb(A)).toFixed(1)} dB below the mix (RMS); peak ${(20 * Math.log10(peak(x))).toFixed(2)} dBFS vs A ${(20 * Math.log10(peak(A))).toFixed(2)} dBFS`);
console.log(`Options for the played line "${line}", ${beats} beats:`);
report("B approximate monitor (own copy of sends, buses and master)", B);
report("C today's live path (dry: no sends, no master inserts)", C);

const dl = path.join(os.homedir(), "Downloads");
const write = (x: Float32Array[], name: string) => {
  const n = Math.min(x[0]!.length, x[1]!.length), f = path.join(dl, name), sink = new WavSink(f, n, SR, "s24", 1);
  for (let at = 0; at < n; at += 4096) { const k = Math.min(4096, n - at); sink.write(x[0]!.subarray(at, at + k), x[1]!.subarray(at, at + k), k); }
  sink.close(); return f;
};
console.log("Written:", [write(A, "dk1b-live-A-shared.wav"), write(B, "dk1b-live-B-approximate.wav"), write(C, "dk1b-live-C-today-dry.wav")].join(", "));
fs.rmSync(tmp, { recursive: true, force: true });
