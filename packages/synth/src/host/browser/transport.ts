import type { OracleMessage, OracleState } from "../../engine/oracle.ts";
export type { OracleMessage, OracleState, OraclePlaying } from "../../engine/oracle.ts";
import type { StretchFallbackStats } from "../../engine/audioplayer.ts";
export type { StretchFallbackStats } from "../../engine/audioplayer.ts";
// Main-thread transport API (bundled to public/wam/_runtime/transport.js). Starts the render
// Worker and the player worklet around one shared ring, and gives the UI play/stop/seek,
// knob slots, the ahead time (short while touching, with an adaptive floor the Worker raises after
// underruns, ahead.ts), panic and status.
import { TapPool, type TapSide } from "../audio-tap.ts";
import type { ModuleInfo } from "../../engine/compile.ts";
import { canonicalModuleId, compileSong, moduleInfoOf, sampleAssets, sequencerPlans, structureKey, valueChanges, type Compiled } from "../../engine/compile.ts";
import { freezeStatus, frozenState } from "../../freeze.ts";
import { HOLD_KEY, NODE_KEY } from "../../engine/bay.ts";
import { TEMPO_SYNCED } from "../../engine/events.ts";
import { liveSong } from "../../engine/live.ts";
import type { FaustMeta, ModuleCode } from "../../engine/core.ts";
import { decodeWav, type SampleData } from "../../engine/sampler.ts";
import type { Song } from "../../schema/song.ts";
import { Song as SongSchema } from "../../schema/song.ts";
import { beatAt, bpmAt, songPosition as loopedPosition } from "../../time.ts";
import { primeFramesFor } from "../ahead.ts";
import { buildLiveProgram, LIVE_NOTE, pushLiveNote, type LiveAudition, type LiveModule, type LiveProgram } from "../live.ts";
import { Recorder, type RecordOptions, type RecordResult } from "../record.ts";
import { repeatTicks, type RepeatRate } from "../repeat.ts";
import { audibleFrame } from "../player.ts";
import { createShared, FLAG, load, METER, readMeter, readSpectrum, RING, SPEC_ROWS, views, writeParam } from "../ring.ts";

import { VOICE, decodeVoice, type VoiceFeed } from "../../engine/voice.ts";
import { readVoiceRow } from "../ring.ts";
import type { CpuStats } from "../telemetry.ts";
import { descriptorBudget, type DescriptorCost } from "../budget.ts";
import { canvasClockValues } from "../../canvas/clock.ts";
import { CANVAS_BLEND, canvasBlendInfo, canvasBlendMeta, canvasBlendBytes } from "../../canvas/blend.ts";
import { ChainCanvasData } from "../../schema/chaincanvas.ts";
import { canvasLoops, loopHash } from "../../canvas/loops.ts";
import { retainCanvasPrograms } from "../../canvas/live.ts";

export type TransportOptions = {
  /** URL of the runtime folder (…/wam/_runtime/); module folders are its siblings. */
  runtimeUrl: string;
  /** Ahead time while only listening (default 400 ms), and while the user touches a control (default 200 ms; improvement C). */
  /** Start with the engine applying the cables of controls and macros (see `setEngineControls` of the transport). Default false: the page does, as before A16. */
  /** The shared monitor's starting render-ahead floor in ms (LABS §66, §124): 10 on the PC, the default 20 on the phone. It still learns upwards after dropouts. */
  monitorAheadMs?: number;
  engineControls?: boolean;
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
  /** Called when the player switched the live engine off by itself because it kept missing its deadline (see `arm`). The channel is no longer armed. */
  onLiveDisarm?: (reason: string) => void;
  /** Output true-peak guard reduction from the audible worklet, sent at meter rate. */
  onGuardReduction?: (reduction: number) => void;
};

export type Keys = { channels: Record<string, { instrument?: string; audio?: string; strip: string; latency: number }>; buses: Record<string, { strip: string }>; master: string;
  /** Total latency within the compiled song graph, in samples. */
  latency?: number;
  /** Meter columns of the strips by strip key (left peak; the right peak is the next column), see `stripMeter`. */
  meters?: { strips: Record<string, number> };
  /** Sample asset ids the song needs and the engine does not have (not delivered, not decoded, or empty), sorted; updated with every `keys` message (after a song edit and after samples arrive). */
  missingSamples?: string[];
  audioTapKeys?: string[] };

