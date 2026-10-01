// Main-thread transport API (bundled to public/wam/_runtime/transport.js). Starts the render
// Worker and the player worklet around one shared ring, and gives the UI play/stop/seek,
// knob slots, the ahead time (short while touching, with an adaptive floor the Worker raises after
// underruns, ahead.ts), panic and status.
import type { ModuleInfo } from "../../engine/compile.ts";
import { canonicalModuleId, moduleParams, sampleAssets } from "../../engine/compile.ts";
import type { FaustMeta, ModuleCode } from "../../engine/core.ts";
import { decodeWav, type SampleData } from "../../engine/sampler.ts";
import type { Song } from "../../schema/song.ts";
import { beatAt, songPosition as loopedPosition } from "../../time.ts";
import { primeFramesFor } from "../ahead.ts";
import { audibleFrame } from "../player.ts";
import { createShared, FLAG, load, METER, readMeter, RING, views, writeParam } from "../ring.ts";

export type TransportOptions = {
  /** URL of the runtime folder (…/wam/_runtime/); module folders are its siblings. */
  runtimeUrl: string;
  /** Ahead time while only listening (default 400 ms), and while the user touches a control (default 200 ms; improvement C). */
  aheadMs?: number;
  activeAheadMs?: number;
  /**
   * The lowest ahead time the transport will ever use (default 200 ms, what the phone needs, LABS 22).
   * The Worker raises a floor above this by 100 ms per burst of underruns, up to what the ring holds,
   * and lowers it again after 10 s without one; the effective target is max(requested, floor).
   */
  minAheadMs?: number;
  /**
   * The most the adaptive floor may ever rise to (default 800 ms), still limited by what the ring
   * holds. Without a cap the floor climbs to the ring's ceiling (about 1.35 s) on a phone that keeps
   * running dry, and every knob then feels sluggish; past this, dropouts are left as dropouts.
   */
  maxAheadMs?: number;
  /**
   * Bytes of the WAV file for a sample asset id that is not a built-in kit sound (`kit:<kit>/<sound>` is
   * fetched from <site>/kits/<kit>/<sound>.wav). Return undefined for an id you cannot supply: its pad stays empty.
   */
  resolveSample?: (id: string) => Promise<Uint8Array | undefined>;
};

export type Keys = { channels: Record<string, { instrument?: string; audio?: string; strip: string; latency: number }>; buses: Record<string, { strip: string }>; master: string;
  /** Meter columns of the strips by strip key (left peak; the right peak is the next column), see `stripMeter`. */
  meters?: { strips: Record<string, number> };
  /** Sample asset ids the song needs and the engine does not have (not delivered, not decoded, or empty), sorted; updated with every `keys` message (after a song edit and after samples arrive). */
  missingSamples?: string[] };

async function loadModule(base: string, type: string): Promise<{ code?: ModuleCode; info: ModuleInfo }> {
  const dir = new URL(`../${type}/`, base);
  const desc = await (await fetch(new URL("descriptor.json", dir))).json();
  // A native module (the Drum Kit) is run by the engine core itself: no WASM to load.
  if (desc.native) return { info: { type, instrument: !!desc.isInstrument, voices: desc.faustMeta?.voices ?? 0, inputs: 0, outputs: 2, latencySamples: desc.latency ?? 0, native: desc.native, params: moduleParams(desc) } };
  const meta: FaustMeta = await (await fetch(new URL("dsp-meta.json", dir))).json();
  const module = await WebAssembly.compileStreaming(fetch(new URL(desc.sharedModule, dir)));
  return { code: { module, meta }, info: { type, instrument: !!desc.isInstrument, voices: desc.faustMeta?.voices ?? 0, inputs: meta.inputs, outputs: meta.outputs, latencySamples: desc.latency ?? desc.latencySamples?.eco ?? 0, params: moduleParams(desc) } };
}

/** Fetch and decode the samples the ids name. Built-in kit sounds come from <site>/kits/; anything else from `resolve`. A sample that cannot be had is left out (its pad stays empty). */
async function fetchSamples(base: string, ids: Iterable<string>, resolve?: TransportOptions["resolveSample"]): Promise<Record<string, SampleData>> {
  const out: Record<string, SampleData> = {};
  await Promise.all([...new Set(ids)].map(async (id) => {
    try {
      const m = /^kit:([\w.-]+)\/([\w.-]+)$/.exec(id);
      const bytes = m ? new Uint8Array(await (await fetch(new URL(`../../kits/${m[1]}/${m[2]}.wav`, base))).arrayBuffer()) : await resolve?.(id);
      if (bytes) out[id] = decodeWav(bytes);
    } catch { /* missing or unreadable: the pad stays empty */ }
  }));
  return out;
}

/** The buffers of decoded samples, for a transfer list: the Worker takes them instead of a copy (a 30 s stereo take is 11.5 MB), and the page lets go of its own. */
const transferList = (samples: Record<string, SampleData>): ArrayBuffer[] => Object.values(samples).flatMap((d) => d.channels.map((c) => c.buffer as ArrayBuffer));

