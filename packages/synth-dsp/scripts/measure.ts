// The CPU cost of one module instance in the real engine (EngineCore, one shared WASM memory), in
// Node, as a share of ONE core: 100 means one instance needs a whole core at 48 kHz.
//
// Method. The engine renders 128-frame blocks (the audio worklet's quantum). An instrument is
// measured with `voices` notes held (a held note never lets its voice sleep, so the DSP runs every
// sample) against the same program with no note (every voice asleep: the engine's own cost); the
// difference divided by the voices is one voice. An effect is measured behind one held PsyBass note,
// against that note alone. Both programs are built once, warmed up for 2 s of audio so the JIT has
// run, then timed in alternation (held, idle, held, idle...) so both see the same thermal state and
// core, for `reps` runs of `seconds` of audio each. The result is the median over the runs of
// (held - idle) / audio time. This phone is noisy (LABS 21, 22: single runs differ by 5-10% and short
// runs mislead), so the runs are long and the median is what is recorded.
import fs from "node:fs";
import path from "node:path";
import { EngineCore, type EngineEvent, type ModuleCode, type Program } from "../../synth/src/engine/core.ts";

const SR = 48000;
const CHUNK = 128;

export type Cpu = {
  /** Percent of one core for one voice (instrument) or one instance (effect). */
  percentOfCore: number;
  per: "voice" | "instance";
  runs: number[];
  seconds: number;
  sampleRate: number;
  blockFrames: number;
  device: string;
  date: string;
  method: string;
};

export type MeasureOptions = { seconds?: number; reps?: number; voices?: number; params?: Record<string, number> };

export const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

export const deviceNote = () => process.env.STUDIO_DEVICE ?? `${process.arch === "arm64" ? "arm64 phone" : process.arch}, Node ${process.versions.node.split(".")[0]}`;

function load(dir: string, type: string): ModuleCode & { instrument: boolean; voices: number } {
  const d = path.join(dir, type), desc = JSON.parse(fs.readFileSync(path.join(d, "descriptor.json"), "utf8"));
  return {
    module: new WebAssembly.Module(fs.readFileSync(path.join(d, desc.sharedModule))),
    meta: JSON.parse(fs.readFileSync(path.join(d, "dsp-meta.json"), "utf8")),
    instrument: !!desc.isInstrument,
    voices: desc.faustMeta?.voices ?? 0,
  };
}

/** A warmed-up core; the returned function renders `seconds` more and gives the wall time in ms. */
export function runner(program: Program, events: EngineEvent[]) {
  const core = new EngineCore(program, SR);
  core.push(events);
  const out = [new Float32Array(CHUNK), new Float32Array(CHUNK)];
  let at = 0;
  const run = (s: number) => { for (const end = at + Math.round(s * SR); at < end; at += CHUNK) core.render(at, CHUNK, out); };
  run(2);
  return (seconds: number) => {
    const t0 = performance.now();
    run(seconds);
    return performance.now() - t0;
  };
}

const held = (voices: number, base: number): EngineEvent[] => Array.from({ length: voices }, (_, v) => ({ frame: 0, key: "i", midi: [0x90, base + v * 2, 110] }));

/** Measure the module `type` in the module folder `dir` (apps/web/public/wam). */
export function measureCpu(dir: string, type: string, opts: MeasureOptions = {}): Cpu {
  const seconds = opts.seconds ?? 20, reps = Math.max(3, opts.reps ?? 5);
  const me = load(dir, type);
  let heldRun: (s: number) => number, idleRun: (s: number) => number, n: number;
  if (me.instrument) {
    n = Math.max(1, Math.min(opts.voices ?? 8, me.voices));
    const prog: Program = { modules: { [type]: me }, buffers: 1, output: 0, units: [{ kind: "instrument", key: "i", type, voices: n, out: 0 }], params: { i: { sustain: 1, ...(type === "perc" ? { choke_group: 0 } : {}), ...opts.params } } };
    heldRun = runner(prog, held(n, type === "kick" ? 36 : 31));
    idleRun = runner(prog, []);
  } else {
    // Behind one held PsyBass note; the note alone is the base.
    n = 1;
    const modules = { psybass: load(dir, "psybass"), [type]: me };
    const src = { kind: "instrument" as const, key: "i", type: "psybass", voices: 1, out: 0 };
    heldRun = runner({ modules, buffers: 2, output: 1, units: [src, { kind: "effect", key: "z", type, in: [0], out: 1 }], params: { i: { sustain: 1 }, z: opts.params ?? {} } }, held(1, 31));
    idleRun = runner({ modules: { psybass: modules.psybass }, buffers: 1, output: 0, units: [src], params: { i: { sustain: 1 } } }, held(1, 31));
  }
  const runs: number[] = [];
  for (let r = 0; r < reps; r++) {
    const a = heldRun(seconds), b = idleRun(seconds);
    runs.push(Math.round(((a - b) / (seconds * 1000)) * 100 / n * 1000) / 1000);
  }
  return {
    percentOfCore: median(runs), per: me.instrument ? "voice" : "instance", runs, seconds, sampleRate: SR, blockFrames: CHUNK,
    device: deviceNote(), date: new Date().toISOString().slice(0, 10),
    method: me.instrument
      ? `EngineCore in Node, ${n} held notes minus the same program asleep, divided by ${n}; ${reps} alternating runs of ${seconds} s after a 2 s warm-up, median`
      : `EngineCore in Node, the effect behind one held PsyBass note minus that note alone; ${reps} alternating runs of ${seconds} s after a 2 s warm-up, median`,
  };
}