async function loadModule(base: string, type: string): Promise<{ code?: ModuleCode; info: ModuleInfo; cost: DescriptorCost; wasmUrl?: URL }> {
  if (type === CANVAS_BLEND) return { info: canvasBlendInfo(), code: { module: new WebAssembly.Module(canvasBlendBytes()), meta: canvasBlendMeta }, cost: { percentOfCore: Number.NaN, per: "instance", voices: 1 } };
  const hash = type.startsWith("canvas:") ? type.slice("canvas:".length) : undefined;
  if (hash !== undefined && !/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid compiled canvas hash.");
  const dir = hash === undefined ? new URL(`../${type}/`, base) : new URL(`/api/canvas/${hash}/module/`, base);
  const desc = await (await fetch(new URL("descriptor.json", dir))).json();
  const cost: DescriptorCost = { ...desc.cpu, voices: desc.faustMeta?.voices ?? 1 };
  // A native module (the Drum Kit) is run by the engine core itself: no WASM to load.
  if (desc.native) return { info: moduleInfoOf(type, desc), cost };
  const meta: FaustMeta = await (await fetch(new URL("dsp-meta.json", dir))).json();
  const module = await WebAssembly.compileStreaming(fetch(new URL(desc.sharedModule, dir)));
  return { cost, wasmUrl: new URL(desc.sharedModule, dir), code: { module, meta }, info: moduleInfoOf(type, desc, meta) };
}

/** Fetch and decode the samples the ids name. Built-in kit sounds come from <site>/kits/ and shipped wavetables (`wt:`) from <site>/wavetables/; anything else from `resolve`. A sample that cannot be had is left out (its pad stays empty). */
async function fetchSamples(base: string, ids: Iterable<string>, resolve?: TransportOptions["resolveSample"]): Promise<Record<string, SampleData>> {
  const out: Record<string, SampleData> = {};
  await Promise.all([...new Set(ids)].map(async (id) => {
    try {
      const m = /^(kit|wt):([\w.-]+)\/([\w.-]+)$/.exec(id);
      const bytes = m ? new Uint8Array(await (await fetch(new URL(`../../${m[1] === "kit" ? "kits" : "wavetables"}/${m[2]}/${m[3]}.wav`, base))).arrayBuffer()) : await resolve?.(id);
      if (bytes) out[id] = decodeWav(bytes);
    } catch { /* missing or unreadable: the pad stays empty */ }
  }));
  return out;
}

/** The buffers of decoded samples, for a transfer list: the Worker takes them instead of a copy (a 30 s stereo take is 11.5 MB), and the page lets go of its own. */
const transferList = (samples: Record<string, SampleData>): ArrayBuffer[] => Object.values(samples).flatMap((d) => d.channels.map((c) => c.buffer as ArrayBuffer));

/** Every module type a song uses. */
const typesOf = (song: Song) => new Set([...song.channels.flatMap((c) => [...(c.instrument?.nodes ?? []), ...c.inserts.nodes]), ...song.buses.flatMap((b) => b.inserts.nodes), ...song.master.inserts.nodes].flatMap((n) => {
  if (n.module.id !== "chaincanvas") return [canonicalModuleId(n.module.id)];
  const data = ChainCanvasData.parse(n.state.data);
  return ["chaincanvas", CANVAS_BLEND, "utility", ...data.graph.nodes.map((x) => canonicalModuleId(x.module.id)),
    ...canvasLoops(data).flatMap((l) => l.supported && loopHash(data, l) ? [`canvas:${loopHash(data, l)}`] : [])];
}));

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

  const errors: string[] = [];
  const requested = [...new Set([...typesOf(song), "limiter"])];
  const loaded = await Promise.all(requested.filter((t) => !t.startsWith("canvas:")).map((t) => loadModule(opts.runtimeUrl, t)));
  let engineSong = song;
  const samples = await fetchSamples(opts.runtimeUrl, sampleAssets(song), opts.resolveSample);
  const worker = new Worker(new URL("transport-worker.js", opts.runtimeUrl), { type: "module" });
  let keys: Keys | undefined;
  let cpu: CpuStats & { stretchFallbacks: StretchFallbackStats } = { load: 0, loadPeak: 0, ringMs: 0, underruns: 0, stretchFallbacks: { count: 0, latest: [] } };
  const costs = new Map(loaded.map((l) => [l.info.type, l.cost]));
  const budgetOf = (s: Song) => typesOf(s).has(CANVAS_BLEND) ? undefined : descriptorBudget(s, costs);
  let budget = budgetOf(song);
  /** Read-backs in flight (`appliedValue`): message id to the resolver of the promise. */
  const oracleListeners = new Set<(state: OracleState) => void>();
  const appliedWaiting = new Map<number, (value: number | undefined) => void>();
  const ready = new Promise<void>((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.type === "ready" || data.type === "keys") { keys = data.keys; resolve(); }
      if (data.type === "oracle-state") for (const listener of oracleListeners) listener(data as OracleState);
      if (data.type === "cpu") cpu = data.cpu;
      if (data.type === "applied") { const r = appliedWaiting.get(data.id); appliedWaiting.delete(data.id); r?.(data.value ?? undefined); }
      if (data.type === "error") { errors.push(data.message); reject(new Error(data.message)); }
    };
    worker.onerror = (e) => { errors.push(e.message); reject(new Error(e.message)); };
  });
  worker.postMessage({ type: "init", shared, song, sampleRate: sr, floor: { minMs: minAheadMs, maxMs: maxAheadMs }, samples, modules: Object.fromEntries(loaded.flatMap((l) => (l.code ? [[l.info.type, l.code]] : []))), infos: loaded.map((l) => [l.info.type, l.info]) }, transferList(samples));
  await ready;
  await ctx.audioWorklet.addModule(new URL("transport-player.js", opts.runtimeUrl));
  const node = new AudioWorkletNode(ctx, "studio-player", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { shared } });
  const limiter = loaded.find((l) => l.info.type === "limiter")!;
  const output = new AudioWorkletNode(ctx, "studio-output-limiter", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { code: limiter.code } });
  node.connect(output);
  output.connect(ctx.destination);
  const outputDelay = limiter.info.latencySamples / sr;
  let monoNode: GainNode | undefined;
  output.port.onmessageerror = () => { errors.push("output limiter: a message could not be unpacked"); };
  output.port.onmessage = ({ data }) => {
    if (data?.type === "guard" && typeof data.reduction === "number") opts.onGuardReduction?.(data.reduction);
  };
  output.onprocessorerror = () => { errors.push("output limiter: audio processor failed"); };

  // Who applies the cables of controls and macros (see `setEngineControls` below): the page by default.
  let engineControls = false;
  if (opts.engineControls) { engineControls = true; worker.postMessage({ type: "engineControls", on: true }); node.port.postMessage({ type: "engineControls", on: true }); }
  let current = song;
  // ---------- the live path (A3d): see host/live.ts ----------
  const codes: Record<string, ModuleCode> = Object.fromEntries(loaded.flatMap((l) => (l.code ? [[l.info.type, l.code]] : [])));
  const infos = new Map(loaded.map((l) => [l.info.type, l.info] as const));
  const wasmUrls = new Map(loaded.flatMap((l) => (l.wasmUrl ? [[l.info.type, l.wasmUrl] as const] : [])));
  /** Decoded samples for the live engine: the page's own copies (the Worker took the transferred ones), fetched when a channel is armed. */
  const liveSamples: Record<string, SampleData> = {};
  const bindings: { slot: number; key: string; param: string }[] = [];
  let armed: string | null = null;
  /** The analysis feed's slots: the unit each watches, or null when free. */
  const voiceSlots: (symbol | null)[] = Array.from({ length: VOICE.SLOTS }, () => null);
  let destroyed = false;
  const spectrumSlots: (string | null)[] = Array.from({ length: SPEC_ROWS.SLOTS }, () => null);
  /** How the armed channel is heard: "shared" through the song's own engine (the default, LABS §66), or "light" (the dry engine on the audio thread). */
  let armMode: "shared" | "light" = "shared";
  let oracleMonitor: string | null = null;
  let posted: string | null | undefined;
  const postMonitor = () => {
    const channel = armed !== null && armMode === "shared" ? armed : oracleMonitor;
    if (channel !== posted) { posted = channel; worker.postMessage({ type: "monitor", channel, ...(opts.monitorAheadMs !== undefined ? { aheadMs: opts.monitorAheadMs } : {}) }); }
  };
  /** A live note for the armed channel, by the way it is monitored. */
  const live = (kind: number, a = 0, b = 0, c = 0) => {
    if (armMode === "shared") { worker.postMessage({ type: "live", kind, a, b, c }); return true; }
    return pushLiveNote(v, kind, a, b, c);
  };
  let liveCompiled: Compiled | undefined;
  let disarmReason = "";
  node.port.onmessage = ({ data }) => {
    if (data?.type === "disarmed") { armed = null; liveCompiled = undefined; disarmReason = String(data.reason ?? ""); opts.onLiveDisarm?.(disarmReason); }
    else if (data?.type === "error") errors.push(String(data.message));
  };
  const postToPlayer = (msg: Record<string, unknown>) => {
    // Always send module BYTES to the worklet, never compiled WebAssembly.Module objects: posting a Module into an AudioWorklet can succeed
    // on this side and still fail to arrive (a silent `messageerror` in the worklet), which left the light live engine unarmed and every
    // key played while the song was stopped silent (2026-10-12, found with the Launchkey).
    void (async () => {
      const live = (msg.live ?? msg.audition) as LiveProgram;
      const beat = position(), bpm = bpmAt(current.tempo, beat);
      live.events = [...(live.events ?? []), ...canvasClockValues(live.program, beat, bpm)];
      for (const type of Object.keys(live.modules)) {
        if (type === CANVAS_BLEND) { live.modules[type] = { bytes: canvasBlendBytes().buffer as ArrayBuffer, meta: canvasBlendMeta }; continue; }
        const url = wasmUrls.get(type);
        if (url) live.modules[type] = { bytes: await (await fetch(url)).arrayBuffer(), meta: live.modules[type]!.meta } as LiveModule;
      }
      node.port.postMessage(msg);
    })().catch((e) => { errors.push(`player: the arm message could not be sent (${String((e as Error)?.message ?? e)})`); });
  };
  /** Decode what a one-channel song needs, for the live engine. */
  const needSamples = async (one: Song) => {
    const missing = sampleAssets(one).filter((id) => !liveSamples[id]);
    if (missing.length) Object.assign(liveSamples, await fetchSamples(opts.runtimeUrl, missing, opts.resolveSample));
    return Object.fromEntries(sampleAssets(one).flatMap((id) => (liveSamples[id] ? [[id, liveSamples[id]!] as const] : [])));
  };
  /** The module types the render Worker was given (at the start, or by a `modules` message since). */
  const workerHas = new Set(loaded.map((l) => l.info.type));
  const failedTypes = new Set<string>();
  /** Load the module types that are not known yet (a song can gain one after the start: Add track). Throws for a type that cannot be loaded. */
  const ensureModules = async (types: Iterable<string>) => {
    for (const t of types) {
      if (infos.has(t)) continue;
      if (failedTypes.has(t)) continue;
      let l: Awaited<ReturnType<typeof loadModule>>;
      try { l = await loadModule(opts.runtimeUrl, t); }
      catch (error) {
        if (!t.startsWith("canvas:")) throw error;
        failedTypes.add(t); errors.push(`${t}: ${error instanceof Error ? error.message : String(error)}. Playing feedback at 128 samples.`); continue;
      }
      infos.set(t, l.info);
      costs.set(t, l.cost);
      if (l.code) codes[t] = l.code;
      if (l.wasmUrl) wasmUrls.set(t, l.wasmUrl);
    }
  };
  /** Hand the Worker the code of the types a song needs that it does not have yet. */
  const giveWorkerModules = (types: Iterable<string>) => {
    const fresh = [...types].filter((t) => !workerHas.has(t) && infos.has(t));
    if (!fresh.length) return;
    worker.postMessage({ type: "modules", modules: Object.fromEntries(fresh.flatMap((t) => (codes[t] ? [[t, codes[t]!]] : []))), infos: fresh.map((t) => [t, infos.get(t)!]) });
    fresh.forEach((t) => workerHas.add(t));
  };
  /**
   * Make a song's module types available to both engines. Resolves true when every type is there; a type that cannot be loaded is
   * reported once as one plain error and resolves false (the song is then not sent: the engine keeps playing the last one it could).
   */
  const prepareModules = async (song: Song): Promise<boolean> => {
    const types = [...typesOf(song)];
    try { await ensureModules(types); } catch {
      const bad = types.filter((t) => !infos.has(t) && !failedTypes.has(t));
      for (const t of bad) { failedTypes.add(t); errors.push(`Module ${t} isn't available (it was not found under ${opts.runtimeUrl}).`); }
      return false;
    }
    giveWorkerModules(types);
    return true;
  };
  const armChannel = async (channelId: string): Promise<boolean> => {
    const one = liveSong(current, channelId);
    if (!one) return false;
    if (!(await prepareModules(one))) return false;
    const samples = await needSamples(one);
    const built = buildLiveProgram(current, channelId, infos, codes, { samples, binds: bindings, beat: position() });
    if (!built) return false;
    postToPlayer({ type: "arm", live: built.live });
    armed = channelId; liveCompiled = built.compiled; disarmReason = "";
    return true;
  };
  const haveSamples = new Set(Object.keys(samples));
  /** Load the samples a newer song refers to and hand them to the Worker, which rebuilds the kit at the audible position. */
  const ensureSamples = async (next: Song) => {
    const missing = sampleAssets(next).filter((id) => !haveSamples.has(id));
    if (!missing.length) return;
    missing.forEach((id) => haveSamples.add(id)); // asked once; a failed download is not retried until the page reloads
    const more = await fetchSamples(opts.runtimeUrl, missing, opts.resolveSample);
    const lostFreeze = next.channels.filter((c) => freezeStatus(next, c.id) === "frozen").map((c) => frozenState(c)?.asset.id).find((id) => id && missing.includes(id) && !more[id]);
    if (lostFreeze) { missing.forEach((id) => haveSamples.delete(id)); throw new Error(`Frozen audio ${lostFreeze} could not be loaded. Locate it in Project, Missing media.`); }
    if (Object.keys(more).length) worker.postMessage({ type: "samples", samples: more, atBeat: position() }, transferList(more));
  };
  const bpmNow = (s: Song) => { const t = s.tempo; let bpm = t[0]!.bpm; const b = position(); for (const p of t) if (p.beat <= b) bpm = p.bpm; return bpm; };
  let songChain: Promise<void> = Promise.resolve();
  // ---------- recording and note repeat ----------
  let rec: { channel: string; recorder: Recorder; opts: RecordOptions } | null = null;
  let repeatNow = 0;
  let slots = 0;
  let watches = 0;
  let appliedSeq = 0;
  /** Reserve a slot bound to an engine parameter (and tell the live engine when the unit is the armed channel's, or a node). */
  const bindSlot = (key: string, param: string) => {
    const slot = slots++;
    worker.postMessage({ type: "bind", slot, key, param, seq: Atomics.load(v.paramSeq, slot) });
    bindings.push({ slot, key, param });
    if (armed !== null && (key.startsWith(`${armed}/`) || key === NODE_KEY || key === HOLD_KEY)) node.port.postMessage({ type: "bind", bind: { slot, key, param } }); // the live engine follows this knob too
    return slot;
  };
  /** One slot per node (a control, a macro, a hold flag), made when it first moves. */
  const nodeSlots = new Map<string, number>();
  const nodeSlot = (key: string, param: string) => {
    const id = `${key}\u0000${param}`;
    let slot = nodeSlots.get(id);
    if (slot === undefined) { slot = bindSlot(key, param); nodeSlots.set(id, slot); }
    return slot;
  };
  let lastBeat = { hb: 0, at: performance.now() };
  /** The beat the listener hears now, in playback time (see `position` below). */
  const position = () => beatAt(current.tempo, (audibleFrame(v) - (keys?.latency ?? 0)) / sr - (ctx.outputLatency || ctx.baseLatency || 0) - outputDelay);
  const heardRingFrame = () => load(v, RING.READ) - Math.round(((ctx.outputLatency || ctx.baseLatency || 0) + outputDelay) * sr);
  const taps = new TapPool(v.cap * 2, sr, heardRingFrame, (slot, key, side, ring) => worker.postMessage({ type: "tap", slot, key, side, ring }));
  const transport = {
    node,
    /** The only node feeding destination. Taps are unity branches on this protected output. */
    output,
    outputLatencySeconds: outputDelay,
    /** Monitoring conversion belongs BEFORE output protection, never between it and destination. */
    setMono(on: boolean) {
      if (on && !monoNode) {
        monoNode = ctx.createGain();
        monoNode.channelCount = 1;
        monoNode.channelCountMode = "explicit";
        monoNode.channelInterpretation = "speakers";
        node.disconnect(output); node.connect(monoNode); monoNode.connect(output);
      } else if (!on && monoNode) {
        node.disconnect(monoNode); monoNode.disconnect(); monoNode = undefined; node.connect(output);
      }
    },
    get keys() { return keys!; },
    /** The sample asset ids the engine could not get (see `Keys.missingSamples`); empty when all are loaded. */
    get missingSamples(): string[] { return keys?.missingSamples ?? []; },
    errors,
    play: () => Atomics.store(v.flags, FLAG.PLAYING, 1),
    stop: () => Atomics.store(v.flags, FLAG.PLAYING, 0),
    seek(beat: number) {
      worker.postMessage({ type: "seek", beat });
      if (liveCompiled) node.port.postMessage({ type: "values", changes: canvasClockValues(liveCompiled.program, beat, bpmAt(current.tempo, beat)) });
    },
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
      // Sent in order through one chain: a song that gains a module type (Add track: Acid, a new effect) first has that module loaded
      // (the page fetches it from the runtime folder) and handed to the Worker, then the song itself goes.
      songChain = songChain.then(async () => {
        if (!(await prepareModules(next)) || destroyed) return;
        const audibleSong = retainCanvasPrograms(engineSong, next);
        engineSong = audibleSong;
        // Load a new freeze before bypassing its instrument; no silent gap while the WAV arrives.
        if (next.channels.some((c) => freezeStatus(next, c.id) === "frozen")) await ensureSamples(next);
        budget = budgetOf(next);
        worker.postMessage({ type: "song", song: audibleSong, atBeat: heard });
        node.port.postMessage({ type: "tempo", tempo: next.tempo, loop: next.loop }); // note repeat's grid follows the song
        void ensureSamples(next);
        // The live engine follows the song: values go to it as parameter events; a change of the channel's structure rebuilds it.
        // Shared monitoring needs nothing here: the Worker's engine is the song's.
        if (armed !== null && armMode === "light") {
          const channel = armed, one = liveSong(audibleSong, channel);
          if (!one) { node.port.postMessage({ type: "disarm" }); armed = null; liveCompiled = undefined; return; }
          const compiled = compileSong(one, infos);
          if (liveCompiled && structureKey(compiled) === structureKey(liveCompiled)) {
            const tempo = compiled.program.units.flatMap((u) => ((u.kind === "effect" || u.kind === "instrument" || u.kind === "samplesynth" || u.kind === "wavetable") && TEMPO_SYNCED.has(u.type) ? [{ key: u.key, param: "bpm", value: bpmNow(next) }] : []));
            node.port.postMessage({ type: "values", changes: [...valueChanges(liveCompiled, compiled), ...tempo, ...canvasClockValues(compiled.program, heard, bpmNow(next))], sequencers: sequencerPlans(compiled.program) });
            liveCompiled = compiled;
          } else void armChannel(channel);
        }
      }).catch((e) => { errors.push(String((e as Error)?.message ?? e)); });
    },
    /**
     * Reserve a knob slot bound to an engine parameter; move it with setParam(slot, value). The slot's
     * change counter is read here and sent along, so a setParam made right after bind (even in the
     * same tick, before the Worker has seen the message) is not lost, and bind alone changes nothing.
     */
    bind(key: string, param: string) { return bindSlot(key, param); },
    setParam: (slot: number, value: number) => writeParam(v, slot, value),
    /**
     * THE HAND-OVER (A16). Cables whose source is a control or a macro are applied either by the page (false, the default: it pushes the value each
     * cable makes through knob slots, as before) or by the engine (true: it evaluates them itself, in the render and in the live engine, from the node
     * values below). One switch for the whole song, so a cable is never applied twice. When it is true the page must push only each knob's OWN value
     * (the base) through slots and the controls through `setControl`/`setMacro`.
     */
    setEngineControls(on: boolean) {
      engineControls = on;
      worker.postMessage({ type: "engineControls", on });
      node.port.postMessage({ type: "engineControls", on });
    },
    get engineControls() { return engineControls; },
    /**
     * A control moved: ONE value for the whole control (an XY pad moves two: call once per `axis`, "x" or "y"; undefined is the only axis of a slider, knob,
     * pad or toggle), in unit space (0..1). Everything cabled to it follows inside the engine. It travels through a knob slot (the same low-latency path
     * as a knob): the Worker applies it at the render cursor of its next chunk (a chunk is 512 frames, 10.7 ms), so it is heard once the audio already
     * buffered has played: at most the ahead time (200 ms while a control is touched, 400 ms listening) after the call; the armed channel's live engine
     * takes it at its next 128-frame quantum (about 3 ms). Cheap to call at touch rate: it is one number written to shared memory.
     */
    /** Hardware values follow the same engine node event path as surface controls. */
    setMidi(midi: Record<string, number>) { const values = { ...midi }; songChain = songChain.then(() => { if (!destroyed) worker.postMessage({ type: "midi", midi: values }); }); },
    setControl(id: string, axis: "x" | "y" | undefined, value: number) { writeParam(v, nodeSlot(NODE_KEY, `control:${id}${axis === "y" ? "/y" : ""}`), Math.min(1, Math.max(0, value))); },
    /** A channel's instrument macro (`m1`..`m4`) moved to `value` (0..1): as `setControl`. */
    setMacro(channel: string, id: string, value: number) { writeParam(v, nodeSlot(NODE_KEY, `macro:${channel}/${id}`), Math.min(1, Math.max(0, value))); },
    /** A finger holds (true) or releases (false) a control: while held its own value wins over the cables into it (touch takes over). The engine side of the seam; the page calls it on touch start and end. */
    holdControl(id: string, axis: "x" | "y" | undefined, held: boolean) { writeParam(v, nodeSlot(HOLD_KEY, `control:${id}${axis === "y" ? "/y" : ""}`), held ? 1 : 0); },
    /** A held instrument or insert parameter bypasses its incoming cables through the same live slot path. */
    holdParam(key: string, param: string, held: boolean) { writeParam(v, nodeSlot(HOLD_KEY, `${key}\0${param}`), held ? 1 : 0); },
    holdMacro(channel: string, id: string, held: boolean) { writeParam(v, nodeSlot(HOLD_KEY, `macro:${channel}/${id}`), held ? 1 : 0); },
    /**
     * READ-BACK for checks: the value the running engine last applied to parameter `param` of unit `key` (a unit key of `keys`: "bass/inst",
     * "bass/strip", "master/lim"; a control or macro as key "@node", param "control:<id>[/y]" or "macro:<channel>/<id>", unit space), as the render
     * Worker's engine has it now: it is AHEAD of the listener by the buffered audio (up to the ahead time). Resolves undefined for a unit or parameter the engine
     * does not have. One message to the Worker and one back (a few ms): meant for tests, the bridge and the Patch view's orbs, not for every frame.
     */
    appliedValue(key: string, param: string): Promise<number | undefined> {
      const id = ++appliedSeq;
      return new Promise((resolve) => { appliedWaiting.set(id, resolve); worker.postMessage({ type: "applied", id, key, param }); });
    },
    /**
     * Play a note on a channel's instrument now (a pad tapped, an on-screen key): a MIDI note-on at the
     * render cursor, heard once the buffered audio has played (at most the ahead time, about 200 ms).
     * Good enough to audition a sound; the immediate path for playing is task A3d. False when the
     * channel has no instrument in the running engine.
     */
    noteOn(channelId: string, note: number, velocity = 100, accent = false) {
      // Recording takes the same calls the page already makes, stamped with the beat the listener hears at the call.
      if (rec?.channel === channelId) rec.recorder.noteOn(note & 127, Math.max(1, Math.min(127, velocity)) / 127, position(), accent);
      if (armed === channelId) return live(LIVE_NOTE.ON, note & 127, Math.max(1, Math.min(127, Math.round(velocity))), accent ? 1 : 0);
      const key = keys?.channels[channelId]?.instrument;
      if (key === undefined) return false;
      worker.postMessage({ type: "note", key, midi: [0x90, note & 127, Math.max(1, Math.min(127, Math.round(velocity)))] });
      return true;
    },
    noteOff(channelId: string, note: number) {
      if (rec?.channel === channelId) rec.recorder.noteOff(note & 127, position());
      if (armed === channelId) return live(LIVE_NOTE.OFF, note & 127);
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
    meter: (id: number) => readMeter(v, id, heardRingFrame()),
    /** Post-fader peak of a strip (a channel's or bus's `strip` key from `keys`, or `keys.master`) as the listener hears it: { left, right } linear, per rendered chunk (about 11 ms); NaN when the strip has no meter. */
    /**
     * THE ANALYSIS FEED (T22): a spectrum of unit `key` (a key of `keys`: an insert "bass/eq", an instrument, a strip, `keys.master`) computed in
     * the render Worker, never on this thread. Returns a reader that gives the newest SPEC_ROWS.BANDS band levels (dB, 20 Hz to 20 kHz,
     * log-spaced; 0 dB is a full-scale sine) as the listener hears them now, or undefined before the first; and `stop` to free the slot.
     * Up to SPEC_ROWS.SLOTS at once. Meant for one requestAnimationFrame loop per page (meters.ts), not for every component.
     */
    /** Insert main input/output; FFT runs on this page only when read, once per audible T22 hop. */
    tap(key: string, side: TapSide) {
      if (destroyed || !keys?.audioTapKeys?.includes(key)) return undefined;
      return taps.open(key, side);
    },
    /** Raw post-strip PCM for a page AudioWorklet. The reader aligns itself to `heardFrames`, not render-ahead time. */
    tapAudio(key: string, side: TapSide) {
      if (destroyed || !keys?.audioTapKeys?.includes(key)) return undefined;
      const lease = taps.openAudio(key, side);
      return lease && Object.assign(lease, { shared, heardFrames: Math.round(((ctx.outputLatency || ctx.baseLatency || 0) + outputDelay) * sr) });
    },
    /** Voice readback uses the same latency-corrected cursor as the analysis feed. */
    voice(key: string): VoiceFeed | undefined {
      if (destroyed) return undefined;
      const slot = voiceSlots.indexOf(null);
      if (slot < 0) return undefined;
      const token = Symbol(key); voiceSlots[slot] = token;
      // Invalidate before posting, so a reused slot cannot expose its old node.
      for (let r = 0; r < VOICE.ROWS; r++) Atomics.store(v.voiceStamps, slot * VOICE.ROWS + r, -1n);
      worker.postMessage({ type: "voice", slot, key });
      const row = new Float64Array(VOICE.COLS);
      return {
        read: () => {
          if (destroyed || voiceSlots[slot] !== token) return undefined;
          const at = heardRingFrame();
          if (!readVoiceRow(v, slot, at, row)) return undefined;
          const songFrame = load(v, RING.SONG_FRAME) + at - load(v, RING.EPOCH_START);
          return decodeVoice(row, songFrame, sr, { tempo: current.tempo, loop: current.loop });
        },
        stop: () => {
          if (voiceSlots[slot] !== token) return;
          voiceSlots[slot] = null;
          if (!destroyed) worker.postMessage({ type: "voice", slot, key: null });
        },
      };
    },
    spectrum(key: string) {
      if (destroyed) throw new Error("Transport is closed.");
      const slot = spectrumSlots.indexOf(null);
      if (slot < 0) throw new Error("Too many spectra watched at once.");
      spectrumSlots[slot] = key;
      worker.postMessage({ type: "spectrum", slot, key });
      const out = new Float32Array(SPEC_ROWS.BANDS);
      let stopped = false;
      return {
        get closed() { return stopped || destroyed; },
        read: (): Float32Array | undefined => (!stopped && !destroyed && readSpectrum(v, slot, heardRingFrame(), out) ? out : undefined),
        stop: () => { if (stopped) return; stopped = true; spectrumSlots[slot] = null; worker.postMessage({ type: "spectrum", slot, key: null }); },
      };
    },
    stripMeter(stripKey: string) {
      const col = keys?.meters?.strips[stripKey];
      if (col === undefined) return { left: NaN, right: NaN };
      const at = heardRingFrame();
      return { left: readMeter(v, col, at), right: readMeter(v, col + 1, at) };
    },
    /**
     * Arm a channel for playing (the track on the roll or the keys, the Drum Kit on the Drums tab), or `null` to disarm. Only one channel
     * is armed at a time. Arming compiles the channel's instrument, inserts and strip into a small engine that runs on the audio
     * thread (one WASM memory more; a moment of work on the audio thread, once), so `noteOn` answers within one quantum. Notes are DRY
     * there (no sends, no duck, no master limiter, see engine/live.ts); the song's own notes keep coming from the Worker. Resolves true when the channel
     * is armed, false when it has no instrument. Re-arm after a song edit is automatic (values follow, a structural change rebuilds).
     * The player disarms by itself if the live engine keeps missing its deadline (`stats().live.disarms` rises, `onLiveDisarm` is called).
     */
    oracle(msg: OracleMessage) { worker.postMessage({ type: "oracle", msg }); },
    onOracleState(listener: (state: OracleState) => void) {
      oracleListeners.add(listener);
      return () => { oracleListeners.delete(listener); };
    },
    /**
     * Window visibility enables the same 20 ms shared monitor as arm(). One owner for the Worker's monitored channel: the armed
     * track (shared) wins, an open Oracle window is the fallback, so neither can leave the other's keys silent or held.
     */
    monitorOracle(channelId: string | null) { oracleMonitor = channelId; postMonitor(); },
    async arm(channelId: string | null, mode: "shared" | "light" = "shared"): Promise<boolean> {
      // Whatever was armed stops first, on the path it used (the shared monitor is re-posted below, so an Oracle window keeps it).
      if (armed !== null) {
        if (armMode !== "shared") node.port.postMessage({ type: "disarm" });
        armed = null; liveCompiled = undefined;
      }
      if (channelId === null) { postMonitor(); return true; }
      armMode = mode;
      if (mode === "light") { postMonitor(); return armChannel(channelId); }
      // Shared (LABS §66, the user's choice): the Worker's engine plays the notes through the whole song at a short render-ahead.
      if (!keys?.channels[channelId]?.instrument) { postMonitor(); return false; }
      armed = channelId; disarmReason = "";
      postMonitor();
      return true;
    },
    /**
     * Note repeat on the live engine: while a note is held on the armed channel it is re-triggered on the song's grid ("1/8", "1/16",
     * "1/32" and the triplets "1/8t", "1/16t", "1/32t"), to the frame on the audio thread; "off" stops. The grid is the song's own
     * (multiples of the step from beat 0 in playback time), so repeats land on the 1/16 lines, not relative to the press. Only notes
     * played through `noteOn` of the armed channel repeat. A recording in progress writes the repeats as notes.
     */
    repeat(rate: RepeatRate | "off") {
      const ticks = repeatTicks(rate);
      if (ticks === undefined) return false;
      repeatNow = ticks;
      rec?.recorder.setRepeat(ticks);
      worker.postMessage({ type: "live", kind: LIVE_NOTE.REPEAT, a: 0, b: 0, c: ticks }); // both paths keep the grid, so switching mode keeps it
      return pushLiveNote(v, LIVE_NOTE.REPEAT, 0, 0, ticks);
    },
    /** The pressure of a held pad changed (velocity 1..127): the repeats of that note use it from now on, live and in a recording. */
    pressure(channelId: string, note: number, velocity: number) {
      const vel = Math.max(1, Math.min(127, Math.round(velocity)));
      if (rec?.channel === channelId) rec.recorder.pressure(note & 127, vel / 127, position());
      return armed === channelId ? live(LIVE_NOTE.PRESSURE, note & 127, vel) : false;
    },
    /**
     * Recording played notes into a pattern. `start(channel, opts)` begins a take on a channel: from then on the `noteOn` / `noteOff`
     * calls for that channel are stamped with the audible beat (`position()`, in playback time, through the loop). `opts` are the
     * Recorder's (grid, strength, minLength, fixedLength, latencyMs, loop, origin, lengthBeats, existing notes for overdub). `stop()` ends
     * the take and returns what to write: `{ add: notes, remove: ids }`, for ONE command envelope. Nothing is written by the transport.
     * A note written at the audible position is behind the render cursor (about 200 ms ahead), so it is not heard twice in the same pass.
     */
    record: {
      start(channelId: string, opts: RecordOptions = {}) {
        rec = { channel: channelId, opts, recorder: new Recorder({ bpm: bpmNow(current), loop: current.loop, ...opts }) };
        rec.recorder.setRepeat(repeatNow);
      },
      stop(): RecordResult {
        const r = rec?.recorder.stop(position()) ?? { add: [], remove: [] };
        rec = null;
        return r;
      },
      /** What would be written now, without ending the take. */
      peek(): RecordResult { return rec?.recorder.result(position()) ?? { add: [], remove: [] }; },
      get active(): string | null { return rec?.channel ?? null; },
    },
    /** The armed channel, or null. */
    get armed(): string | null { return armed; },
    /**
     * Play one note of a temporary instrument on the live engine, without touching the track (auditioning a Sound): the module with
     * `params` (and `data` for a Drum Kit's pads or a Sample Synth's sample) plays `note` for `ms` milliseconds, then its tail dies away
     * and it is freed after 2.5 s more. A new audition replaces a running one. Works with nothing armed. Resolves false if the module
     * cannot be loaded.
     */
    async audition(a: { module: string; params?: Record<string, number>; data?: Record<string, unknown>; note: number; velocity?: number; ms: number }): Promise<boolean> {
      try {
        await ensureModules([canonicalModuleId(a.module)]);
        const one = SongSchema.parse({
          schemaVersion: 1, id: "audition", title: "Audition", created: "x", updated: "x", tempo: current.tempo,
          channels: [{ id: "__audition", name: "Audition", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: a.module, version: "0.1.0" }, state: { params: a.params ?? {}, ...(a.data ? { data: a.data } : {}) } }] } }],
        });
        const samples = await needSamples(one);
        const built = buildLiveProgram(one, "__audition", infos, codes, { samples, beat: position() });
        if (!built) return false;
        postToPlayer({ type: "audition", audition: { ...built.live, note: a.note, velocity: a.velocity ?? 100, ms: a.ms } satisfies LiveAudition });
        return true;
      } catch (e) { errors.push(String((e as Error)?.message ?? e)); return false; }
    },
    /**
     * The song frame the listener hears now, in PLAYBACK time at the song's sample rate (the same clock as `position()`, in frames):
     * correct to within one audio quantum (128 frames) plus the output latency, which it subtracts when the browser reports it.
     */
    audibleFrame: () => audibleFrame(v) - (keys?.latency ?? 0) - Math.round(((ctx.outputLatency || ctx.baseLatency || 0) + outputDelay) * sr),
    /** The playback beat the Worker has rendered up to. A note recorded at or after this beat is also sounded by the Worker (see the contract in LABS 41). */
    renderedBeat: () => beatAt(current.tempo, (load(v, RING.SONG_FRAME) + Math.max(0, load(v, RING.WRITTEN) - load(v, RING.EPOCH_START))) / sr),
    /**
     * Fetch the samples the engine could not get (`ids`, default `missingSamples`) again through `resolveSample` and hand the ones that
     * arrive to the Worker, which rebuilds at the audible position without stopping playback (a seek with a short fade). Resolves with the
     * ids that are still missing after this try; `keys.missingSamples` is updated when the Worker has taken them.
     */
    async retrySamples(ids?: string[]): Promise<string[]> {
      const want = [...new Set(ids ?? keys?.missingSamples ?? [])];
      if (!want.length) return [];
      const more = await fetchSamples(opts.runtimeUrl, want, opts.resolveSample);
      for (const id of Object.keys(more)) haveSamples.add(id);
      if (Object.keys(more).length) worker.postMessage({ type: "samples", samples: more, atBeat: position() }, transferList(more));
      return want.filter((id) => !(id in more));
    },
    /** While the user touches a control, render closer to the playhead so changes are heard sooner. */
    touch: (active: boolean) => Atomics.store(v.flags, FLAG.AHEAD_FRAMES, active ? activeFrames : aheadFrames),
    setMaster: (gain: number) => { v.master[0] = gain; },
    /** Silence now: stop, drop the buffered audio, and restart the engine (voices, tails) at the playhead. */
    panic() {
      pushLiveNote(v, LIVE_NOTE.ALL_OFF);
      pushLiveNote(v, LIVE_NOTE.ALL_OFF, 0, 0, 0, 1);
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
      const underruns = Atomics.load(v.flags, FLAG.UNDERRUNS);
      const ringMs = Math.max(0, load(v, RING.WRITTEN) - Math.max(load(v, RING.READ), load(v, RING.EPOCH_START))) * 1000 / sr;
      return {
        cpu: { load: cpu.load, loadPeak: cpu.loadPeak, ringMs, underruns },
        stretchFallbacks: playing ? cpu.stretchFallbacks : { count: 0, latest: [] },
        /** Descriptor budget in percent of a phone core, never a measured load. */
        budget,
        underrunLoad: Atomics.load(v.flags, FLAG.UNDERRUN_LOAD_PPM) / 1_000_000,
        underrunRingMs: Atomics.load(v.flags, FLAG.UNDERRUN_FRAMES) * 1000 / sr,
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
        /** The live engine: armed channel, quanta it has rendered, quanta it was slow or late in, times the guard disarmed it by itself. */
        live: { armed, mode: armMode, workletArmed: Atomics.load(v.flags, FLAG.LIVE_STATE) === 1, monitoring: Atomics.load(v.flags, FLAG.MONITOR) === 1, quanta: Atomics.load(v.flags, FLAG.LIVE_QUANTA), overruns: Atomics.load(v.flags, FLAG.LIVE_OVERRUNS), disarms: Atomics.load(v.flags, FLAG.LIVE_DISARMS), lastDisarmReason: disarmReason },
      };
    },
    destroy() {
      destroyed = true; voiceSlots.fill(null);
      taps.close();
      oracleListeners.clear();
      worker.postMessage({ type: "close" });
      worker.terminate();
      node.disconnect();
      monoNode?.disconnect();
      output.disconnect();
    },
  };
  // The worker is already rendering the block fallback. Cached programs load
  // in the background and swap through the same ordered song-update path.
  if (requested.some((t) => t.startsWith("canvas:"))) transport.setSong(song);
  return transport;
}
export type Transport = Awaited<ReturnType<typeof createTransport>>;
