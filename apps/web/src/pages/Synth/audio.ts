import { director } from "../../debug/director.ts";
import { noteInput, noteTail, rememberNotice, rememberProblem } from "../../debug/reporters.ts";
import { attachOutputTap, releaseOutputTap, noteOutput } from "../../debug/output.ts";
// The audio session: one AudioContext and one transport for the Synth tab, started by a tap
// (Chrome keeps sound off until then), and the glue between the song store and the engine.
//
// Live values: while a control is dragged, its value goes straight to the transport's parameter
// slot (liveParam). The song is edited once, when the gesture ends; a subscription then pushes any
// value that differs from what the engine last got (pushBound), so a commit, an undo and a redo all
// reach the engine the same way.
//
// The song: every change to the song in the store is sent to the transport (setSong), also while
// playing. The engine keeps live values across seek, stop and panic, and a value or note edit
// neither rebuilds nor seeks (only a changed graph rebuilds, at the audible position), so nothing
// has to be re-sent before Stop, Panic or a seek: the worker already holds the newest song.
//
// Looping: the engine plays through the loop without a break (its scheduler wraps the notes), and
// counts playback time, which keeps running. The playhead asks the transport for songPosition(),
// which maps that time back into the loop of the song the engine is playing.
import { createTransport, type StretchFallbackStats, type Transport } from "@creation-studio/synth/browser";
import type { ConnectionSource, ConnectionTarget } from "@creation-studio/synth";
import { create } from "zustand";
import { LIVE_NO_INSTRUMENT, LIVE_NOTICE, armNext, liveFailed, playNote } from "./arming.ts";
import type { AuditionCall } from "./audition.ts";
import { measureLevels, type Observation } from "./bridge-handler.ts";
import { sameTarget, sourceKey } from "./bay.ts";
import { macrosOf } from "./macros.ts";
import { resolveSampleWav } from "./samples.ts";
import type { MeterSource } from "./meters.ts";
import { monitorGain, useMonitor, type MonitorState } from "./monitor.ts";
import { baseValue, engineKeyOf, rackTargets, targetExists, targetId, type ParamTarget } from "./params.ts";
import { synthStore, type SynthState } from "./store.ts";
import { explainAudioError, checkSupport, type AudioIssue } from "./support.ts";

export type AudioStatus = "off" | "starting" | "ready" | "error";

export type AudioState = {
  status: AudioStatus;
  issue: AudioIssue | undefined;
  playing: boolean;
  /** Underruns the transport has counted, and how many of them you have acknowledged. */
  underruns: number;
  acked: number;
  /** Errors the engine's Worker reported. */
  engineErrors: string[];
  wakeLock: "off" | "held" | "unsupported" | "failed";
  sampleRate: number | undefined;
  /** Whether the audible true-peak guard is reducing right now. */
  guardActive: boolean;
};

export const useAudio = create<AudioState>()(() => ({
  status: "off",
  issue: undefined,
  playing: false,
  underruns: 0,
  acked: 0,
  engineErrors: [],
  wakeLock: "off",
  sampleRate: undefined,
  guardActive: false,
}));
const set = (patch: Partial<AudioState>) => useAudio.setState(patch);

/** Apply the output guard's edge-triggered state without waking audio subscribers for duplicate messages. */
export function setGuardActive(active: boolean) {
  if (useAudio.getState().guardActive !== active) set({ guardActive: active });
}

/** How long the engine may take to start before we call it failed. */
const START_TIMEOUT_MS = 20_000;
const STATUS_POLL_MS = 250;

type Slot = { id: number; target: ParamTarget; last: number | undefined };

let ctx: AudioContext | undefined;
let transport: Transport | undefined;
/** Raw master PCM branch for live ears. T22's log bands cannot recover pitch or K-weighted power. */
export function masterAnalysisSource(): { context: AudioContext; source: AudioNode } | undefined {
  return ctx && transport ? { context: ctx, source: transport.node } : undefined;
}
/** Raw post-strip PCM for Ears. A refused lease means all four signal taps are in use. */
export function trackAnalysisSource(channel: string) {
  if (!ctx || !transport) return { error: "Start the audio engine to listen to the selected track." } as const;
  const strip = transport.keys.channels[channel]?.strip;
  if (!strip) return { error: "The selected track is not available to listen to." } as const;
  const tap = transport.tapAudio(strip, "post");
  if (!tap) return { error: "All 4 track-analysis tap leases are in use. Ears is staying on the master." } as const;
  return { context: ctx, tap } as const;
}
/** Listeners told when the transport is created (with the context's sample rate) and when it goes (undefined); called at once with the current one. */
const transportListeners = new Set<(t: Transport | undefined, sampleRate: number) => void>();
export function onTransport(fn: (t: Transport | undefined, sampleRate: number) => void): () => void {
  transportListeners.add(fn); fn(transport, ctx?.sampleRate ?? 48000);
  return () => { transportListeners.delete(fn); };
}
const announceTransport = () => { for (const fn of [...transportListeners]) fn(transport, ctx?.sampleRate ?? 48000); };
const stopListeners = new Set<() => void>();
export function onAudioStop(fn: () => void) { stopListeners.add(fn); return () => { stopListeners.delete(fn); }; }
const beforeStop = () => { for (const fn of [...stopListeners]) fn(); };
/** Unfolded audible clock for note recording and repeat, including successive loop passes. */
export const playbackBeat = () => transport?.position() ?? 0;
export const noteRepeat = (rate: import("@creation-studio/synth").RepeatRate | "off") => transport?.repeat(rate);
export const audioClock = () => ctx?.currentTime ?? 0;
const clicks = new Set<OscillatorNode>();
/** Page-only metronome: never enters the song, render worker or exported mix. */
export function metronomeClick(at: number, strong: boolean, level: number) {
  if (!ctx || !transport || ctx.state !== "running" || level <= 0) return;
  const osc = ctx.createOscillator(), gain = ctx.createGain();
  const time = Math.max(ctx.currentTime, at);
  osc.frequency.value = strong ? 1500 : 1000;
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(level * 0.25, time + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.035);
  osc.connect(gain); gain.connect(transport.output); clicks.add(osc);
  osc.onended = () => { clicks.delete(osc); osc.disconnect(); gain.disconnect(); };
  osc.start(time); osc.stop(time + 0.04);
}
export function silenceMetronome() { for (const osc of clicks) { try { osc.stop(); } catch { /* Already ended. */ } } }
let slots = new Map<string, Slot>();
let syncedSong: unknown;
let touching = 0;
/** Bumped when the session is torn down, so a start that was still loading knows it was overtaken. */
let generation = 0;
let unsubscribe: (() => void) | undefined;
let unsubscribeMonitor: (() => void) | undefined;
let spectrumSplitter: ChannelSplitterNode | undefined;
let spectrumNodes: AnalyserNode[] = [];
let spectrumBuffers: Float32Array<ArrayBuffer>[] = [];
let spectrumPower: Float32Array<ArrayBuffer> | undefined;
/** Meter ids the transport gave for watched units (`transport.watch`), by unit key: one watch per unit, kept until the session ends. */
const watched = new Map<string, number>();
let statusTimer = 0;
let sentinel: WakeLockSentinel | undefined;
const problems: string[] = [];

