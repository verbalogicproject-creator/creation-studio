// What the live engine costs on the audio thread, per 128-frame quantum, in Node on this device (one core, no browser):
// the time to render one quantum of an armed instrument that is sounding, against the quantum's length (2.667 ms at 48 kHz).
// Scenarios: Psy Bass with 2 held voices, Lite Synth with a 3-note chord, Drum Kit with a busy pattern of taps.
//   node --import tsx packages/synth-dsp/scripts/bench-live.ts
import { buildLiveProgram, LIVE_NOTE, LivePlayer, pushLiveNote } from "../../synth/src/host/live.ts";
import { createShared, views } from "../../synth/src/host/ring.ts";
import { Song } from "../../synth/src/schema/index.ts";
import { installedModules, loadModules, loadSamples } from "../../synth/src/node/faust.ts";

const SR = 48000, Q = 128, QUANTA = 4000, WARM = 300;
const infos = installedModules(), modules = loadModules(infos.keys());
const kit = ["snare", "clap", "hat-closed", "hat-open", "crash", "ride", "rim", "zap"];
const node = (type: string, params: Record<string, number> = {}, data?: unknown) => ({ id: "inst", module: { id: type, version: "0.1.0" }, state: { params, ...(data ? { data } : {}) } });
const song = (n: ReturnType<typeof node>) => Song.parse({ schemaVersion: 1, id: "b", title: "B", created: "x", updated: "x", channels: [{ id: "ch", name: "Ch", kind: "instrument", instrument: { nodes: [n] } }] });

type Scenario = { name: string; node: ReturnType<typeof node>; samples?: boolean; notes: number[]; taps?: boolean; repeat?: number };
const scenarios: Scenario[] = [
  { name: "Psy Bass, 2 held voices", node: node("psybass", { sustain: 1, cutoff: 800, reso: 0.6, drive: 0.3 }), notes: [31, 36] },
  { name: "Lite Synth, 3-note chord held", node: node("litesynth", { sustain: 1 }), notes: [60, 64, 67] },
  { name: "Drum Kit, busy taps (a hit every 1/16 at 145 BPM on rotating pads, all 8 pads)", node: node("drumkit", {}, { pads: kit.map((name) => ({ asset: { id: `kit:psy-starter/${name}`, provider: "x" }, name })) }), samples: true, notes: [], taps: true },
  { name: "Drum Kit, 4 pads held with note repeat 1/32 (the busiest the finger can make)", node: node("drumkit", {}, { pads: kit.map((name) => ({ asset: { id: `kit:psy-starter/${name}`, provider: "x" }, name })) }), samples: true, notes: [36, 38, 39, 40], repeat: 120 },
  { name: "Psy Bass, 2 held voices with note repeat 1/16", node: node("psybass", { sustain: 1, cutoff: 800, reso: 0.6, drive: 0.3 }), notes: [31, 36], repeat: 240 },
];
for (const sc of scenarios) {
  const v = views(createShared(65536));
  const built = buildLiveProgram(song(sc.node), "ch", infos, modules, { ...(sc.samples ? { samples: loadSamples(kit.map((n) => `kit:psy-starter/${n}`)) } : {}) })!;
  const live = new LivePlayer(v, SR);
  const tArm = performance.now();
  live.arm(built.live);
  const armMs = performance.now() - tArm;
  if (sc.repeat) pushLiveNote(v, LIVE_NOTE.REPEAT, 0, 0, sc.repeat);
  for (const n of sc.notes) pushLiveNote(v, LIVE_NOTE.ON, n, 110);
  const out = [new Float32Array(Q), new Float32Array(Q)];
  const times: number[] = [];
  const sixteenth = Math.round(((60 / 145 / 4) * SR) / Q);
  for (let i = 0; i < QUANTA + WARM; i++) {
    if (sc.taps && i % sixteenth === 0) { pushLiveNote(v, LIVE_NOTE.ON, 36 + ((i / sixteenth) % 8), 100); if (i % (4 * sixteenth) === 0) pushLiveNote(v, LIVE_NOTE.ON, 38, 90); }
    out[0]!.fill(0); out[1]!.fill(0);
    const t0 = performance.now();
    live.process(out, Q, 1);
    if (i >= WARM) times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const mean = times.reduce((s, x) => s + x, 0) / times.length, budget = (Q / SR) * 1000;
  console.log(`${sc.name}: mean ${mean.toFixed(3)} ms (${((100 * mean) / budget).toFixed(1)} % of the ${budget.toFixed(2)} ms quantum), p99 ${times[Math.floor(times.length * 0.99)]!.toFixed(3)} ms, max ${times[times.length - 1]!.toFixed(3)} ms, peak voices ${live.core!.stats.maxActiveVoices}; arming took ${armMs.toFixed(1)} ms (once, on the audio thread)`);
}