/** Every module type a song uses. */
const typesOf = (song: Song) => new Set([...song.channels.flatMap((c) => [...(c.instrument?.nodes ?? []), ...c.inserts.nodes]), ...song.buses.flatMap((b) => b.inserts.nodes), ...song.master.inserts.nodes].map((n) => canonicalModuleId(n.module.id)));

export async function createTransport(ctx: AudioContext, song: Song, opts: TransportOptions) {
  if (!self.crossOriginIsolated) throw new Error("The synth engine needs cross-origin isolation (COOP/COEP headers).");
  const sr = ctx.sampleRate;
  const aheadFrames = Math.round(((opts.aheadMs ?? 400) / 1000) * sr);
  const activeFrames = Math.round(((opts.activeAheadMs ?? 200) / 1000) * sr);
  const minAheadMs = opts.minAheadMs ?? 200;
  const maxAheadMs = opts.maxAheadMs ?? 800;
  const cap = 2 ** Math.ceil(Math.log2(aheadFrames * 2 + 4096));
  const shared = createShared(cap);
  const v = views(shared);
  Atomics.store(v.flags, FLAG.AHEAD_FRAMES, aheadFrames);
  Atomics.store(v.flags, FLAG.PRIME_FRAMES, primeFramesFor(Math.round((minAheadMs / 1000) * sr))); // the Worker keeps it at half the floor from now on

  const loaded = await Promise.all([...typesOf(song)].map((t) => loadModule(opts.runtimeUrl, t)));
  const samples = await fetchSamples(opts.runtimeUrl, sampleAssets(song), opts.resolveSample);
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
  worker.postMessage({ type: "init", shared, song, sampleRate: sr, floor: { minMs: minAheadMs, maxMs: maxAheadMs }, samples, modules: Object.fromEntries(loaded.flatMap((l) => (l.code ? [[l.info.type, l.code]] : []))), infos: loaded.map((l) => [l.info.type, l.info]) }, transferList(samples));
  await ready;
  await ctx.audioWorklet.addModule(new URL("transport-player.js", opts.runtimeUrl));
  const node = new AudioWorkletNode(ctx, "studio-player", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { shared } });
  node.connect(ctx.destination);

  let current = song;
  const haveSamples = new Set(Object.keys(samples));
  /** Load the samples a newer song refers to and hand them to the Worker, which rebuilds the kit at the audible position. */
  const ensureSamples = async (next: Song) => {
    const missing = sampleAssets(next).filter((id) => !haveSamples.has(id));
    if (!missing.length) return;
    missing.forEach((id) => haveSamples.add(id)); // asked once; a failed download is not retried until the page reloads
    const more = await fetchSamples(opts.runtimeUrl, missing, opts.resolveSample);
    if (Object.keys(more).length) worker.postMessage({ type: "samples", samples: more, atBeat: position() }, transferList(more));
  };
  let slots = 0;
  let watches = 0;
  let lastBeat = { hb: 0, at: performance.now() };
  /** The beat the listener hears now, in playback time (see `position` below). */
  const position = () => beatAt(current.tempo, audibleFrame(v) / sr - (ctx.outputLatency || ctx.baseLatency || 0));
  return {
    node,
    get keys() { return keys!; },
    /** The sample asset ids the engine could not get (see `Keys.missingSamples`); empty when all are loaded. */
    get missingSamples(): string[] { return keys?.missingSamples ?? []; },
    errors,
    play: () => Atomics.store(v.flags, FLAG.PLAYING, 1),
    stop: () => Atomics.store(v.flags, FLAG.PLAYING, 0),
    seek: (beat: number) => worker.postMessage({ type: "seek", beat }),
    /**
     * A new song revision. Notes and values (volume, pan, mute, module parameters) reach the running
     * engine without a seek: heard once the buffered audio has played (at most the ahead time). A
     * changed graph (modules, routing) rebuilds at the audible position, and so does a changed tempo
     * map or loop; values moved through knob slots are kept across that rebuild and across seek and panic.
     */
    setSong(next: Song) {
      // The buffered audio was rendered with the OLD tempo, so the beat the listener hears is counted
      // with it: read the position before `current` switches. The Worker maps it through a changed
      // tempo (same beat) or loop (same song position), `restartBeat`.
      const heard = position();
      current = next;
      worker.postMessage({ type: "song", song: next, atBeat: heard });
      void ensureSamples(next);
    },
    /**
     * Reserve a knob slot bound to an engine parameter; move it with setParam(slot, value). The slot's
     * change counter is read here and sent along, so a setParam made right after bind (even in the
     * same tick, before the Worker has seen the message) is not lost, and bind alone changes nothing.
     */
    bind(key: string, param: string) {
      const slot = slots++;
      worker.postMessage({ type: "bind", slot, key, param, seq: Atomics.load(v.paramSeq, slot) });
      return slot;
    },
    setParam: (slot: number, value: number) => writeParam(v, slot, value),
    /**
     * Play a note on a channel's instrument now (a pad tapped, an on-screen key): a MIDI note-on at the
     * render cursor, heard once the buffered audio has played (at most the ahead time, about 200 ms).
     * Good enough to audition a sound; the immediate path for playing is task A3d. False when the
     * channel has no instrument in the running engine.
     */
    noteOn(channelId: string, note: number, velocity = 100) {
      const key = keys?.channels[channelId]?.instrument;
      if (key === undefined) return false;
      worker.postMessage({ type: "note", key, midi: [0x90, note & 127, Math.max(1, Math.min(127, Math.round(velocity)))] });
      return true;
    },
    noteOff(channelId: string, note: number) {
      const key = keys?.channels[channelId]?.instrument;
      if (key === undefined) return false;
      worker.postMessage({ type: "note", key, midi: [0x80, note & 127, 0] });
      return true;
    },
    /**
     * Watch a module's parameter or meter (for example the limiter's or compressor's `reduction`, linear,
     * 0 = none; dB = 20 log10(1 - x)) of the unit `key` (the insert's key in `keys`, "master/lim"). Returns a meter id
     * for `meter`. Up to METER.WATCH watches; a watch stays until the page closes. Costs one read per rendered chunk.
     */
    watch(key: string, name: string) {
      if (watches >= METER.WATCH) throw new Error("Too many meters watched.");
      const id = watches++;
      worker.postMessage({ type: "watch", slot: id, key, name });
      return id;
    },
    /**
     * The value of meter `id` (from `watch`) or of a raw meter column as the listener hears it now: the
     * newest value the Worker measured for a chunk at or before the audible ring frame (less the output
     * latency), so it lines up with the sound and is not early by the buffered time. NaN before the first
     * value, or when the unit or name does not exist.
     */
    meter: (id: number) => readMeter(v, id, load(v, RING.READ) - Math.round((ctx.outputLatency || ctx.baseLatency || 0) * sr)),
    /** Post-fader peak of a strip (a channel's or bus's `strip` key from `keys`, or `keys.master`) as the listener hears it: { left, right } linear, per rendered chunk (about 11 ms); NaN when the strip has no meter. */
    stripMeter(stripKey: string) {
      const col = keys?.meters?.strips[stripKey];
      if (col === undefined) return { left: NaN, right: NaN };
      const at = load(v, RING.READ) - Math.round((ctx.outputLatency || ctx.baseLatency || 0) * sr);
      return { left: readMeter(v, col, at), right: readMeter(v, col + 1, at) };
    },
    /** While the user touches a control, render closer to the playhead so changes are heard sooner. */
    touch: (active: boolean) => Atomics.store(v.flags, FLAG.AHEAD_FRAMES, active ? activeFrames : aheadFrames),
    setMaster: (gain: number) => { v.master[0] = gain; },
    /** Silence now: stop, drop the buffered audio, and restart the engine (voices, tails) at the playhead. */
    panic() {
      Atomics.store(v.flags, FLAG.PLAYING, 0);
      Atomics.add(v.flags, FLAG.PANIC, 1);
      worker.postMessage({ type: "seek", beat: position() });
    },
    /**
     * The beat the listener hears now, in PLAYBACK time: it keeps counting through the loop (the
     * scheduler wraps the notes), so with a loop on it runs past loop.end. This is what `seek` takes.
     * To show a playhead on the song, use `songPosition()`.
     */
    position,
    /** The beat the listener hears now, on the song: `position()` mapped back into the loop (the same as position() with no loop). */
    songPosition: () => loopedPosition(position(), current.loop),
    stats() {
      const hb = Atomics.load(v.flags, FLAG.HEARTBEAT), now = performance.now();
      if (hb !== lastBeat.hb) lastBeat = { hb, at: now };
      const playing = Atomics.load(v.flags, FLAG.PLAYING) === 1;
      const ms = (frames: number) => Math.round((frames / sr) * 1000);
      return {
        state: (["idle", "priming", "playing", "rebuffering"] as const)[Atomics.load(v.flags, FLAG.STATE)] ?? "idle",
        /** Dropouts: times the player ran dry while playing and had to rebuffer. */
        underruns: Atomics.load(v.flags, FLAG.UNDERRUNS),
        workerStalledMs: playing ? Math.round(now - lastBeat.at) : 0,
        /** Audio in the ring ahead of the player right now (ms); while stopped, what is pre-rendered. */
        bufferedMs: ms(Math.max(0, load(v, RING.WRITTEN) - Math.max(load(v, RING.READ), load(v, RING.EPOCH_START)))),
        /** The ahead target the Worker keeps: max(requested, floor), within the ring (ms). */
        aheadMs: ms(Atomics.load(v.flags, FLAG.EFFECTIVE_FRAMES)),
        /** The adaptive floor: minAheadMs, raised after underruns and lowered after clean stretches (ms). */
        floorMs: ms(Atomics.load(v.flags, FLAG.FLOOR_FRAMES)),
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