const note = (message: string) => {
  rememberProblem(message);
  director.event("system", "Audio notice", null, message);
  problems.push(`${new Date().toLocaleTimeString()} ${message}`);
  if (problems.length > 20) problems.shift();
};
/** Errors seen by this module (wake lock, start), for the Dev panel. */
export const localErrors = () => [...problems];

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error(`Timed out: ${what} took longer than ${ms / 1000} s.`)), ms);
    p.then(
      (v) => { window.clearTimeout(t); resolve(v); },
      (e: unknown) => { window.clearTimeout(t); reject(e); },
    );
  });
}

// ---------- wake lock ----------

async function acquireWakeLock() {
  if (!("wakeLock" in navigator)) return set({ wakeLock: "unsupported" });
  if (sentinel !== undefined && !sentinel.released) return;
  try {
    const lock = await navigator.wakeLock.request("screen");
    sentinel = lock;
    lock.addEventListener("release", () => {
      if (sentinel === lock) sentinel = undefined;
      if (useAudio.getState().wakeLock === "held") set({ wakeLock: "off" });
    });
    set({ wakeLock: "held" });
  } catch (e) {
    note(`Wake lock refused: ${e instanceof Error ? e.message : String(e)}`);
    set({ wakeLock: "failed" });
  }
}

function releaseWakeLock() {
  const lock = sentinel;
  sentinel = undefined;
  if (lock !== undefined && !lock.released) void lock.release().catch(() => undefined);
  if (useAudio.getState().wakeLock === "held") set({ wakeLock: "off" });
}

/** The browser drops the lock when the page is hidden; take it again when the page comes back and we are still playing. */
const onVisible = () => {
  if (document.visibilityState === "visible" && useAudio.getState().playing) void acquireWakeLock();
};

// ---------- engine sync ----------

/**
 * THE HANDOVER (A16): the engine applies the cables of controls and macros (`engineControls: true`), so the page sends each parameter's OWN base value through its
 * knob slot (the song's value, or the live knob value), never the cabled result, and sends every control (both XY axes) and every macro as one value with
 * `setControl` / `setMacro`. Otherwise a cable would apply twice. What the page SHOWS (rings, panel values) is still the cabled result, from the shared nodes.ts.
 */
const sentNodes = new Map<string, number>();
const savedNodes = new Map<string, number>();
const nodeArgs = (s: ConnectionSource): { id: string; axis: "x" | "y" | undefined; channel?: string } | undefined =>
  s.kind === "control" ? { id: s.ref, axis: s.axis === "y" ? "y" : "x" } : s.kind === "macro" ? { id: s.ref, axis: undefined, channel: s.channel } : undefined;

/** One control or macro moved to `value` (0..1): ONE number to the engine (live while dragged, and on commit). */
export function sendMidi(values: Record<string, number>) { transport?.setMidi(values); }

export function sendNode(source: ConnectionSource, value: number) {
  if (transport === undefined) return;
  const a = nodeArgs(source);
  if (a === undefined) return;
  sentNodes.set(sourceKey(source), value);
  if (a.channel !== undefined) transport.setMacro(a.channel, a.id, value);
  else transport.setControl(a.id, a.axis, value);
}

/** A finger holds (or lets go of) a control or macro: while held, its own value wins over the cables into it. */
export function holdNode(source: ConnectionSource, held: boolean) {
  if (transport === undefined) return;
  const a = nodeArgs(source);
  if (a === undefined) return;
  if (a.channel !== undefined) transport.holdMacro(a.channel, a.id, held);
  else transport.holdControl(a.id, a.axis, held);
}

