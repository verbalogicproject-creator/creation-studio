// Render Worker entry (bundled to public/wam/_runtime/transport-worker.js). Runs RenderAhead and
// yields to its message queue between chunks, so play, seek, song edits and knob bindings
// always get through (Astra F05). While the ring is full it sleeps on the player's read
// counter with Atomics.waitAsync instead of blocking.
import type { OracleMessage } from "../../engine/oracle.ts";
import type { TapRing, TapSide } from "../audio-tap.ts";
import type { ModuleInfo } from "../../engine/compile.ts";
import type { ModuleCode } from "../../engine/core.ts";
import type { SampleData } from "../../engine/sampler.ts";
import type { Song } from "../../schema/song.ts";
import { RenderAhead } from "../render-ahead.ts";
import { FLAG, RING, load, views, type Shared } from "../ring.ts";

type Init = { type: "init"; shared: Shared; song: Song; modules: Record<string, ModuleCode>; samples?: Record<string, SampleData>; infos: [string, ModuleInfo][]; sampleRate: number; floor?: { minMs?: number; maxMs?: number } };
type Msg = Init | { type: "midi"; midi: Record<string, number> } | { type: "oracle"; msg: OracleMessage } | { type: "tap"; slot: number; key: string | null; side: TapSide; ring?: TapRing } | { type: "modules"; modules: Record<string, ModuleCode>; infos: [string, ModuleInfo][] } | { type: "song"; song: Song; atBeat: number } | { type: "seek"; beat: number } | { type: "bind"; slot: number; key: string; param: string; seq: number } | { type: "samples"; samples: Record<string, SampleData>; atBeat: number } | { type: "watch"; slot: number; key: string; name: string } | { type: "note"; key: string; midi: number[] } | { type: "monitor"; channel: string | null; aheadMs?: number } | { type: "voice"; slot: number; key: string | null } | { type: "spectrum"; slot: number; key: string | null } | { type: "live"; kind: number; a: number; b: number; c: number } | { type: "engineControls"; on: boolean } | { type: "applied"; id: number; key: string; param: string } | { type: "close" };

let ra: RenderAhead | undefined;
let running = false;
let sampleRate = 48000;
const channel = new MessageChannel();
/** Let queued messages run (a macrotask), without the 4 ms clamp of setTimeout. */
const yieldNow = () => new Promise<void>((r) => { channel.port1.onmessage = () => r(); channel.port2.postMessage(0); });

self.onmessage = ({ data }: MessageEvent<Msg>) => {
  try {
    if (data.type === "init") {
      sampleRate = data.sampleRate;
      ra = new RenderAhead(views(data.shared), { song: data.song, modules: data.modules, samples: data.samples, infos: new Map(data.infos), sampleRate: data.sampleRate, floor: data.floor, onOracleState: (state) => postMessage(state) });
      postMessage({ type: "ready", keys: ra.keys });
      void loop(views(data.shared));
    } else if (!ra) return;
    else if (data.type === "song") {
      ra.setSong(data.song, false, data.atBeat); // a graph change rebuilds at atBeat; values and notes need no seek
      postMessage({ type: "keys", keys: ra.keys });
    } else if (data.type === "modules") ra.addModules(data.modules, new Map(data.infos)); // a song that gained a module type after the start
    else if (data.type === "seek") ra.seek(data.beat);
    else if (data.type === "bind") ra.bind(data.slot, data.key, data.param, data.seq);
    else if (data.type === "samples") { ra.addSamples(data.samples, data.atBeat); postMessage({ type: "keys", keys: ra.keys }); } // the missing-samples list changed
    else if (data.type === "watch") ra.watch(data.slot, data.key, data.name);
    else if (data.type === "oracle") ra.oracle(data.msg);
    else if (data.type === "midi") ra.setMidi(data.midi); // live MIDI control values for modulate links (the bay's midi: nodes)
    else if (data.type === "note") ra.note(data.key, data.midi);
    else if (data.type === "monitor") ra.monitor(data.channel, data.aheadMs); // shared monitoring (LABS §66): a short render-ahead while armed
    else if (data.type === "live") ra.liveEvent(data.kind, data.a, data.b, data.c);
    else if (data.type === "tap") ra.tap(data.slot, data.key, data.side, data.ring);
    else if (data.type === "voice") ra.voice(data.slot, data.key);
    else if (data.type === "spectrum") ra.spectrum(data.slot, data.key); // the analysis feed (T22)
    else if (data.type === "engineControls") ra.setEngineControls(data.on);
    else if (data.type === "applied") postMessage({ type: "applied", id: data.id, value: ra.appliedValue(data.key, data.param) ?? null }); // read-back: the value the engine last applied
    else if (data.type === "close") running = false;
  } catch (e) {
    postMessage({ type: "error", message: String((e as Error)?.message ?? e) });
  }
};

async function loop(v: ReturnType<typeof views>) {
  running = true;
  while (running) {
    let n = 0;
    try {
      n = ra!.step();
      const now = performance.now(), telemetry = ra!.telemetry;
      if (telemetry.shouldPost(now)) postMessage({ type: "cpu", cpu: {
        load: telemetry.load, loadPeak: telemetry.peak(now),
        ringMs: Math.max(0, load(v, RING.WRITTEN) - Math.max(load(v, RING.READ), load(v, RING.EPOCH_START))) * 1000 / sampleRate,
        underruns: Atomics.load(v.flags, FLAG.UNDERRUNS),
        stretchFallbacks: ra!.stretchFallbacks,
      }, loadLong: telemetry.loadLong });
    } catch (e) {
      postMessage({ type: "error", message: String((e as Error)?.message ?? e) });
      running = false;
      break;
    }
    if (n) { await yieldNow(); continue; }
    // Full: wait for the player to read (or 20 ms), then let messages in.
    const w = (Atomics as unknown as { waitAsync: (a: BigInt64Array, i: number, v: bigint, t: number) => { async: boolean; value: Promise<unknown> } }).waitAsync(v.counters, RING.READ, BigInt(load(v, RING.READ)), 20);
    if (w.async) await w.value;
    await yieldNow();
  }
}
