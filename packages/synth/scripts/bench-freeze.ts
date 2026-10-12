// node --import tsx packages/synth/scripts/bench-freeze.ts [seconds=20] [reps=5]
// Own fixtures and temporary audio only. Reports complete engine load, not descriptor changes.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { median, measureCpu, runner } from "../../synth-dsp/scripts/measure.ts";
import { channelFreezeHash, type FreezeChannel } from "../src/freeze.ts";
import { compileSong } from "../src/engine/compile.ts";
import { songEvents } from "../src/engine/events.ts";
import { decodeWav } from "../src/engine/sampler.ts";
import { installedModules, loadModules, wamDir } from "../src/node/faust.ts";
import { renderSongToFile } from "../src/node/render.ts";
import { Song } from "../src/schema/song.ts";

const seconds = Number(process.argv[2] ?? 20), reps = Number(process.argv[3] ?? 5), SR = 48000;
if (!Number.isFinite(seconds) || seconds < 1 || !Number.isInteger(reps) || reps < 3) throw new Error("Use seconds >= 1 and at least three reps.");
const length = Math.ceil((2 + seconds * reps + 4) * 145 / 60), dir = fs.mkdtempSync(path.join(os.tmpdir(), "bench-freeze-"));
try {
  const song = Song.parse({ schemaVersion: 1, id: "freeze-cpu", title: "Freeze CPU fixture", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
    channels: [{ id: "fx", name: "Psy FX four voices", kind: "instrument", instrument: { nodes: [{ id: "i", module: { id: "psyfx", version: "0.1.0" }, state: { params: { mode: 4 } } }] } }],
    patterns: [{ id: "p", kind: "midi", name: "Four held voices", lengthBeats: length, notes: { fx: Array.from({ length: 4 }, (_, i) => ({ id: `n${i}`, start: 0, duration: length, pitch: 57 + i * 3, velocity: 0.9 })) } }],
    lanes: [{ id: "l", blocks: [{ id: "b", pattern: "p", start: 0, length }] }],
  });
  console.error("Rendering the four-voice fixture to temporary float WAV");
  const rendered = renderSongToFile(song, path.join(dir, "freeze.wav"), { channel: "fx", tailSeconds: 2 });
  const data = decodeWav(fs.readFileSync(rendered.file)), frozen = structuredClone(song);
  (frozen.channels[0] as FreezeChannel).frozen = { asset: { id: "freeze-benchmark", provider: "local-synth", sensitive: false, retention: "temporary" },
    hash: channelFreezeHash(song, "fx"), seconds: rendered.seconds, endBeat: length };
  const infos = installedModules(), liveProgram = compileSong(song, infos), frozenProgram = compileSong(frozen, infos);
  if (frozenProgram.channels.fx!.instrument) throw new Error("Frozen instrument was not bypassed.");
  console.error("Measuring Pro EQ reference before the engine comparison");
  const before = measureCpu(wamDir, "proeq", { seconds, reps });
  const liveRun = runner({ ...liveProgram.program, modules: loadModules(liveProgram.types) }, songEvents(song, liveProgram, 0, length, SR));
  const frozenRun = runner({ ...frozenProgram.program, modules: loadModules(frozenProgram.types), samples: { "freeze-benchmark": data } }, songEvents(frozen, frozenProgram, 0, length, SR));
  const live: number[] = [], frozenRuns: number[] = [], saved: number[] = [];
  for (let i = 0; i < reps; i++) {
    let l: number, f: number;
    if (i % 2 === 0) { l = liveRun(seconds); f = frozenRun(seconds); }
    else { f = frozenRun(seconds); l = liveRun(seconds); }
    live.push(l / (seconds * 1000) * 100); frozenRuns.push(f / (seconds * 1000) * 100); saved.push((l - f) / (seconds * 1000) * 100);
    console.error(`Run ${i + 1}/${reps}: live ${live.at(-1)!.toFixed(3)}%, frozen ${frozenRuns.at(-1)!.toFixed(3)}% of one PC core`);
  }
  const after = measureCpu(wamDir, "proeq", { seconds, reps }), proeq = median([...before.runs, ...after.runs]), scale = 4.335 / proeq;
  console.log(JSON.stringify({ date: new Date().toISOString(), device: os.cpus()[0]?.model, node: process.version,
    instrument: "psyfx", scenario: "Four held voices, mode 4 (Drone); complete compiled channel + master strip, fresh recorded asset through the same strip",
    sampleRate: SR, blockFrames: 128, seconds, reps, renderedSeconds: rendered.seconds, peakDb: rendered.peakDb,
    method: "EngineCore/measure.ts runner, 2 s warm-up per core, alternating live/frozen order, five serial runs; medians. Complete engine timings include common host/mixer overhead. Pro EQ brackets the comparison; phone equivalents use 4.335 / measured Pro EQ PC percent.",
    live: { pcPercent: median(live), phoneEquivalentPercent: median(live) * scale, runs: live },
    frozen: { pcPercent: median(frozenRuns), phoneEquivalentPercent: median(frozenRuns) * scale, runs: frozenRuns },
    saved: { pcPercentagePoints: median(saved), phoneEquivalentPercentagePoints: median(saved) * scale, relativePercent: 100 * (1 - median(frozenRuns) / median(live)) },
    proeq: { pcPercent: proeq, before, after }, descriptorsChanged: false,
  }, null, 2));
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
