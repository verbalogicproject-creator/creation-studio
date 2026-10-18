// SPDX-License-Identifier: Apache-2.0
import workletUrl from "./worklet.ts?worker&url";
import tapWorkletUrl from "./tap-worklet.ts?worker&url";
import { fingerprintLive } from "@creation-studio/analysis/live/identify";
import "./fingerprint.ts";
import { director } from "../../debug/director.ts";
import { masterAnalysisSource, trackAnalysisSource } from "../../pages/Synth/audio.ts";
import { liveReadings, useEars, type EarsSource } from "./state.ts";
director.registerState("ears", liveReadings);

export const MICROPHONE_EXPLANATION = "Click Open microphone. Chrome will ask to use your microphone. Allow it to see live readings. Nothing is recorded or sent out of this page. Identify sends only fingerprints to your local library.";
const set = (state: Partial<ReturnType<typeof useEars.getState>>) => useEars.setState(state);
type TrackLease = { stop(): void; shared: unknown; ring: unknown; heardFrames: number };
type Session = { context: AudioContext; ownsContext: boolean; stream?: MediaStream; source: AudioNode; track?: TrackLease; trackPlayer?: AudioWorkletNode; node?: AudioWorkletNode };
let current: Session | undefined;
/** A tap acquired while its two worklets are still loading. `stopEars` must be able to release it immediately. */
let pendingTrack: TrackLease | undefined;
let generation = 0;
/** Bumped by every stop: a start scheduled before a stop (the selection debounce) checks it and does nothing. */
export const earsGeneration = () => generation;
let sequence = 0;
let journey: string | undefined;
let cancelStart: (() => void) | undefined;
let cancelIdentify: (() => void) | undefined;
const pending = new Map<number, { resolve: (value: { pcm: Float32Array; sampleRate: number }) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
const modules = new WeakMap<AudioContext, Promise<void>>();
const tapModules = new WeakMap<AudioContext, Promise<void>>();
function loadWorklet(context: AudioContext, track: boolean) {
  let loading = modules.get(context);
  if (!loading) {
    loading = context.audioWorklet.addModule(workletUrl).catch((error: unknown) => { modules.delete(context); throw error; });
    modules.set(context, loading);
  }
  if (!track) return loading;
  let tapLoading = tapModules.get(context);
  if (!tapLoading) {
    tapLoading = context.audioWorklet.addModule(tapWorkletUrl).catch((error: unknown) => { tapModules.delete(context); throw error; });
    tapModules.set(context, tapLoading);
  }
  return Promise.all([loading, tapLoading]).then(() => undefined);
}

export function stopEars() {
  generation++;
  cancelStart?.(); cancelStart = undefined;
  cancelIdentify?.(); cancelIdentify = undefined;
  pendingTrack?.stop(); pendingTrack = undefined;
  if (journey) { director.stage(journey, "result", null, "Listening cancelled"); director.end(journey); journey = undefined; }
  const session = current; current = undefined;
  if (session) {
    session.stream?.getTracks().forEach((track) => track.stop());
    if (session.node) { try { session.source.disconnect(session.node); } catch { /* Engine may already be disposed. */ } session.node.port.postMessage({ type: "stop" }); session.node.port.close(); session.node.disconnect(); }
    session.track?.stop();
    if (session.trackPlayer) { session.trackPlayer.port.close(); session.trackPlayer.disconnect(); }
    if (session.ownsContext) { session.source.disconnect(); void session.context.close().catch(() => undefined); }
  }
  for (const request of pending.values()) { clearTimeout(request.timer); request.reject(new Error("Listening stopped")); }
  pending.clear();
  set({ status: "off", readings: null, receivedAt: null, identifying: false, match: "", message: "Listening stopped" });
}

/** Change a running selected-track Ears session without recreating its tap player or analysis worklet. */
function swapTrack(channel: string): boolean {
  const session = current;
  if (!session?.track || !session.trackPlayer) return false;
  // Free the old slot before asking for the new lease. The four-slot tap pool must never observe
  // Ears owning two leases, even for one task turn.
  session.track.stop();
  session.track = undefined;
  const result = trackAnalysisSource(channel);
  if ("error" in result || result.context !== session.context) {
    if (!("error" in result)) result.tap.stop();
    return false;
  }
  session.track = result.tap;
  session.trackPlayer.port.postMessage({ type: "source", shared: result.tap.shared, ring: result.tap.ring, heardFrames: result.tap.heardFrames });
  set({ source: "track", status: "running", message: "Listening to the selected track" });
  return true;
}

/** Choose a safe Ears source. The mounted window starts track/master listening with the current selection. */
export function chooseEarsSource(source: EarsSource) {
  stopEars();
  set({ source, message: source === "microphone" ? "Microphone closed. Click Open microphone to listen" : source === "track" ? "Ears will follow the selected track" : "Ears will listen to the master output" });
}

/** Selected-track and master taps are agent-safe; microphone requests require a trusted user click. */
export async function startEars(source: EarsSource, userClick = false, channel?: string) {
  if (source === "microphone" && !userClick) { set({ message: "Click Open microphone yourself to allow microphone access" }); return; }
  if (source === "track" && useEars.getState().source === "track" && useEars.getState().status === "running" && swapTrack(channel ?? "")) return;
  stopEars();
  const mine = generation;
  set({ source, status: source === "microphone" ? "permission" : "starting", message: source === "microphone" ? "Waiting for Chrome permission" : source === "track" ? "Connecting the selected track" : "Connecting the master output" });
  const id = director.begin("system", source === "microphone" ? "Open microphone" : source === "track" ? "Listen to selected track" : "Listen to master", { timeoutMs: 0 });
  journey = id;
  let stage = "permission";
  let activeSource = source, fallback = "";
  let unclaimedTrack: TrackLease | undefined;
  try {
    let session: Session;
    if (source === "microphone") {
      director.stage(id, "permission", null, "Chrome asks to use your microphone; waiting for your choice");
      const context = new AudioContext({ latencyHint: "interactive" });
      // Preserve the user activation before waiting on Chrome's permission prompt.
      void context.resume().catch(() => undefined);
      current = { context, ownsContext: true, source: context.createGain() };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
      if (mine !== generation) { stream.getTracks().forEach((t) => t.stop()); void context.close().catch(() => undefined); return; }
      director.stage(id, "permission", true, "Microphone allowed"); stage = "stream";
      current!.stream = stream; // Keep cleanup ownership even if creating the source fails.
      session = { context, ownsContext: true, stream, source: context.createMediaStreamSource(stream) };
      stream.getTracks().forEach((track) => { track.onended = () => { if (current === session) { stopEars(); set({ message: "Microphone disconnected" }); } }; });
    } else if (source === "track") {
      const result = trackAnalysisSource(channel ?? "");
      if ("error" in result) {
        fallback = result.error ?? "The selected track could not be opened.";
        activeSource = "master";
        set({ source: "master", status: "starting", message: fallback });
        const master = masterAnalysisSource();
        if (!master) throw new Error("Start the audio engine to listen");
        session = { ...master, ownsContext: false };
      } else {
        unclaimedTrack = result.tap;
        pendingTrack = unclaimedTrack;
        await loadWorklet(result.context, true);
        if (mine !== generation) { if (pendingTrack === unclaimedTrack) pendingTrack = undefined; unclaimedTrack.stop(); return; }
        const player = new AudioWorkletNode(result.context, "studio-ears-tap-player", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { shared: result.tap.shared, ring: result.tap.ring, heardFrames: result.tap.heardFrames } });
        session = { context: result.context, ownsContext: false, source: player, track: result.tap, trackPlayer: player };
        unclaimedTrack = undefined;
        if (pendingTrack === result.tap) pendingTrack = undefined;
      }
    } else {
      director.stage(id, "permission", null, "Engine output requires no microphone permission"); stage = "stream";
      const tap = masterAnalysisSource();
      if (!tap) throw new Error("Start the audio engine to listen");
      session = { ...tap, ownsContext: false };
    }
    current = session;
    director.stage(id, "stream", true, activeSource === "track" ? "Selected post-fader track tap" : activeSource === "master" ? "Master output tap" : "Microphone stream, processing disabled");
    stage = "worklet"; set({ status: "starting", message: "Starting live analysis" });
    await loadWorklet(session.context, activeSource === "track");
    if (mine !== generation) return;
    const node = new AudioWorkletNode(session.context, "al3-ears", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 2, channelCountMode: "max" });
    session.node = node;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Live analysis did not start")), 5000);
      cancelStart = () => { clearTimeout(timer); reject(new Error("Listening cancelled")); };
      node.onprocessorerror = () => { clearTimeout(timer); reject(new Error("Live analysis worklet failed")); if (mine === generation) { stopEars(); set({ status: "error", message: "Live analysis worklet failed" }); } };
      node.port.onmessage = ({ data }) => {
        if (mine !== generation) { clearTimeout(timer); reject(new Error("Listening cancelled")); return; }
        if (data.type === "ready") { clearTimeout(timer); resolve(); }
        if (data.type === "readings") set({ readings: data.readings, receivedAt: Date.now() });
        if (data.type === "excerpt") { const p = pending.get(data.id); if (p) { clearTimeout(p.timer); pending.delete(data.id); p.resolve(data); } }
      };
      session.source.connect(node); node.connect(session.context.destination);
    });
    if (mine !== generation) return;
    cancelStart = undefined;
    director.stage(id, "worklet", true, "Live DSP running with silent output");
    director.stage(id, "result", true, "Readings stay on this page"); director.end(id); journey = undefined;
    set({ source: activeSource, status: "running", message: activeSource === "track" ? "Listening to the selected track" : activeSource === "master" ? `${fallback ? `${fallback} ` : ""}Listening to the master output` : "Microphone open, listening locally" });
  } catch (e) {
    if (pendingTrack === unclaimedTrack) pendingTrack = undefined;
    unclaimedTrack?.stop();
    if (mine !== generation) return;
    const message = e instanceof Error ? e.message : String(e);
    director.stage(id, stage, false, message); director.end(id); journey = undefined;
    stopEars(); set({ status: "error", message });
  }
}