/** Every control and macro the song stores, to the engine, when it differs from what was last sent (after a commit, an undo, a loaded song). */
function pushNodes(song: SynthState["song"]) {
  if (transport === undefined) return;
  const seen = new Set<string>();
  for (const c of song.surface.controls) {
    const axes: [ConnectionSource, number][] = [[{ kind: "control", ref: c.id }, c.value], ...(c.type === "xy" ? [[{ kind: "control", ref: c.id, axis: "y" } as ConnectionSource, c.value2 ?? 0] as [ConnectionSource, number]] : [])];
    for (const [s, v] of axes) {
      seen.add(sourceKey(s));
      if (savedNodes.get(sourceKey(s)) !== v) {
        savedNodes.set(sourceKey(s), v);
        if (sentNodes.get(sourceKey(s)) !== v) sendNode(s, v);
      }
    }
  }
  for (const ch of song.channels) {
    if (ch.instrument === undefined) continue;
    for (const m of macrosOf(song, ch.id)) {
      const s: ConnectionSource = { kind: "macro", channel: ch.id, ref: m.id };
      seen.add(sourceKey(s));
      if (savedNodes.get(sourceKey(s)) !== m.value) {
        savedNodes.set(sourceKey(s), m.value);
        if (sentNodes.get(sourceKey(s)) !== m.value) sendNode(s, m.value);
      }
    }
  }
  for (const k of sentNodes.keys()) if (!seen.has(k)) sentNodes.delete(k);
  for (const k of savedNodes.keys()) if (!seen.has(k)) savedNodes.delete(k);
}

function pushBound(song: SynthState["song"]) {
  if (transport === undefined) return;
  pushNodes(song);
  for (const slot of slots.values()) {
    // A unit the compiled program no longer has (a bypassed insert): the engine dropped its live value on the rebuild, so push it again when it returns.
    if (!targetExists(song, slot.target)) {
      slot.last = undefined;
      continue;
    }
    const v = baseValue(song, slot.target);
    if (v === undefined || v === slot.last) continue;
    transport.setParam(slot.id, v);
    slot.last = v;
  }
}

/** Send the song to the worker if it hasn't seen this version. Playing or not: only a changed graph rebuilds, at the audible position. */
function syncEngine(song: SynthState["song"]) {
  if (transport === undefined || syncedSong === song) return;
  transport.setSong(song);
  syncedSong = song;
}

function onSongChange(state: SynthState, previous: SynthState) {
  if (transport === undefined || state.song === previous.song) return;
  if (state.song.id !== previous.song.id) {
    savedNodes.clear();
    sentNodes.clear();
  }
  pushBound(state.song);
  syncEngine(state.song);
}

const startBeat = (song: SynthState["song"]) => (song.loop.enabled ? song.loop.start : 0);

// ---------- monitoring (MONO, DIM): what you hear, never the song ----------

/**
 * DIM is the transport's post-buffer gain. MONO averages L/R before the final output limiter.
 * The director taps that limiter's output, the only node feeding the speakers.
 */
function applyMonitor(m: MonitorState) {
  if (transport === undefined || ctx === undefined) return;
  transport.setMaster(monitorGain(m.dim));
  transport.setMono(m.mono);
  attachOutputTap(transport.output);
}

// ---------- status polling ----------

function statusTick() {
  if (transport === undefined) return;
  const s = transport.stats();
  const cur = useAudio.getState();
  if (s.underruns !== cur.underruns) { director.event("engine", "Underrun", false, `${s.underruns} total, render load ${(s.underrunLoad * 100).toFixed(1)} %, ring depth ${s.underrunRingMs.toFixed(1)} ms`); set({ underruns: s.underruns }); }
  if (s.errors.length !== cur.engineErrors.length) { for (const error of s.errors.slice(cur.engineErrors.length)) { rememberProblem(error); director.event("engine", "Engine error", false, error); } set({ engineErrors: [...s.errors] }); }
  const live = useLive.getState();
  if (s.live.overruns !== live.overruns || s.live.disarms !== live.disarms) setLive({ overruns: s.live.overruns, disarms: s.live.disarms });
}

// ---------- starting and stopping the session ----------

