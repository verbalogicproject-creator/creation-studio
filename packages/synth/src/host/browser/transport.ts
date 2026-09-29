// Main-thread transport API (bundled to public/wam/_runtime/transport.js). Starts the render
// Worker and the player worklet around one shared ring, and gives the UI play/stop/seek,
// knob slots, adaptive ahead time, panic and status.
import type { ModuleInfo } from "../../engine/compile.ts";
import type { FaustMeta, ModuleCode } from "../../engine/core.ts";
import type { Song } from "../../schema/song.ts";
import { beatAt } from "../../time.ts";
import { audibleFrame } from "../player.ts";
import { createShared, FLAG, views, writeParam } from "../ring.ts";

export type TransportOptions = {
  /** URL of the runtime folder (…/wam/_runtime/); module folders are its siblings. */
  runtimeUrl: string;
  /** Ahead time while only listening, and while the user touches a control (improvement C). */
  aheadMs?: number;
  activeAheadMs?: number;
};

export type Keys = { channels: Record<string, { instrument?: string; strip: string; latency: number }>; buses: Record<string, { strip: string }>; master: string };

async function loadModule(base: string, type: string): Promise<{ code: ModuleCode; info: ModuleInfo }> {
  const dir = new URL(`../${type}/`, base);
  const desc = await (await fetch(new URL("descriptor.json", dir))).json();
  const meta: FaustMeta = await (await fetch(new URL("dsp-meta.json", dir))).json();
  const module = await WebAssembly.compileStreaming(fetch(new URL(desc.sharedModule, dir)));
  return { code: { module, meta }, info: { type, instrument: !!desc.isInstrument, voices: desc.faustMeta?.voices ?? 0, inputs: meta.inputs, outputs: meta.outputs, latencySamples: desc.latencySamples?.eco ?? 0 } };
}

/** Every module type a song uses. */
const typesOf = (song: Song) => new Set([...song.channels.flatMap((c) => [...(c.instrument?.nodes ?? []), ...c.inserts.nodes]), ...song.buses.flatMap((b) => b.inserts.nodes), ...song.master.inserts.nodes].map((n) => n.module.id));

export async function createTransport(ctx: AudioContext, song: Song, opts: TransportOptions) {
  if (!self.crossOriginIsolated) throw new Error("The synth engine needs cross-origin isolation (COOP/COEP headers).");
  const sr = ctx.sampleRate;
  const aheadFrames = Math.round(((opts.aheadMs ?? 400) / 1000) * sr);
  const activeFrames = Math.round(((opts.activeAheadMs ?? 100) / 1000) * sr);
  const cap = 2 ** Math.ceil(Math.log2(aheadFrames * 2 + 4096));
  const shared = createShared(cap);
  const v = views(shared);
  Atomics.store(v.flags, FLAG.AHEAD_FRAMES, aheadFrames);
  Atomics.store(v.flags, FLAG.PRIME_FRAMES, Math.min(activeFrames, Math.round(0.08 * sr)));

  const loaded = await Promise.all([...typesOf(song)].map((t) => loadModule(opts.runtimeUrl, t)));
  const worker = new Worker(new URL("transport-worker.js", opts.runtimeUrl), { type: "module" });
  const errors: string[] = [];
  let keys: Keys | undefined;
  const ready = new Promise<void>((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.type === "ready" || data.type === "keys") { keys = data.keys; resolve(); }
      if (data.type === "error") { errors.push(data.message); reject(new Error(data.message)); }
    };
    worker.onerror = (e) => { errors.push(e.message); reject(new Error(e.message)); };
  });
  worker.postMessage({ type: "init", shared, song, sampleRate: sr, modules: Object.fromEntries(loaded.map((l) => [l.info.type, l.code])), infos: loaded.map((l) => [l.info.type, l.info]) });
  await ready;
  await ctx.audioWorklet.addModule(new URL("transport-player.js", opts.runtimeUrl));
  const node = new AudioWorkletNode(ctx, "studio-player", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { shared } });
  node.connect(ctx.destination);

  let current = song;
  let slots = 0;
  let lastBeat = { hb: 0, at: performance.now() };
  return {
    node,
    get keys() { return keys!; },
    errors,
    play: () => Atomics.store(v.flags, FLAG.PLAYING, 1),
    stop: () => Atomics.store(v.flags, FLAG.PLAYING, 0),
    seek: (beat: number) => worker.postMessage({ type: "seek", beat }),
    /** A new song revision; a changed graph rebuilds at the audible position. */
    setSong(next: Song) {
      current = next;
      worker.postMessage({ type: "song", song: next, atBeat: this.position() });
    },
    /** Reserve a knob slot bound to an engine parameter; move it with setParam(slot, value). */
    bind(key: string, param: string) {
      const slot = slots++;
      worker.postMessage({ type: "bind", slot, key, param });
      return slot;
    },
    setParam: (slot: number, value: number) => writeParam(v, slot, value),
    /** While the user touches a control, render closer to the playhead so changes are heard sooner. */
    touch: (active: boolean) => Atomics.store(v.flags, FLAG.AHEAD_FRAMES, active ? activeFrames : aheadFrames),
    setMaster: (gain: number) => { v.master[0] = gain; },
    /** Silence now: stop, drop the buffered audio, and restart the engine (voices, tails) at the playhead. */
    panic() {
      Atomics.store(v.flags, FLAG.PLAYING, 0);
      Atomics.add(v.flags, FLAG.PANIC, 1);
      worker.postMessage({ type: "seek", beat: this.position() });
    },
    /** The beat the listener hears now. */
    position: () => beatAt(current.tempo, audibleFrame(v) / sr - (ctx.outputLatency || ctx.baseLatency || 0)),
    stats() {
      const hb = Atomics.load(v.flags, FLAG.HEARTBEAT), now = performance.now();
      if (hb !== lastBeat.hb) lastBeat = { hb, at: now };
      const playing = Atomics.load(v.flags, FLAG.PLAYING) === 1;
      return {
        state: (["idle", "priming", "playing", "rebuffering"] as const)[Atomics.load(v.flags, FLAG.STATE)] ?? "idle",
        underruns: Atomics.load(v.flags, FLAG.UNDERRUNS),
        workerStalledMs: playing ? Math.round(now - lastBeat.at) : 0,
        errors: [...errors],
      };
    },
    destroy() {
      worker.postMessage({ type: "close" });
      worker.terminate();
      node.disconnect();
    },
  };
}
export type Transport = Awaited<ReturnType<typeof createTransport>>;
