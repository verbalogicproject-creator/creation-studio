// CPU cost of the committed Faust modules inside the real engine (EngineCore, one shared WASM
// memory), in Node. Reports "percent of one core" per PsyBass voice, per Kick voice and per Zita
// instance: held notes (so no voice sleeps), a warm-up so the JIT has run, then timed repetitions.
// This phone is noisy (single runs differ by 5-10%, and it may move the process between a big and a
// small core), so a number alone means little: compare two module sets.
//
//   node --import tsx packages/synth-dsp/scripts/bench-modules.ts
//   node --import tsx packages/synth-dsp/scripts/bench-modules.ts --against /some/older/wam
//
// With --against, the same work runs on both module sets, alternating A B A B inside one process, so
// both see the same thermal state and core; the median of the per-repetition ratios is the number to
// trust. Options: --seconds 10 --reps 3 --modules psybass,psybass-moog,kick,zita
import fs from "node:fs";
import path from "node:path";
import { EngineCore, type EngineEvent, type ModuleCode, type Program } from "../../synth/src/engine/core.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

const SR = 48000;
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const seconds = Number(arg("seconds") ?? 10), reps = Number(arg("reps") ?? 3);
const wanted = new Set((arg("modules") ?? "psybass,psybass-moog,kick,zita").split(","));
const against = arg("against");
const CHUNK = 512;

const loadFrom = (dir: string, types: string[]): Record<string, ModuleCode> =>
  Object.fromEntries(types.map((type) => {
    const d = path.join(dir, type), desc = JSON.parse(fs.readFileSync(path.join(d, "descriptor.json"), "utf8"));
    return [type, { module: new WebAssembly.Module(fs.readFileSync(path.join(d, desc.sharedModule))), meta: JSON.parse(fs.readFileSync(path.join(d, "dsp-meta.json"), "utf8")) }];
  }));
const TYPES = ["kick", "psybass", "psybass-moog", "zita"];
const sets = [{ name: "now", modules: loadFrom(wamDir, TYPES) }, ...(against ? [{ name: "against", modules: loadFrom(against, TYPES) }] : [])];

/** A warmed-up core that renders `seconds` more on demand and returns the wall time in ms. */
function runner(program: Program, events: EngineEvent[]) {
  const core = new EngineCore(program, SR);
  core.push(events);
  const out = [new Float32Array(CHUNK), new Float32Array(CHUNK)];
  let at = 0;
  const run = (s: number) => {
    for (const end = at + Math.round(s * SR); at < end; at += CHUNK) core.render(at, CHUNK, out);
  };
  run(2);
  return () => {
    const t0 = performance.now();
    run(seconds);
    return performance.now() - t0;
  };
}

/** Wall time (ms) of every repetition, per module set; the sets alternate within each repetition. */
function measure(build: (modules: Record<string, ModuleCode>) => Program, events: EngineEvent[]): number[][] {
  const runs = sets.map((s) => runner(build(s.modules), events));
  const times = sets.map(() => [] as number[]);
  for (let r = 0; r < reps; r++) runs.forEach((run, i) => times[i]!.push(run()));
  return times;
}
const best = (ms: number[]) => Math.min(...ms);
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const pct = (ms: number) => (ms / (seconds * 1000)) * 100;

const held = (voices: number, base: number): EngineEvent[] => Array.from({ length: voices }, (_, v) => ({ frame: 0, key: "i", midi: [0x90, base + v * 2, 110] }));
const inst = (type: string, voices: number) => (modules: Record<string, ModuleCode>): Program => ({ modules, buffers: 1, output: 0, units: [{ kind: "instrument", key: "i", type, voices, out: 0 }], params: { i: { sustain: 1 } } });

/** The cost of `units` above `base` (best-of over repetitions, percent of a core, per unit) for each set, and now/against. */
function report(label: string, what: string, total: number[][], base: number[][], units: number) {
  const per = total.map((t, i) => pct(best(t) - best(base[i]!)) / units);
  const line = per.map((x, i) => `${sets[i]!.name} ${x.toFixed(3)}`).join("   ");
  const ratios = against ? total[0]!.map((t, r) => (t - best(base[0]!)) / (total[1]![r]! - best(base[1]!))) : [];
  console.log(`${label.padEnd(12)} ${line}  % of a core ${what}${against ? `   now/against: best-of ${(per[0]! / per[1]!).toFixed(3)}, median of ${reps} pairs ${median(ratios).toFixed(3)}` : ""}`);
}

console.log(`now = ${wamDir}${against ? `\nagainst = ${against}` : ""}\n${seconds} s per run after 2 s warm-up, ${reps} repetitions`);
const idle = measure(inst("psybass", 8), []); // every voice asleep: the engine's own cost
for (const [type, voices, base] of [["psybass", 8, 31], ["psybass-moog", 8, 31], ["kick", 2, 36]] as const) {
  if (!wanted.has(type)) continue;
  report(type, `per voice (${voices} held)`, measure(inst(type, voices), held(voices, base)), idle, voices);
}
if (wanted.has("zita")) {
  // Zita behind one held bass voice, minus that voice alone; and Zita on silence.
  const chain = (modules: Record<string, ModuleCode>): Program => ({
    modules, buffers: 2, output: 1,
    units: [{ kind: "instrument", key: "i", type: "psybass", voices: 1, out: 0 }, { kind: "effect", key: "z", type: "zita", in: [0], out: 1 }],
    params: { i: { sustain: 1 } },
  });
  report("zita", "per instance, live input", measure(chain, held(1, 31)), measure(inst("psybass", 1), held(1, 31)), 1);
  report("zita", "per instance, silent input", measure(chain, []), idle, 1);
}
