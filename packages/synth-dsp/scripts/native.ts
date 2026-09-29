// The descriptor of the native modules (modules the engine core runs itself, not as WASM): today the Drum Kit.
// It has the same fields as a Faust module's descriptor.json (parameters, latency, licence, measured CPU) so the
// panels and the licence audit read it the same way; `native` says the engine core runs it, and there is no WASM
// file and no import list. Written by build.ts, which measures the CPU when asked.
import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { EngineEvent, Program } from "../../synth/src/engine/core.ts";
import { PAD_BASE_NOTE, PAD_COUNT, PAD_PARAMS } from "../../synth/src/engine/sampler.ts";
import { deviceNote, median, runner, type Cpu } from "./measure.ts";
import { OWN } from "./licence.ts";

const SR = 48000;

/** Sounding voices of the Drum Kit in the real engine core, as a share of one core (worst case: stereo samples, filter on, resampled). */
export function measureSamplerCpu(opts: { seconds?: number; reps?: number; voices?: number } = {}): Cpu {
  const seconds = opts.seconds ?? 10, reps = Math.max(3, opts.reps ?? 5), n = Math.min(opts.voices ?? PAD_COUNT, PAD_COUNT);
  const len = SR * (seconds * reps + 6);
  let seed = 1;
  const noise = () => Float32Array.from({ length: len }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 4294967296) * 0.5 - 0.25; });
  const params: Record<string, number> = {};
  for (let p = 1; p <= PAD_COUNT; p++) { params[`pad${p}/cutoff`] = 8000; params[`pad${p}/tune`] = 3; }
  const program: Program = {
    modules: {}, buffers: 1, output: 0,
    units: [{ kind: "sampler", key: "i", type: "drumkit", out: 0, pads: Array(PAD_COUNT).fill("noise") }],
    samples: { noise: { rate: SR, channels: [noise(), noise()] } },
    params: { i: params },
  };
  const events: EngineEvent[] = Array.from({ length: n }, (_, v) => ({ frame: 0, key: "i", midi: [0x90, PAD_BASE_NOTE + v, 110] }));
  const heldRun = runner(program, events), idleRun = runner(program, []);
  const runs: number[] = [];
  for (let r = 0; r < reps; r++) {
    const a = heldRun(seconds), b = idleRun(seconds);
    runs.push(Math.round(((a - b) / (seconds * 1000)) * 100 / n * 1000) / 1000);
  }
  return {
    percentOfCore: median(runs), per: "voice", runs, seconds, sampleRate: SR, blockFrames: 128, device: deviceNote(), date: new Date().toISOString().slice(0, 10),
    method: `EngineCore in Node, ${n} pads sounding (stereo noise samples, filter on at 8 kHz, tuned +3 st so every frame is interpolated) minus the same program with no note, divided by ${n}; ${reps} alternating runs of ${seconds} s after a 2 s warm-up, median`,
  };
}

/** apps/web/public/wam/drumkit/descriptor.json. `measure` runs the CPU measurement; otherwise the last measured value is kept. */
export function writeDrumkitDescriptor(outRoot: string, measure: boolean): string {
  const dir = join(outRoot, "drumkit"), file = join(dir, "descriptor.json");
  mkdirSync(dir, { recursive: true });
  const old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  const parameters = Array.from({ length: PAD_COUNT }, (_, p) => Object.entries(PAD_PARAMS).map(([name, s]) => ({
    address: `pad${p + 1}/${name}`, name: `pad${p + 1}/${name}`, type: "hslider", min: s.min, max: s.max, default: s.def,
    step: name === "reverse" || name === "choke" ? 1 : 0, ...(s.unit ? { unit: s.unit } : {}), curve: s.curve, label: `Pad ${p + 1} ${s.label}`,
  }))).flat();
  const descriptor: Record<string, unknown> = {
    identifier: "studio.synth.drumkit", name: "Drum Kit", vendor: "Creation Studio", version: "0.1.0", apiVersion: "2.0.0",
    isInstrument: true, hasAudioInput: false, hasAudioOutput: true, hasMidiInput: true, hasMidiOutput: false,
    native: "sampler",
    faustMeta: { poly: false, voices: 8 },
    imports: [], importsAllowed: {},
    latency: 0,
    latencyMethod: "instrument: no audio input, so 0. A hit sounds on the frame of its note-on (the first sample is read at the event frame)",
    onsetFrames: 0,
    midiMap: { note: Object.fromEntries(Array.from({ length: PAD_COUNT }, (_, p) => [PAD_BASE_NOTE + p, `pad${p + 1}`])), note_offs: "ignored: a hit plays to its end" },
    samples: { reference: "state.data.pads[i] = { asset: AssetRef, name? }, i = 0..7; the asset id `kit:<kit>/<sound>` names a built-in kit sound", interpolation: "4-point Hermite", voices: 8, fadeMs: 5 },
    parameters,
    licence: OWN,
    licenceDetail: { licence: OWN, own: { licence: OWN, note: "Engine code written for this project (packages/synth/src/engine/sampler.ts); no library code." }, functions: [], derived: [], declarations: [], notes: ["The samples a pad plays carry their own licences (AssetRef.licence); the built-in kit is original work, LicenseRef-Creation-Studio-Original."] },
  };
  if (old?.cpu) descriptor.cpu = old.cpu;
  if (measure || !descriptor.cpu) descriptor.cpu = measureSamplerCpu();
  writeFileSync(file, JSON.stringify(descriptor, null, 2) + "\n");
  return `drumkit: ${parameters.length} parameters, cpu ${(descriptor.cpu as Cpu).percentOfCore}% of a core per voice`;
}