export function resetEarsLoudness() { current?.node?.port.postMessage({ type: "reset" }); }
export async function identifyEars() {
  if (!current?.node || useEars.getState().identifying) return;
  const node = current.node, mine = generation;
  const id = director.begin("system", "Identify live audio", { timeoutMs: 0 });
  const abort = new AbortController();
  cancelIdentify = () => abort.abort();
  const timeout = setTimeout(() => abort.abort(), 10000);
  set({ identifying: true, match: "Identifying locally" });
  let stage = "stream";
  try {
    director.stage(id, "permission", null, "Using the source already opened by you");
    const requestId = ++sequence;
    const { pcm, sampleRate } = await new Promise<{ pcm: Float32Array; sampleRate: number }>((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(requestId); reject(new Error("No live excerpt returned")); }, 3000);
      pending.set(requestId, { resolve, reject, timer }); node.port.postMessage({ type: "excerpt", id: requestId });
    });
    if (pcm.length < sampleRate) throw new Error("Listen for at least one second before identifying");
    director.stage(id, "stream", true, `${(pcm.length / sampleRate).toFixed(1)} seconds in page memory`);
    stage = "worklet";
    const landmarks = await fingerprintLive(pcm, sampleRate);
    if (mine !== generation) throw new Error("Listening stopped");
    director.stage(id, "worklet", true, "Excerpt fingerprinted locally; audio stays on this page");
    stage = "result";
    const response = await fetch("/api/ears/identify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ landmarks }), signal: abort.signal });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Identify failed");
    const match = result.matches[0];
    const seconds = match ? Math.max(0, Math.floor(match.offsetSeconds)) : 0;
    const text = match ? `This is take ${match.takeId} at ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "No match";
    director.stage(id, "result", true, text);
    if (mine === generation) set({ match: text });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    director.stage(id, stage, false, message);
    if (mine === generation) set({ match: message });
  } finally { clearTimeout(timeout); director.end(id); if (mine === generation) { cancelIdentify = undefined; set({ identifying: false }); } }
}