/** Start the audio. Call it from a tap: the AudioContext is created before anything is awaited. */
export async function startAudio(): Promise<boolean> {
  const { status } = useAudio.getState();
  if (status === "ready") return true;
  if (status === "starting") return false;
  director.event("engine", "Starting", null, "User requested sound engine");
  set({ status: "starting", issue: undefined });
  const missing = checkSupport();
  if (missing.length > 0) {
    set({ status: "error", issue: { title: "This browser can't run the sound engine", fix: missing.map((m) => m.fix).join(" ") } });
    director.event("engine", "Start refused", false, missing.map((m) => m.fix).join(" "));
    return false;
  }
  const mine = ++generation;
  let c: AudioContext | undefined;
  try {
    // The PC asks for small device buffers (task L: about 100 ms less between a key and the speaker); the phone keeps
    // "playback", whose larger buffers it needs (LABS §22). Same test as `isDesktop` in index.tsx.
    // `?latency=playback` (or `interactive`) in the address overrides it, to compare dropouts or to fall back if the PC crackles.
    const desktop = typeof matchMedia === "function" && matchMedia("(min-width: 1100px) and (pointer: fine)").matches;
    const asked = typeof location !== "undefined" ? new URLSearchParams(location.search).get("latency") : null;
    c = new AudioContext({ sampleRate: 48000, latencyHint: asked === "playback" || asked === "interactive" ? asked : desktop ? "interactive" : "playback" });
    // Still inside the tap: ask for sound before the first await. If the browser leaves it suspended, Play asks again.
    void c.resume().catch(() => undefined);
    const song = synthStore.getState().song;
    const t = await withTimeout(createTransport(c, song, { engineControls: true, ...(desktop ? { monitorAheadMs: 10 } : {}), runtimeUrl: new URL("/wam/_runtime/", location.href).href, resolveSample: (id) => resolveSampleWav(id), onLiveDisarm: (reason) => { director.event("engine", "Live disarm", false, reason); setLive({ armed: null, notice: LIVE_NOTICE, lastDisarmReason: reason }); }, onGuardActive: setGuardActive }), START_TIMEOUT_MS, "starting the sound engine");
    if (mine !== generation) {
      // The tab was closed while the engine loaded.
      t.destroy();
      void c.close().catch(() => undefined);
      return false;
    }
    ctx = c;
    transport = t;
    // A debugging handle for the coordinator's headless checks, only with ?dev=1 in the address.
    if (typeof location !== "undefined" && new URLSearchParams(location.search).has("dev")) (globalThis as { __transport?: unknown }).__transport = t;
    syncedSong = song;
    slots = new Map();
    for (const target of rackTargets(song)) {
      const engineKey = engineKeyOf(target, t.keys);
      if (engineKey === undefined) continue;
      slots.set(targetId(target), { id: t.bind(engineKey, target.param), target, last: baseValue(song, target) });
    }
    sentNodes.clear();
    savedNodes.clear();
    unsubscribe = synthStore.subscribe(onSongChange);
    applyMonitor(useMonitor.getState());
    unsubscribeMonitor = useMonitor.subscribe(applyMonitor);
    // Edits made while the engine was loading: catch the engine up.
    const latest = synthStore.getState().song;
    // (Also when nothing changed: the values macros make are not in the song the engine was given.)
    pushBound(latest);
    if (latest !== song) syncEngine(latest);
    statusTimer = window.setInterval(statusTick, STATUS_POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    // guardActive is not cleared here: the output worklet already exists and sends only edges (Grok, Wave 3 review).
    set({ status: "ready", sampleRate: c.sampleRate, underruns: 0, acked: 0, engineErrors: [] });
    announceTransport();
    director.event("engine", "Started", true, `${c.sampleRate} Hz, context ${c.state}`);
    void syncArm(); // a view that wanted a channel armed before the audio started gets it now
    return true;
  } catch (e) {
    void c?.close().catch(() => undefined);
    if (mine !== generation) return false;
    director.event("engine", "Start failed", false, String(e));
    note(`Start failed: ${e instanceof Error ? e.message : String(e)}`);
    ctx = undefined;
    transport = undefined;
    set({ status: "error", issue: explainAudioError(e) });
    return false;
  }
}

/** Tear the session down (leaving the tab): stop, free the worker and the AudioContext. The next visit starts from the tap again. */
export function disposeAudio() {
  beforeStop(); silenceMetronome();
  generation++;
  window.clearInterval(statusTimer);
  document.removeEventListener("visibilitychange", onVisible);
  unsubscribe?.();
  unsubscribe = undefined;
  unsubscribeMonitor?.();
  unsubscribeMonitor = undefined;
  releaseMasterSpectrum();
  releaseOutputTap();
  if (transport) director.event("engine", "Stopped", true, "Audio session disposed");
  watched.clear();
  releaseWakeLock();
  try {
    transport?.stop();
    transport?.destroy();
  } catch (e) {
    note(`Closing the transport failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  void ctx?.close().catch(() => undefined);
  transport = undefined;
  ctx = undefined;
  announceTransport();
  slots = new Map();
  touching = 0;
  set({ status: "off", issue: undefined, playing: false, underruns: 0, acked: 0, engineErrors: [], wakeLock: "off", sampleRate: undefined, guardActive: false });
  setLive({ armed: null, overruns: 0, disarms: 0 });
}

// ---------- transport ----------

export function play() {
  if (transport === undefined) return;
  void ctx?.resume().catch(() => undefined);
  transport.play();
  director.event("engine", "Play", true, "Song playback requested");
  set({ playing: true });
  void acquireWakeLock();
  void syncArm(); // the armed track moves to the shared path (its whole chain)
}

/** Pause keeps the position. */
export function pause() {
  beforeStop();
  if (transport === undefined) return;
  transport.stop();
  director.event("engine", "Stop", true, "Playback stopped");
  set({ playing: false });
  releaseWakeLock();
  void syncArm(); // stopped: the armed track moves to the light path so keys still sound
}

/** Stop pauses and returns to the start (the loop start when looping). */
export function stop() {
  beforeStop();
  if (transport === undefined) return;
  transport.stop();
  director.event("engine", "Stop", true, "Playback stopped");
  set({ playing: false });
  releaseWakeLock();
  void syncArm(); // stopped: the armed track moves to the light path so keys still sound
  transport.seek(startBeat(synthStore.getState().song));
}

/** Silence now. Never refused, even before the audio has started. */
export function panic() {
  beforeStop();
  if (transport === undefined) return;
  transport.panic();
  director.event("engine", "Panic", true, "All sound stopped");
  set({ playing: false });
  releaseWakeLock();
}

/** For the agent bridge: the audio must have been started by a tap first (Chrome will not start sound otherwise). */
export function requireReady(): void {
  if (transport === undefined || useAudio.getState().status !== "ready") {
    throw new Error("The audio has not started. Tap Play once in the Synth tab (Chrome only starts sound after a tap), then try again.");
  }
}

/**
 * The analysis feed of one engine unit (T22): its spectrum as heard now, or undefined when the audio is off or every feed slot
 * is taken. The caller stops it when done.
 */
export function watchSpectrum(key: string): { read(): Float32Array | undefined; stop(): void } | undefined {
  if (transport === undefined || useAudio.getState().status !== "ready") return undefined;
  try { return transport.spectrum(key); } catch { return undefined; }
}

/** On-demand insert PCM spectrum, analysed on the page at the audible clock. */
export function watchInsertSpectrum(key: string, side: "pre" | "post"): { read(): Float32Array | undefined; stop(): void } | undefined {
  if (transport === undefined || useAudio.getState().status !== "ready") return undefined;
  return transport.tap(key, side);
}

/** On-demand voice history of a native Wavetable or Psy FX node. */
export function watchVoice(key: string): import("@creation-studio/synth").VoiceFeed | undefined {
  if (transport === undefined || useAudio.getState().status !== "ready") return undefined;
  return transport.voice(key);
}

/** The analysis feed of a channel's strip (INV-036, the kick and bass fit): undefined when the audio is off or the channel has no strip. The caller stops it when done. */
export function watchChannelSpectrum(channelId: string): { read(): Float32Array | undefined; stop(): void } | undefined {
  const strip = transport?.keys.channels[channelId]?.strip;
  return strip === undefined ? undefined : watchSpectrum(strip);
}

/** The analysis feed of the master strip (the History window): undefined when the audio is off. The caller stops it when done. */
export function watchMasterSpectrum(): { read(): Float32Array | undefined; stop(): void } | undefined {
  if (transport === undefined) return undefined;
  return watchSpectrum(transport.keys.master);
}

/** The render engine's most recently applied value; it can be ahead of audible playback. */
export async function appliedValue(key: string, param: string): Promise<number | undefined> {
  if (transport === undefined) return undefined;
  return transport.appliedValue(key, param);
}

/** Jump to a song beat. Live values survive a seek in the engine, so nothing needs re-sending first. */
export function seek(beat: number) {
  beforeStop();
  requireReady();
  transport!.seek(beat);
}

/** Final master output only; no insert input or per-insert audio is available here.
 * Read L/R independently and average power so opposite-phase audio is visible.
 * Created lazily while an editor asks; independent of monitoring and song data.
 */
export function getMasterSpectrum(): { data: Float32Array; sampleRate: number } | undefined {
  if (transport === undefined || ctx === undefined || useAudio.getState().status !== "ready") return undefined;
  if (spectrumSplitter === undefined) {
    spectrumSplitter = ctx.createChannelSplitter(2);
    transport.node.connect(spectrumSplitter);
    spectrumNodes = Array.from({ length: 2 }, (_, c) => {
      const analyser = ctx!.createAnalyser(); analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = .7; analyser.minDecibels = -140; analyser.maxDecibels = 0;
      spectrumSplitter!.connect(analyser, c);
      return analyser;
    });
    spectrumBuffers = spectrumNodes.map(n => new Float32Array(n.frequencyBinCount));
    spectrumPower = new Float32Array(spectrumNodes[0]!.frequencyBinCount);
  }
  spectrumNodes.forEach((n, i) => n.getFloatFrequencyData(spectrumBuffers[i]!));
  for (let k = 0; k < spectrumPower!.length; k++) {
    const l = spectrumBuffers[0]![k]!, r = spectrumBuffers[1]![k]!;
    spectrumPower![k] = 10 * Math.log10(Math.max(1e-14, (10 ** (l / 10) + 10 ** (r / 10)) * .5));
  }
  return { data: spectrumPower!, sampleRate: ctx.sampleRate };
}

export function releaseMasterSpectrum() {
  if (spectrumSplitter !== undefined) {
    try { transport?.node.disconnect(spectrumSplitter); } catch { /* transport may already be closed */ }
    spectrumSplitter.disconnect();
  }
  spectrumNodes.forEach(n => n.disconnect());
  spectrumSplitter = undefined; spectrumNodes = []; spectrumBuffers = []; spectrumPower = undefined;
}

/**
 * Listen to what the transport is really sending to the speakers for `ms` milliseconds and say
 * whether it sounded. Sampled on a setInterval (not requestAnimationFrame, which stops in a
 * hidden tab), with the first sample taken at once.
 */
export async function observe(ms: number): Promise<Observation> {
  requireReady();
  const t = transport!;
  const c = ctx!;
  const analyser = c.createAnalyser();
  analyser.fftSize = 2048;
  t.node.connect(analyser);
  const before = t.stats().underruns;
  const chunks: Float32Array[] = [];
  const grab = () => {
    const buf = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(buf);
    chunks.push(buf);
  };
  try {
    // Give the analyser one render quantum to fill before the first read.
    await new Promise((r) => window.setTimeout(r, 30));
    const started = performance.now();
    grab();
    await new Promise<void>((resolve) => {
      const id = window.setInterval(() => {
        grab();
        if (performance.now() - started >= ms) {
          window.clearInterval(id);
          resolve();
        }
      }, 40);
    });
  } finally {
    t.node.disconnect(analyser);
  }
  const after = t.stats().underruns;
  return { ...measureLevels(chunks), underrunsBefore: before, underrunsAfter: after, positionBeat: Math.round(positionBeat() * 1000) / 1000, playing: useAudio.getState().playing, contextState: c.state, ms };
}

export async function togglePlay() {
  if (useAudio.getState().status !== "ready") {
    // The first Play starts the audio, then plays.
    if (!(await startAudio())) return;
    return play();
  }
  if (useAudio.getState().playing) pause();
  else play();
}

/** The song position the listener hears (inside the loop when looping). 0 before the audio has started. */
export function positionBeat(): number {
  return transport === undefined ? 0 : Math.max(0, transport.songPosition());
}

export function ackLost() {
  set({ acked: useAudio.getState().underruns });
}

// ---------- live parameters ----------

/** A live value from a control being dragged: straight to the engine, not to the song. */
export function holdParam(key: string, param: string, held: boolean) {
  transport?.holdParam(key, param, held);
}

export function liveParam(target: ParamTarget, value: number) {
  if (transport === undefined) return;
  const slot = slots.get(targetId(target)) ?? bindOnTouch(target);
  if (slot === undefined) return;
  transport.setParam(slot.id, value);
  slot.last = value;
}

/**
 * A control the audio didn't bind a slot for at start (the instrument panels show every parameter of a
 * module, and their list comes from the descriptor after the audio has started): bind it now. From then
 * on it is kept in step with the song like any other slot (pushBound).
 */
function bindOnTouch(target: ParamTarget): Slot | undefined {
  if (transport === undefined) return undefined;
  const song = synthStore.getState().song;
  // Only bind what the compiled program has: binding a unit that is not there would be an engine error.
  if (!targetExists(song, target)) return undefined;
  const engineKey = engineKeyOf(target, transport.keys);
  if (engineKey === undefined) return undefined;
  const slot: Slot = { id: transport.bind(engineKey, target.param), target, last: baseValue(song, target) };
  slots.set(targetId(target), slot);
  return slot;
}

/**
 * What the engine measures for a meter, as the listener hears it: a strip's peaks { left, right } (linear) or an
 * insert's `reduction` { value } (linear, 0 = none). undefined when the audio is off, the song has no such unit
 * (a bypassed insert is compiled away), or the engine has not measured it yet (NaN).
 */
/**
 * The live value (0..1) of one painted axis, as the engine computes it (`shape:<shape>/<layer>/<axis>`, stamped to the audible frame): every painted axis has
 * one, cabled or not, muted layers too. undefined when the audio is off, the transport has no watch left, or a note-clock shape has not had its first note.
 * The page falls back to `layerValue` from the song position then.
 */
export function shapeValue(shapeId: string, layerId: string, axis: "y" | "z"): number | undefined {
  if (transport === undefined) return undefined;
  const key = `shape:${shapeId}/${layerId}/${axis}`;
  let id = watched.get(key);
  if (id === undefined) {
    try {
      id = transport.watch(key, "value");
    } catch {
      return undefined;
    }
    watched.set(key, id);
  }
  const v = transport.meter(id);
  return Number.isNaN(v) ? undefined : v;
}

/**
 * A modulator's live value (0..1), as the engine computes it: `transport.watch("<channel>/<node>", "value")`. undefined when the audio is off or the
 * transport has no watch left.
 */
export function modulatorValue(channelId: string, nodeId: string): number | undefined {
  if (transport === undefined) return undefined;
  const key = `${channelId}/${nodeId}`;
  let id = watched.get(`mod:${key}`);
  if (id === undefined) {
    try {
      id = transport.watch(key, "value");
    } catch {
      return undefined;
    }
    watched.set(`mod:${key}`, id);
  }
  const v = transport.meter(id);
  return Number.isNaN(v) ? undefined : v;
}

/**
 * The sample asset ids the song needs and the engine does not have (never delivered, failed to decode, or empty), as the engine reports them
 * (`transport.missingSamples`, updated after every song and samples message). Empty when the audio is off.
 */
export function engineMissing(): string[] {
  return transport?.missingSamples ?? [];
}

/** What a retry needs from the transport (so a test can pass a fake). */
export type SampleRetrier = { retrySamples: (ids?: string[]) => Promise<string[]> };

/** Ask the engine for its missing samples again (all of them, or `ids`). Resolves with the ids still missing; a refusal is "still missing". */
export async function retrySamplesVia(t: SampleRetrier | undefined, ids?: string[]): Promise<string[]> {
  if (t === undefined) return ids ?? [];
  try {
    return await t.retrySamples(ids);
  } catch {
    return ids ?? [];
  }
}

/**
 * "Retry" for a sample the engine could not load: the transport fetches it again WITHOUT stopping playback (`transport.retrySamples`). Starts the audio first
 * when it is not running (a tap on Retry is a tap). Resolves with the ids still missing.
 */
export async function retryMissingSamples(ids?: string[]): Promise<string[]> {
  if (transport === undefined && !(await startAudio())) return ids ?? [];
  return retrySamplesVia(transport, ids);
}

export function sampleMeter(source: MeterSource): { left: number; right: number } | { value: number } | undefined {
  if (transport === undefined) return undefined;
  const song = synthStore.getState().song;
  if (source.kind === "strip") {
    if (!targetExists(song, source.target)) return undefined;
    const key = engineKeyOf(source.target, transport.keys);
    return key === undefined ? undefined : transport.stripMeter(key);
  }
  if (!targetExists(song, { kind: "insert", owner: source.owner, node: source.node, param: "reduction" })) return undefined;
  const unit = `${source.owner}/${source.node}`;
  let id = watched.get(unit);
  if (id === undefined) {
    try {
      id = transport.watch(unit, "reduction");
    } catch {
      return undefined; // the transport has no watch left
    }
    watched.set(unit, id);
  }
  return { value: transport.meter(id) };
}

// ---------- the live path: arming, and notes played by hand ----------

export type LiveState = {
  /** The channel the views want armed (the one on screen), and the one the engine really has armed. */
  wanted: string | null;
  armed: string | null;
  /** A plain sentence when the guard switched live playing off, or arming failed; cleared by "try again". */
  notice: string | undefined;
  overruns: number;
  disarms: number;
  lastDisarmReason: string;
};
export const useLive = create<LiveState>()(() => ({ wanted: null, armed: null, notice: undefined, overruns: 0, disarms: 0, lastDisarmReason: "" }));
const setLive = (patch: Partial<LiveState>) => { rememberNotice(patch.notice); if (patch.notice) rememberProblem(patch.notice); useLive.setState(patch); };

/** Make the engine's armed channel the one that is wanted. Errors become sentences in `notice`; the notes still sound by the old path. */
/**
 * How the armed track is heard. While the song plays: "shared", through the song's own engine (its effects, sends and master, LABS §66).
 * While it is stopped the player outputs nothing from that engine, so a key played then would be silent: the track is armed "light" (the dry
 * instrument on the audio thread, heard at once) and moves back to "shared" when playback starts. Held notes are released at the switch.
 */
let armedMode: "shared" | "light" | undefined;
const modeNow = (): "shared" | "light" => (useAudio.getState().playing ? "shared" : "light");
let armFlight: { transport: typeof transport; wanted: string | null; mode: "shared" | "light"; promise: Promise<boolean> } | undefined;

export function syncArm(): Promise<boolean> {
  const t = transport;
  const wanted = useLive.getState().wanted;
  if (t === undefined) {
    if (wanted !== null) {
      const id = director.begin("arm", `Arm ${wanted}`); director.stage(id, "wanted", null, wanted);
      director.stage(id, "arm", null, "Waiting for the sound engine to start"); director.end(id);
    }
    return Promise.resolve(false);
  }
  const mode = modeNow();
  // A note can arrive while auto-arming is still loading a module. Share that request,
  // and serialize a later mode/track switch behind it so the last request wins.
  if (armFlight) {
    if (armFlight.transport === t && armFlight.wanted === wanted && armFlight.mode === mode) return armFlight.promise;
    return armFlight.promise.then(() => syncArm(), () => syncArm());
  }
  if ((t.armed ?? null) === wanted && (wanted === null || armedMode === mode)) {
    setLive({ armed: wanted });
    return Promise.resolve(true);
  }
  const promise = performArm(t, wanted, mode);
  armFlight = { transport: t, wanted, mode, promise };
  void promise.finally(() => { if (armFlight?.promise === promise) armFlight = undefined; });
  return promise;
}

async function performArm(t: NonNullable<typeof transport>, wanted: string | null, mode: "shared" | "light"): Promise<boolean> {
  const journey = director.begin("arm", `Arm ${wanted ?? "none"} (${mode})`);
  director.stage(journey, "wanted", null, wanted ?? "none");
  try {
    let ok = await t.arm(wanted, mode);
    // An instrument the light engine cannot run (it reports false) still plays through the shared path while the song plays.
    if (!ok && wanted !== null && mode === "light") { ok = await t.arm(wanted, "shared"); armedMode = ok ? "shared" : undefined; }
    else armedMode = ok && wanted !== null ? mode : undefined;
    if (t !== transport) { director.stage(journey, "arm", false, "Audio session changed while arming"); director.end(journey); return false; }
    setLive({ armed: t.armed ?? null, notice: ok ? undefined : LIVE_NO_INSTRUMENT });
    director.stage(journey, "arm", ok, `${armedMode ?? mode}: ${ok ? t.armed ?? "disarmed" : LIVE_NO_INSTRUMENT}`);
    if (ok && wanted !== null && armedMode === "light") {
      setTimeout(() => {
        try {
          const live = t.stats().live;
          director.stage(journey, "worklet", t === transport && live.armed === wanted && live.workletArmed, `${live.workletArmed ? "armed" : "not armed"}, ${live.quanta} quanta`);
        } catch (e) { director.stage(journey, "worklet", false, `Live stats unavailable: ${String(e)}`); }
        director.end(journey);
      }, 100);
    } else director.end(journey);
    return ok;
  } catch (e) {
    director.stage(journey, "arm", false, String(e)); director.end(journey);
    if (t === transport) setLive({ armed: null, notice: liveFailed(e instanceof Error ? e.message : String(e)) });
    return false;
  }
}

/** A view that plays a channel says so while it is on screen (see arming.ts). The wish is kept when the audio has not started, and met when it does. */
export function wantArm(channelId: string) {
  setLive({ wanted: armNext(useLive.getState().wanted, { kind: "want", channel: channelId }), notice: undefined });
  void syncArm();
}
/** The desk's selected track (task L): armed as soon as it is selected, and what stays armed when a view lets its own track go. */
let selectedArm: string | null = null;
export function armSelected(channelId: string) {
  selectedArm = channelId;
  wantArm(channelId);
}
export function releaseArm(channelId: string) {
  // The selected track is the fallback only while it still exists (a deleted track is never re-armed).
  const fallback = selectedArm !== null && synthStore.getState().song.channels.some((c) => c.id === selectedArm && c.instrument !== undefined) ? selectedArm : null;
  setLive({ wanted: armNext(useLive.getState().wanted, { kind: "release", channel: channelId }) ?? fallback });
  void syncArm();
}
/** "Tap to try again" after the guard switched live playing off. */
export function retryLive() {
  setLive({ notice: undefined });
  void syncArm();
}

/**
 * Play a note on a channel's instrument now (a key, a pad, a note placed on the roll): starts the audio first if it has not started (call it from the tap itself,
 * Chrome only starts sound inside one), then sends a note-on, with the note-off after `holdMs` (capped at half a second). On the armed channel it sounds within one
 * audio block; on any other it takes the old path and is heard about 200 ms later. An accented note goes at full velocity with the accent flag. False when the
 * audio could not start or the channel has no instrument in the running engine.
 */
export async function auditionNote(channelId: string, note: number, velocity = 100, holdMs?: number, accent = false, journey?: string, autoArmed = false): Promise<boolean> {
  const id = journey ?? noteInput(`Key strip / pad: note ${note}, velocity ${velocity}`);
  try {
    const channel = synthStore.getState().song.channels.find((c) => c.id === channelId);
    const valid = channel?.instrument !== undefined;
    director.stage(id, "track", valid, `${channel?.name ?? channelId}, ${armedMode ?? modeNow()}, armed ${useLive.getState().armed ?? "none"}, ${journey ? `auto-armed ${autoArmed}` : "view arm"}`);
    if (!valid) { director.end(id); return false; }
    if (useAudio.getState().status !== "ready" && !(await startAudio())) {
      director.stage(id, "engine", false, useAudio.getState().issue?.title ?? "Sound engine is off"); director.end(id); return false;
    }
    const expectsLive = useLive.getState().wanted === channelId;
    if (expectsLive && (useLive.getState().armed !== channelId || armedMode !== modeNow() || armFlight)) await syncArm();
    void ctx?.resume().catch(() => undefined);
    const t = transport;
    director.stage(id, "engine", t !== undefined && ctx?.state === "running", `Engine ${useAudio.getState().status}, context ${ctx?.state ?? "off"}`);
    if (!t) { director.end(id); return false; }
    const before = (() => { try { return t.stats().live; } catch { return undefined; } })();
    const ok = playNote(t, channelId, note, velocity, { accent, holdMs });
    director.stage(id, "transport", ok, ok ? "noteOn accepted" : "noteOn refused");
    if (ok && before) void noteTail(id, before, () => t === transport ? t.stats().live : {}, noteOutput, expectsLive ? { channel: channelId, mode: modeNow() } : null);
    else if (ok) { director.stage(id, "worklet", null, "Live stats unavailable"); director.stage(id, "output", null, "Output not observed"); director.end(id); }
    else director.end(id);
    return ok;
  } catch (e) { director.stage(id, "transport", false, String(e)); director.end(id); return false; }
}

/**
 * Hear one note of a Sound without touching any track (`transport.audition`: a temporary instrument of any module, its samples fetched by the engine). Starts the
 * audio first if needed (call it from the tap). False when the audio could not start or the engine refused the module.
 */
export async function auditionSound(call: AuditionCall): Promise<boolean> {
  if (useAudio.getState().status !== "ready") {
    if (!(await startAudio())) return false;
  }
  void ctx?.resume().catch(() => undefined);
  try {
    return (await transport?.audition(call)) ?? false;
  } catch (e) {
    note(`Audition failed: ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}

/** A note held by a finger (a pad pressed): the note-on now, and `releaseNote` when the finger lifts. */
export const pressNote = (channelId: string, note: number, velocity = 100, accent = false, journey?: string, autoArmed = false) => auditionNote(channelId, note, velocity, undefined, accent, journey, autoArmed);
export function releaseNote(channelId: string, note: number) {
  void transport?.noteOff(channelId, note);
}

/** A finger (or key) is on a control: render closer to the playhead until it lets go. */
export function setTouched(active: boolean) {
  touching = Math.max(0, touching + (active ? 1 : -1));
  transport?.touch(touching > 0);
}

// ---------- for the Dev panel ----------

export type EngineSnapshot = {
  cpu: { load: number; loadPeak: number; ringMs: number; underruns: number } | undefined;
  budget: number | undefined;
  /** idle, priming, playing or rebuffering. */
  state: string;
  underruns: number;
  workerStalledMs: number;
  /** Task A1 adds these to the transport's stats; until then they are undefined and show as an em dash. */
  bufferedMs: number | undefined;
  aheadMs: number | undefined;
  floorMs: number | undefined;
  errors: string[];
  positionBeat: number;
  sampleRate: number | undefined;
  latencyMs: number | undefined;
  contextState: string | undefined;
  /** Stretched clips playing as tape right now (the stretch guard, LABS §119). */
  stretchFallbacks: StretchFallbackStats;
};

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export function snapshot(): EngineSnapshot {
  const raw: Record<string, unknown> = transport === undefined ? {} : { ...transport.stats() };
  const latency = ctx === undefined ? undefined : ((ctx.outputLatency || ctx.baseLatency || 0) + (transport?.outputLatencySeconds ?? 0)) * 1000;
  return {
    cpu: raw.cpu as EngineSnapshot["cpu"],
    budget: num(raw.budget),
    state: typeof raw.state === "string" ? raw.state : "off",
    underruns: num(raw.underruns) ?? 0,
    workerStalledMs: num(raw.workerStalledMs) ?? 0,
    bufferedMs: num(raw.bufferedMs),
    aheadMs: num(raw.aheadMs),
    floorMs: num(raw.floorMs),
    errors: [...(Array.isArray(raw.errors) ? (raw.errors as unknown[]).map(String) : []), ...problems],
    positionBeat: positionBeat(),
    sampleRate: ctx?.sampleRate,
    latencyMs: latency,
    contextState: ctx?.state,
    stretchFallbacks: (raw.stretchFallbacks as StretchFallbackStats | undefined) ?? { count: 0, latest: [] },
  };
}

// Lazy providers read the current session only when a collaborative report is requested.
director.registerState("engine", () => { const s = snapshot(); return { ...s, sampleRate: s.sampleRate ?? null, latencyMs: s.latencyMs ?? null, status: useAudio.getState().status, playing: useAudio.getState().playing }; });
director.registerState("live", () => transport ? { ...transport.stats().live } : { ...useLive.getState(), mode: armedMode, workletArmed: false, quanta: 0, monitoring: false });

/** A panel's cabled value read once at gesture completion, never polled by the console. */
export async function journeyApplied(target: ConnectionTarget): Promise<string | undefined> {
  const t = transport, song = synthStore.getState().song;
  if (!song.connections.some((c) => c.on && sameTarget(c.target, target))) return undefined;
  if (!t) return "Engine off: applied value unavailable";
  let key: string | undefined, param: string;
  if (target.kind === "control" || target.kind === "macro") {
    key = "@node"; param = sourceKey(target);
  } else if (target.kind === "instrument") {
    key = t.keys.channels[target.channel]?.instrument; param = target.param;
  } else if (target.kind === "insert") {
    key = `${target.owner}/${target.node}`; param = target.param;
  } else {
    key = target.param === "sendLevel" ? `${target.owner}/send/${target.bus}` : target.owner === "master" ? t.keys.master : t.keys.channels[target.owner]?.strip ?? t.keys.buses[target.owner]?.strip;
    param = target.param === "volDb" || target.param === "sendLevel" ? "gainDb" : target.param;
  }
  const value = key ? await t.appliedValue(key, param) : undefined;
  return `${param}: ${value ?? "unavailable"}`;
}
