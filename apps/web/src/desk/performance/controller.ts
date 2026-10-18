import { director } from "../../debug/director.ts";
import { noteInput, completeTake, rememberProblem } from "../../debug/reporters.ts";
import { create } from "zustand";
import { MidiControl, MidiLink, applyCommands, toUnit, parseMidiMessage, REPEAT_TICKS, tapTempo, type NodeAddress, type RepeatRate, type Command } from "@creation-studio/synth";
import { audioClock, liveParam, masterAnalysisSource, metronomeClick, noteRepeat, onAudioStop, pause, playbackBeat, play, positionBeat, pressNote, releaseNote, silenceMetronome, startAudio, syncArm, useAudio, useLive, wantArm, releaseArm } from "../../pages/Synth/audio.ts";
import { synthStore } from "../../pages/Synth/store.ts";
import { dominantChannel } from "../../pages/Synth/playlist.ts";
import { workspaceStore } from "../workspace.ts";
import type { Song, WindowState } from "@creation-studio/synth";
import { headNode } from "../../pages/Synth/params.ts";
import { beatsPerBar } from "../../pages/Synth/roll.ts";
import { engineTargetOf } from "../../pages/Synth/pluginbridge.ts";
import { acceptLearn, installMidiLearn, mappingKey, previewMidi, RestGesture, useMidiLearn, type Learning } from "../../pages/Synth/midilearn.ts";
import { clearLastTouched, targetKey, type MidiTarget } from "../../pages/Synth/lasttouched.ts";
import { session } from "../../pages/Synth/session.ts";
import { addCable, targetCatalog, sameTarget } from "../../pages/Synth/bay.ts";
import { midiTarget, midiTargetEntry, targetName } from "./targets.ts";
import { matchingLinks, mappedValue, encoderDelta, InputNames, Pickup } from "./links.ts";
import { ensureMacrosCommand } from "../../pages/Synth/macros.ts";
import { ControllerRecorder } from "./cc-record.ts";
import { useMidiSetup, loadSetup, deviceRole, saveSetup } from "../midi/setup.ts";
import { specOf } from "../catalog.ts";
import { openEditorTarget } from "../editors/actions.ts";
import { memoryFor } from "../editors/memory.ts";
import { countInBeats, countInEnd, keyPitch, MidiRouter, prepareTake } from "./model.ts";
import type { OracleMessage } from "@creation-studio/synth/browser";
import { openVoice, type VoiceCapture } from "./voice.ts";
import { acceptVoiceKey, prepareVoiceTake, type KeyOffer } from "./voice-take.ts";
import { readRecordSource, saveRecordSource, type RecordSource } from "./settings.ts";

export type PerformanceSettings = { source: RecordSource; keys: boolean; octave: number; velocity: number; input: string; channel: string; countIn: number; metro: boolean; level: number; grid: number; strength: number; repeat: RepeatRate | "off" };
export const DEFAULT_SETTINGS: PerformanceSettings = { source: "keys", keys: false, octave: 4, velocity: 100, input: "all", channel: "all", countIn: 1, metro: false, level: 0.5, grid: 0.25, strength: 1, repeat: "off" };
export const usePerformance = create<PerformanceSettings & { keyOffer?: KeyOffer; recording: "off" | "starting" | "count-in" | "recording" | "finishing"; countdown: number; midi: string; inputs: { id: string; name: string }[]; problem: string; last: string }>(() => ({ ...DEFAULT_SETTINGS, recording: "off", countdown: 0, midi: "Connect MIDI to choose an input. Chrome will ask for permission.", inputs: [], problem: "", last: "" }));
export function configure(patch: Partial<PerformanceSettings>) {
  if (patch.source !== undefined) {
    if (usePerformance.getState().recording !== "off") return;
    try { if (typeof localStorage !== "undefined") saveRecordSource(localStorage, patch.source); }
    catch (e) { error(`Record source could not be saved: ${String(e)}`); }
  }
  if (patch.keys === false) releaseComputerKeys();
  if (patch.input !== undefined || patch.channel !== undefined) router.clear();
  usePerformance.setState(patch);
  if (patch.repeat !== undefined) { noteRepeat(patch.repeat); if (!voice) take?.recorder.setRepeat(patch.repeat === "off" ? 0 : REPEAT_TICKS[patch.repeat]); }
}
const held = new Map<string, { channel: string; pitch: number; velocity: number; oracle: boolean }>();
let take: ReturnType<typeof prepareTake> | undefined;
type VoiceRun = { song: string; abort: AbortController; capture?: VoiceCapture; plan?: ReturnType<typeof prepareVoiceTake> };
let voice: VoiceRun | undefined;
let count: { end: number; start: number; next: number; beats: number; bpm: number } | undefined;
let request = 0;
let active = false;
let preparing = false;
let tickTimer: ReturnType<typeof setInterval> | undefined;
let access: MIDIAccess | undefined;
const inputNames = new InputNames();
const attachedInputs = new Map<string, MIDIInput>();
let nextClick = 0;
const clickStep = () => 4 / (synthStore.getState().song.meter[0]?.denominator ?? 4);
const rides = new Map<string, { ride: RestGesture; dispose(): void; current?: number; base?: number }>();
const pickups = new Map<string, Pickup>();
const controlValues = new Map<string, { value: number; last: number }>();
const lastMessages = new Map<string, number>();
const controllerRecorder = new ControllerRecorder();
const recordingTargets = new Set<string>();
const taps: number[] = [];
let tapRest: ReturnType<typeof setTimeout> | undefined;
// A problem shows in the MIDI section and on the desk's notice line, so it is seen with the Project window closed.
const error = (message: string) => { rememberProblem(message); usePerformance.setState({ problem: message }); synthStore.getState().setNotice(message); };
const armed = () => useLive.getState().armed;

/**
 * The track to arm when the player has not picked one: the focused window's track (a channel window, a node on a channel,
 * or a pattern's main channel), else any open window's, else the first instrument track. Playing or recording from the desk
 * then works without first visiting Project, MIDI.
 */
export function trackToArm(song: Song, windows: readonly WindowState[], focused: string | undefined): string | undefined {
  const instrument = (id: string | undefined) => id !== undefined && song.channels.some((c) => c.id === id && c.kind === "instrument" && c.instrument !== undefined) ? id : undefined;
  const of = (w: WindowState | undefined) => {
    const r = w?.ref;
    if (!r) return undefined;
    if (r.kind === "channel") return instrument(r.id);
    if (r.kind === "node") return r.address.owner.kind === "channel" ? instrument(r.address.owner.id) : undefined;
    if (r.kind === "pattern") { const pt = song.patterns.find((x) => x.id === r.id); return pt ? instrument(dominantChannel(song, pt)) : undefined; }
    return undefined;
  };
  const byFocus = of(windows.find((w) => w.id === focused));
  if (byFocus) return byFocus;
  for (const w of [...windows].sort((a, b) => b.z - a.z)) { const c = of(w); if (c) return c; }
  return song.channels.find((c) => c.kind === "instrument" && c.instrument !== undefined)?.id;
}
/** Arm the track the player means when none is armed or wanted; returns it. */
function ensureArmed(): string | undefined {
  const now = armed() ?? useLive.getState().wanted;
  if (now) return now;
  const ws = workspaceStore.getState(), pick = trackToArm(synthStore.getState().song, ws.windows, ws.focused);
  if (pick) wantArm(pick);
  return pick;
}
let routedNote: string | undefined;
let ccDevice = "MIDI";
let takeReport: { channel: string; arm: string; countIn: string; notes: number; started: number } | undefined;
const sendOracleKey = (message: OracleMessage) => session.oracle(message);
function noteOn(source: string, pitch: number, velocity: number) {
  const journey = routedNote ?? noteInput(`${source.startsWith("key:") ? "computer keys" : source}: note ${pitch}, velocity ${velocity}`);
  const auto = !armed() && !useLive.getState().wanted;
  noteOff(source);
  const channel = ensureArmed();
  if (!channel) { director.stage(journey, "track", false, "No instrument track to arm"); director.end(journey); error("Add an instrument track to play keys or MIDI."); return; }
  const oracle = synthStore.getState().song.oracle.some((grid) => grid.id === channel);
  const note = { channel, pitch, velocity, oracle };
  held.set(source, note);
  // Multiple keys/devices holding the same pitch share one gate. Release only after the last source lifts.
  if (![...held.entries()].some(([s, n]) => s !== source && n.channel === channel && n.pitch === pitch)) {
    const track = synthStore.getState().song.channels.find((c) => c.id === channel)?.name ?? channel;
    usePerformance.setState({ last: `Note ${pitch} at velocity ${velocity} plays ${track}` });
    if (oracle) {
      sendOracleKey({ oracle: channel, kind: "key", note: pitch, on: true, velocity });
    } else {
      void pressNote(channel, pitch, velocity, false, journey, auto).then((ok) => {
        if (!ok) { error(`${track} could not sound: the sound engine is off. Press Play (Space) once, then play again.`); return; }
        if (![...held.values()].some((n) => n.channel === channel && n.pitch === pitch)) releaseNote(channel, pitch);
      }).catch((e: unknown) => error(String(e)));
      if (!voice && take?.channel === channel && usePerformance.getState().recording === "recording") { take.recorder.noteOn(pitch, velocity / 127, playbackBeat()); if (takeReport) takeReport.notes++; }
    }
  } else {
    director.stage(journey, "track", true, `${channel}, auto-armed ${auto}`);
    director.stage(journey, "transport", null, "Pitch already held by another source; gate shared"); director.end(journey);
  }
}
function noteOff(source: string) {
  const note = held.get(source);
  if (!note) return;
  held.delete(source);
  if ([...held.values()].some((n) => n.channel === note.channel && n.pitch === note.pitch)) return;
  if (note.oracle) sendOracleKey({ oracle: note.channel, kind: "key", note: note.pitch, on: false });
  else {
    releaseNote(note.channel, note.pitch);
    if (!voice && take?.channel === note.channel && usePerformance.getState().recording === "recording") take.recorder.noteOff(note.pitch, playbackBeat());
  }
}
function releaseComputerKeys() { for (const source of held.keys()) if (source.startsWith("key:")) noteOff(source); }
export function releaseAll() { router.clear(); for (const source of held.keys()) noteOff(source); }
function armedParam(name: "bend" | "mod_wheel", unit: number) {
  const journey = director.begin("cc", `${ccDevice}: ${name}`);
  director.stage(journey, "input", true, `${name}, value ${unit}`);
  director.stage(journey, "learn", null, `Built-in ${name} route`);
  const song = synthStore.getState().song, channel = song.channels.find((c) => c.id === armed());
  const node = channel && headNode(channel);
  const spec = node && specOf(node.module.id), p = spec?.params.find((p) => p.name === name);
  if (!channel || !node || !p) { director.stage(journey, "gesture", null, "Armed instrument has no route for this control"); director.stage(journey, "commit", null, "Live expression: no undo step"); director.end(journey); return; }
  const address: NodeAddress = { owner: { kind: "channel", id: channel.id }, patch: "instrument", node: node.id };
  const target = engineTargetOf(song, address, name);
  if (target) liveParam(target.target, p.min + unit * (p.max - p.min));
  director.stage(journey, "gesture", !!target, `${name}: ${p.min + unit * (p.max - p.min)}`);
  director.stage(journey, "commit", null, "Live expression: no undo step"); director.end(journey);
}
function bindController(learn: Learning, device: string, channel: number, cc: number, value: number): boolean {
  const song = synthStore.getState().song, info = midiTarget(song, learn.target);
  if (!info) { error("That control is no longer available. Cancel learn and touch another control."); return false; }
  const commands: Command[] = [];
  if (learn.target.kind === "macro") { const command = ensureMacrosCommand(song, learn.target.channel); if (command) commands.push(command); }
  let control = song.midi.controls.find((c) => c.device === device && c.channel === channel && c.cc === cc && c.kind === "cc");
  if (!control) {
    control = MidiControl.parse({ id: `midi-${crypto.randomUUID()}`, device, channel, cc, value: value / 127, name: `${device} CC ${cc}`.slice(0, 60) });
    commands.push({ op: "add", coll: "midi/controls", item: control });
  }
  if (learn.mode === "move") {
    for (const old of song.midi.links.filter((l) => targetKey(l.target) === targetKey(learn.target))) commands.push({ op: "remove", coll: "midi/links", id: old.id });
    const link = MidiLink.parse({ id: `link-${crypto.randomUUID()}`, control: control.id, target: learn.target });
    commands.push({ op: "add", coll: "midi/links", item: link });
  } else {
    const next = applyCommands(song, commands).song;
    const entry = targetCatalog(next).find((e) => sameTarget(e.target, info.cable)) ?? midiTargetEntry(next, info);
    if (info.spec && !info.spec.params.find((p) => p.name === targetName(learn.target))?.caps.cablable) { error("This control cannot take a MIDI cable."); return false; }
    const cable = addCable(next, { kind: "midi", ref: control.id }, entry);
    if (!cable.commands) { error(cable.problem ?? "The MIDI cable was refused."); return false; }
    commands.push(...cable.commands);
  }
  return synthStore.getState().edit(learn.mode === "move" ? "Link to controller" : "Modulate with controller", commands);
}
function forgetController(target: MidiTarget) {
  const commands: Command[] = synthStore.getState().song.midi.links.filter((l) => targetKey(l.target) === targetKey(target)).map((l) => ({ op: "remove", coll: "midi/links", id: l.id }));
  if (commands.length) synthStore.getState().edit("Forget controller link", commands);
  const setup = useMidiSetup.getState().setup;
  if (setup.links.some((l) => targetKey(l.target) === targetKey(target))) void saveSetup((current) => ({ ...current, links: current.links.filter((l) => targetKey(l.target) !== targetKey(target)) })).catch((e) => error(String(e)));
}
/** Every CC retains the input's named identity, independently of the note-input filter. */
export function learnedCC(channel: number, controller: number, value: number, now = performance.now(), device = ccDevice): boolean {
  const input = `${device}, channel ${channel + 1}, CC ${controller}, value ${value}`;
  const stamp = `${device}:${channel}:${controller}`, previous = lastMessages.get(stamp);
  lastMessages.set(stamp, value);
  const learning = useMidiLearn.getState().learning;
  if (learning && acceptLearn(channel, controller, device, value)) {
    const id = director.begin("cc", input); director.stage(id, "input", true, input);
    director.stage(id, "learn", true, learning.name);
    director.stage(id, "gesture", null, "Controller captured; move it across the control's current value to play it");
    director.stage(id, "commit", null, "Controller link saved"); director.end(id); return true;
  }
  const song = synthStore.getState().song;
  const match = matchingLinks(song.midi, useMidiSetup.getState().setup, { device, channel, cc: controller, value }, song.connections.flatMap((c) => c.source.kind === "midi" ? [c.source.ref] : []));
  for (const control of match.controls) {
    if (control.encoder === "absolute" && previous === value) continue;
    if (control.encoder !== "absolute" && encoderDelta(control.encoder, value) === 0) continue;
    const key = `${match.song ? song.id : "global"}:${control.id}`;
    const link = match.links.find((l) => l.control === control.id), info = link && midiTarget(song, link.target);
    let raw = value / 127;
    if (control.encoder !== "absolute") {
      let base = controlValues.get(key)?.value ?? control.value;
      if (info && link) {
        // Resolve the hardware position that corresponds to the current target before each tick.
        let lo = 0, hi = 1;
        const unit = toUnit(info.converter, info.base), at = (raw: number) => toUnit(info.converter, mappedValue(link, info.converter, raw)), ascending = at(1) >= at(0);
        const running = rides.get(targetKey(link.target));
        if (!running || running.base !== info.base) { for (let i = 0; i < 32; i++) { const mid = (lo + hi) / 2; if ((at(mid) < unit) === ascending) lo = mid; else hi = mid; } base = (lo + hi) / 2; }
      }
      raw = Math.max(0, Math.min(1, base + encoderDelta(control.encoder, value) / 127));
    }
    controlValues.set(key, { value: raw, last: now });
    if (match.song) session.controllerMidi?.({ [control.id]: raw });
    for (const l of match.links.filter((l) => l.control === control.id)) {
      const target = midiTarget(synthStore.getState().song, l.target);
      if (!target) continue;
      const key = targetKey(l.target), pickupKey = `${match.song ? song.id : "global"}:${l.id}`;
      let pickup = pickups.get(pickupKey);
      if (!pickup) { pickup = new Pickup(); pickups.set(pickupKey, pickup); }
      let existing = rides.get(key);
      // A mouse edit or undo during a hardware gesture becomes the pickup point.
      if (existing && existing.base !== target.base) { existing.ride.cancel(); existing.dispose(); rides.delete(key); existing = undefined; }
      const current = existing?.current ?? target.base;
      const mapped = mappedValue(l, target.converter, raw);
      if (control.encoder === "absolute" && !pickup.accept(l, toUnit(target.converter, mapped), toUnit(target.converter, current))) continue;
      let run = existing;
      if (!run) {
        const targetShape = structuredClone(l.target);
        const bridge = { begin: () => {
          session.controllerTouch?.(true); target.hold(true);
          let latest = current;
          return { set: (_p: string, v: number) => { latest = v; midiTarget(synthStore.getState().song, targetShape)?.preview(v); },
            commit: () => { session.controllerTouch?.(false); target.hold(false); const info = midiTarget(synthStore.getState().song, targetShape); if (!info) return false; return (recordingTargets.has(key) ? synthStore.getState().quiet : synthStore.getState().edit)(`Controller ${targetName(targetShape)}`, info.commands(latest)); },
            cancel: () => { session.controllerTouch?.(false); target.hold(false); const info = midiTarget(synthStore.getState().song, targetShape); if (info) info.preview(info.base); } };
        } };
        run = { base: target.base, ride: new RestGesture(bridge, targetName(l.target), `${input} → ${key}`, key), dispose: () => { previewMidi(key, undefined); if (target.address) previewMidi(mappingKey(target.address, targetName(targetShape)), undefined); } };
        rides.set(key, run);
      }
      pickup.write(toUnit(target.converter, mapped));
      run.current = mapped;
      run.ride.move(mapped, now);
      previewMidi(key, mapped);
      if (target.address) previewMidi(mappingKey(target.address, targetName(l.target)), mapped);
      if (!voice && usePerformance.getState().recording === "recording") { recordingTargets.add(key); controllerRecorder.add(synthStore.getState().song, l.target, mapped, playbackBeat()); }
    }
  }
  const used = match.controls.length > 0;
  if (!used && controller !== 1) {
    const id = director.begin("cc", input); director.stage(id, "input", true, input); director.stage(id, "learn", null, "not learned");
    director.stage(id, "gesture", null, controller === 64 ? "Sustain pedal route" : controller === 120 || controller === 123 ? "All notes off route" : "No live parameter sent");
    director.stage(id, "commit", null, "No song undo step"); director.end(id);
  }
  return used;
}

const router = new MidiRouter({ on: noteOn, off: noteOff, param: armedParam, cc: learnedCC });
export function midiMessage(device: string, bytes: ArrayLike<number>) {
  const settings = usePerformance.getState(), message = parseMidiMessage(bytes);
  const deviceName = settings.inputs.find((i) => i.id === device)?.name ?? device;
  const expression = message.type === "cc" || message.type === "pitchbend";
  const role = deviceRole(deviceName);
  const reason = expression && role === "notes" && message.type === "cc" && message.controller !== 1 && message.controller !== 64 && message.controller !== 120 && message.controller !== 123 ? "This device plays notes" : !expression && role === "controls" ? "This device moves controls" : !expression && settings.input !== "all" && device !== settings.input ? "Input filter refused this device" : !expression && settings.channel !== "all" && "channel" in message && message.channel !== Number(settings.channel) ? "Channel filter refused this message" : undefined;
  const journey = message.type === "noteOn" ? noteInput(`${deviceName}, channel ${message.channel + 1}, note ${message.note}, velocity ${message.velocity}`, !reason, reason) : undefined;
  if (reason) {
    if (message.type === "cc" || message.type === "pitchbend") {
      const id = director.begin("cc", deviceName); director.stage(id, "input", false, reason); director.end(id);
    }
    return;
  }
  routedNote = journey; ccDevice = deviceName;
  try { router.message(device, message); } finally { routedNote = undefined; ccDevice = "MIDI"; }
}

function refreshInputs() {
  if (!access) return;
  for (const [id, input] of attachedInputs) if (!active || access.inputs.get(id) !== input || input.state !== "connected") {
    input.onmidimessage = null; router.clear(id); attachedInputs.delete(id);
  }
  const inputs = [...access.inputs.values()].filter((i) => i.state === "connected");
  usePerformance.setState({ inputs: inputNames.names([...access.inputs.values()]).filter((named) => inputs.some((i) => i.id === named.id)), midi: inputs.length ? "MIDI connected" : "MIDI permission granted. Connect a MIDI keyboard or pad controller." });
  for (const input of access.inputs.values()) {
    input.onmidimessage = active && input.state === "connected" ? (event) => { if (event.data) midiMessage(input.id, event.data); } : null;
    if (input.onmidimessage) attachedInputs.set(input.id, input);
    if (input.state !== "connected") router.clear(input.id);
  }
}
/** Called only by a user click; mounting never asks for access. */
export async function connectMidi() {
  if (typeof navigator === "undefined" || !navigator.requestMIDIAccess) { usePerformance.setState({ midi: "Web MIDI is unavailable in this browser. Use Chrome on localhost or HTTPS, or use computer Keys." }); return; }
  // Start the sound engine now, inside the click: after Chrome's prompt the click no longer counts as a gesture.
  const audio = startAudio();
  // Chrome answers through a small prompt by the address bar; until it does, say so instead of looking frozen.
  if (!access) usePerformance.setState({ midi: "Asking Chrome for MIDI access. Look for the prompt next to the address bar and choose Allow." });
  const slow = setTimeout(() => { if (!access) usePerformance.setState({ midi: "Chrome has not answered yet. Click the icon at the left of the address bar, open Site settings, set MIDI devices to Allow, then reload and Connect again." }); }, 8000);
  try {
    access ??= await navigator.requestMIDIAccess({ sysex: false });
    clearTimeout(slow);
    if (!active) return;
    access.onstatechange = refreshInputs;
    refreshInputs();
    if (!await audio) error("MIDI connected, but the sound engine could not start. Press Play (Space) once, then play again.");
    else await syncArm();
  } catch (e) { clearTimeout(slow); usePerformance.setState({ midi: `Chrome refused MIDI access (${e instanceof Error ? e.message : String(e)}). Click the icon at the left of the address bar, open Site settings, set MIDI devices to Allow, then reload and Connect again.` }); }
}
export async function armTrack(channel: string) {
  releaseAll();
  if (!channel) { const wanted = useLive.getState().wanted; if (wanted) releaseArm(wanted); return; }
  wantArm(channel);
  if (await startAudio()) await syncArm();
}
export async function toggleRecord() {
  if (usePerformance.getState().recording !== "off") { finishRecord(); return; }
  const mine = ++request;
  const source = usePerformance.getState().source;
  if (source === "voice") {
    voice = { song: synthStore.getState().song.id, abort: new AbortController() };
    const channel = workspaceStore.getState().selection.channel;
    if (channel && synthStore.getState().song.channels.some((c) => c.id === channel && c.kind === "instrument" && c.instrument)) wantArm(channel);
  }
  takeReport = { channel: "none", arm: "Preparing", countIn: "Not started", notes: 0, started: Date.now() };
  usePerformance.setState({ recording: "starting", problem: "", keyOffer: undefined });
  ensureArmed();
  if (!await startAudio() || (useLive.getState().wanted !== null && !await syncArm())) { if (mine === request) { voice?.abort.abort(); voice = undefined; usePerformance.setState({ recording: "off" }); completeTake(takeReport, false, "Recording needs a running sound engine and an armed instrument track."); takeReport = undefined; error("Recording needs a running sound engine and an armed instrument track."); } return; }
  if (mine !== request || !active) return;
  const channel = armed();
  // Count-in is heard alone; keep the position, then begin playback there.
  if (useAudio.getState().playing) { preparing = true; pause(); preparing = false; }
  const s = synthStore.getState().song, settings = usePerformance.getState(), beat = positionBeat();
  const bpm = [...s.tempo].reverse().find((t) => t.beat <= beat)?.bpm ?? 120;
  if (voice) {
    const run = voice, engine = masterAnalysisSource();
    try {
      if (!channel || !engine) throw new Error("Voice recording needs a running sound engine and an instrument track.");
      if (s.oracle.some((grid) => grid.id === channel)) throw new Error("Choose a melody instrument track to record Voice notes.");
      run.plan = prepareVoiceTake(s, channel, beat, bpm, workspaceStore.getState().selection);
      run.capture = await openVoice(engine.context, () => ({ beat: playbackBeat(), time: engine.context.currentTime }), bpm, run.abort.signal, (message) => {
        if (voice !== run) return;
        run.abort.abort(); voice = undefined; take = undefined; count = undefined; ++request;
        silenceMetronome(); usePerformance.setState({ recording: "off", countdown: 0 });
        completeTake(takeReport, false, message); takeReport = undefined; error(message);
      });
    } catch (e) {
      run.abort.abort();
      if (mine !== request) return;
      voice = undefined; usePerformance.setState({ recording: "off" });
      completeTake(takeReport, false, String(e)); takeReport = undefined; error(`Voice recording could not start: ${String(e)}`); return;
    }
    if (mine !== request || !active || s.id !== synthStore.getState().song.id) { run.capture.cancel(); return; }
    take = run.plan.destination;
  } else take = channel ? prepareTake(s, channel, beat, { grid: settings.grid, strength: settings.strength, bpm }, workspaceStore.getState().selection) : undefined;
  if (!voice) take?.recorder.setRepeat(settings.repeat === "off" ? 0 : REPEAT_TICKS[settings.repeat]);
  const beats = countInBeats(s, voice ? 1 : settings.countIn), start = audioClock() + 0.05;
  if (takeReport) { takeReport.channel = channel ?? "Controllers"; takeReport.arm = `${channel}, ${useAudio.getState().playing ? "shared" : "light"}`; takeReport.countIn = `${beats} beats`; }
  if (beats > 0) { count = { start, end: countInEnd(start, bpm, beats), next: 0, beats, bpm }; usePerformance.setState({ recording: "count-in", countdown: beats }); }
  else beginTake();
}
function beginTake() {
  count = undefined;
  controllerRecorder.clear(); recordingTargets.clear();
  usePerformance.setState({ recording: "recording", countdown: 0 });
  nextClick = Math.ceil(playbackBeat() / clickStep() - 1e-9) * clickStep();
  play();
  if (voice) { silenceMetronome(); voice.capture!.start(); return; }
  noteRepeat(usePerformance.getState().repeat);
  const captured = new Set<number>();
  for (const n of held.values()) if (n.channel === take?.channel && !captured.has(n.pitch)) { captured.add(n.pitch); take.recorder.noteOn(n.pitch, n.velocity / 127, playbackBeat()); if (takeReport) takeReport.notes++; }
}
export function finishRecord() {
  if (usePerformance.getState().recording === "finishing") return;
  ++request;
  const writing = usePerformance.getState().recording === "recording", pending = take;
  take = undefined; count = undefined; silenceMetronome();
  usePerformance.setState({ recording: "off", countdown: 0 });
  rememberControllerValues(Infinity);
  const report = takeReport; takeReport = undefined;
  if (voice) {
    const run = voice;
    controllerRecorder.clear(); recordingTargets.clear();
    if (!writing || !run.capture || !run.plan) { run.abort.abort(); voice = undefined; completeTake(report, null, "Voice take cancelled before recording"); return; }
    usePerformance.setState({ recording: "finishing" });
    void run.capture.stop().then((capture) => {
      if (voice !== run || run.abort.signal.aborted || synthStore.getState().song.id !== run.song) return;
      const result = run.plan!.stop(capture.pcm, capture.sampleRate, capture.originBeat);
      if (report) report.notes = result.notes;
      if (!result.commands.length) { completeTake(report, null, "No sung notes detected"); synthStore.getState().setNotice("No sung notes detected. Try a clear, steady hum with headphones."); return; }
      if (!synthStore.getState().edit("Record notes", result.commands)) { completeTake(report, false, "Voice destination changed"); error("The voice take could not be written because its destination changed."); return; }
      completeTake(report, true, `One envelope accepted, revision ${synthStore.getState().song.revision}`);
      if (!synthStore.getState().song.key) usePerformance.setState({ keyOffer: result.offer });
      if (pending) showTake(pending);
    }).catch((e: unknown) => {
      if (voice === run && !run.abort.signal.aborted) { completeTake(report, false, String(e)); error(`Voice take could not finish: ${String(e)}`); }
    }).finally(() => {
      if (voice === run) { voice = undefined; usePerformance.setState({ recording: "off" }); }
    });
    return;
  }
  if (!writing) { controllerRecorder.clear(); recordingTargets.clear(); completeTake(report, null, "Take cancelled before recording"); return; }
  const beat = playbackBeat();
  // Finish hardware gestures quietly before assembling the single automation envelope.
  for (const [key, run] of rides) if (recordingTargets.has(key)) { run.ride.flush(Infinity); run.dispose(); rides.delete(key); }
  const controllerTake = controllerRecorder.stop(synthStore.getState().song, beat);
  recordingTargets.clear();
  if (controllerTake.commands.length && !synthStore.getState().edit(controllerTake.label, controllerTake.commands)) error("Controller automation could not be recorded.");
  const commands = pending?.stop(beat) ?? [];
  if (!commands.length) { completeTake(report, controllerTake.commands.length ? true : null, controllerTake.commands.length ? "Controller automation recorded in one envelope" : "No moves or notes to write"); return; }
  if (!synthStore.getState().edit("Record notes", commands)) { completeTake(report, false, synthStore.getState().error ?? "Take refused"); error("The take could not be written because its destination changed. Keep the pattern and track open while recording."); return; }
  completeTake(report, true, `One envelope accepted, revision ${synthStore.getState().song.revision}`);
  if (pending) showTake(pending);
}
function showTake(pending: ReturnType<typeof prepareTake>) {
  const song = synthStore.getState().song, channel = song.channels.find((c) => c.id === pending.channel);
  const kind = channel && headNode(channel)?.module.id === "drumkit" ? "drums" : "roll";
  const id = openEditorTarget({ kind, pattern: pending.pattern, channel: pending.channel, block: pending.block, lane: pending.lane });
  memoryFor(song, { id, ref: { kind: "pattern", id: pending.pattern } }).roll.setState({ view: undefined });
}
export function answerVoiceKey(accept: boolean) {
  const offer = usePerformance.getState().keyOffer;
  usePerformance.setState({ keyOffer: undefined });
  if (!accept || !offer) return;
  const commands = acceptVoiceKey(synthStore.getState().song, offer);
  if (commands.length) synthStore.getState().edit("Set song key from hum", commands);
}
export function tap(now = performance.now()) {
  taps.push(now);
  if (taps.length > 16) taps.shift();
  clearTimeout(tapRest);
  const bpm = tapTempo(taps);
  if (bpm !== undefined) tapRest = setTimeout(() => { synthStore.getState().setTempo(bpm); taps.length = 0; }, 800);
}
/** Returns true for every key when Keys owns the keyboard, except Space. */
export function performanceKey(event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "repeat" | "preventDefault">, down: boolean): boolean {
  const source = `key:${event.code || event.key.toLowerCase()}`;
  if (!down) { if (held.has(source)) { noteOff(source); return true; } return false; }
  const s = usePerformance.getState();
  if (!s.keys || event.key === " ") return false;
  if (event.key === "Escape") { event.preventDefault(); configure({ keys: false }); return true; }
  // Only the note keys and Z/X belong to Keys; everything else (R to record, C for cables, Ctrl+Z to undo) stays a desk command.
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  const key = event.key.toLowerCase();
  const octave = key === "z" || key === "x", pitch = octave ? undefined : keyPitch(key, s.octave);
  if (!octave && pitch === undefined) return false;
  event.preventDefault();
  if (event.repeat) return true;
  if (octave) configure({ octave: Math.max(0, Math.min(8, s.octave + (key === "z" ? -1 : 1))) });
  else noteOn(source, pitch!, s.velocity);
  return true;
}
function rememberControllerValues(nowMs: number) {
  const song = synthStore.getState().song;
  const saves: Command[] = [];
  const globalValues = new Map<string, number>();
  for (const [key, moved] of controlValues) {
    if (nowMs - moved.last < 400) continue;
    const control = song.midi.controls.find((c) => key === `${song.id}:${c.id}`);
    if (control && control.value !== moved.value) saves.push({ op: "update", coll: "midi/controls", id: control.id, patch: { value: moved.value } });
    if (key.startsWith("global:")) globalValues.set(key.slice(7), moved.value);
    controlValues.delete(key);
  }
  if (saves.length) synthStore.getState().quiet("Remember controller values", saves);
  if (globalValues.size && useMidiSetup.getState().ready) { void saveSetup((current) => ({ ...current, controls: current.controls.map((c) => globalValues.has(c.id) ? { ...c, value: globalValues.get(c.id)! } : c) })).catch((e) => error(String(e))); }
}
function tick() {
  const now = audioClock(), s = usePerformance.getState(), song = synthStore.getState().song;
  if (count) {
    while (count.next < count.beats && count.start + count.next * 60 / count.bpm <= now + 0.1) {
      metronomeClick(count.start + count.next * 60 / count.bpm, count.next % beatsPerBar(song) === 0, s.level); count.next += clickStep();
    }
    usePerformance.setState({ countdown: Math.max(0, Math.ceil((count.end - now) * count.bpm / 60)) });
    if (now >= count.end) beginTake();
  } else if (useAudio.getState().playing) {
    const beat = playbackBeat(), bpm = [...song.tempo].reverse().find((t) => t.beat <= positionBeat())?.bpm ?? 120;
    if (nextClick < beat - 0.15 || nextClick > beat + 1) nextClick = Math.ceil(beat / clickStep() - 1e-9) * clickStep();
    while (nextClick <= beat + bpm / 600) {
      if (!voice && (s.metro || s.recording === "recording")) metronomeClick(now + (nextClick - beat) * 60 / bpm, nextClick % beatsPerBar(song) === 0, s.level);
      nextClick += clickStep();
    }
  }
  for (const [key, run] of rides) if (run.ride.flush(performance.now())) { run.dispose(); rides.delete(key); }
  // Only when something is shown: a fresh {} every 25 ms woke every knob and fader that reads a preview (Wave 3, the frame budget).
  if (!rides.size && Object.keys(useMidiLearn.getState().previews).length) useMidiLearn.setState({ previews: {} });
  rememberControllerValues(performance.now());
}
/** One desk mount owns all listeners, and releases every note on exit or focus loss. */
export function mountPerformance() {
  try { if (typeof localStorage !== "undefined") usePerformance.setState({ source: readRecordSource(localStorage) }); }
  catch (e) { error(`Record source could not be loaded: ${String(e)}`); }
  const offLearnBinding = installMidiLearn(bindController, forgetController);
  void loadSetup();
  active = true; pickups.clear(); lastMessages.clear(); controlValues.clear(); recordingTargets.clear(); controllerRecorder.clear(); refreshInputs(); if (access) access.onstatechange = refreshInputs;
  const offStop = onAudioStop(() => { if (!preparing) { finishRecord(); releaseAll(); } });
  const offAudio = useAudio.subscribe((s, old) => {
    if (s.status === "ready" && old.status !== "ready") noteRepeat(usePerformance.getState().repeat);
    // Only a real stop ends a Voice take: "starting" is the engine coming up for this very take (a cold first take).
    if (s.status !== old.status && (s.status === "off" || s.status === "error") && voice) {
      voice.abort.abort(); voice = undefined; take = undefined; count = undefined; ++request;
      silenceMetronome(); usePerformance.setState({ recording: "off", countdown: 0 });
      completeTake(takeReport, false, "Sound engine stopped"); takeReport = undefined;
      error("Voice recording ended because the sound engine stopped.");
    }
  });
  const offArm = useLive.subscribe((s, old) => { if (old.armed !== null && s.armed !== old.armed) { if (usePerformance.getState().recording !== "starting") finishRecord(); releaseAll(); } });
  const offSong = synthStore.subscribe((s, old) => {
    if (s.song.key && usePerformance.getState().keyOffer) usePerformance.setState({ keyOffer: undefined });
    if (s.song.id === old.song.id && s.song.channels.some((c) => c.id === take?.channel)) return;
    if (s.song.id !== old.song.id) { voice?.abort.abort(); voice = undefined; usePerformance.setState({ keyOffer: undefined, recording: "off" }); controllerRecorder.clear(); recordingTargets.clear(); for (const run of rides.values()) run.ride.cancel(); rides.clear(); take = undefined; finishRecord(); releaseAll(); }
    if (take && (s.song.id !== old.song.id || !s.song.channels.some((c) => c.id === take?.channel))) { take = undefined; finishRecord(); releaseAll(); error("Recording ended because the song or armed track changed."); }
    if (s.song.id !== old.song.id) { clearLastTouched(); pickups.clear(); controlValues.clear(); controllerRecorder.clear(); recordingTargets.clear(); lastMessages.clear(); clearTimeout(tapRest); taps.length = 0; for (const run of rides.values()) { run.ride.cancel(); run.dispose(); } rides.clear(); useMidiLearn.setState({ previews: {}, learning: undefined }); }
  });
  const offLearn = synthStore.subscribe((s, old) => {
    if (s.song.midi.links === old.song.midi.links && s.song.id === old.song.id) return;
    pickups.clear();
    for (const [key, run] of rides) if (!s.song.midi.links.some((l) => targetKey(l.target) === key) && !useMidiSetup.getState().setup.links.some((l) => targetKey(l.target) === key)) { run.ride.cancel(); run.dispose(); rides.delete(key); }
  });
  const offSetup = useMidiSetup.subscribe((s, old) => {
    if (s.setup.links === old.setup.links && s.setup.controls === old.setup.controls) return;
    pickups.clear();
    for (const [key, run] of rides) if (!s.setup.links.some((l) => targetKey(l.target) === key) && !synthStore.getState().song.midi.links.some((l) => targetKey(l.target) === key)) { run.ride.cancel(); run.dispose(); rides.delete(key); }
  });
  tickTimer = setInterval(tick, 25);
  const blur = () => releaseAll();
  const hidden = () => { if (document.hidden) { finishRecord(); releaseAll(); } };
  window.addEventListener("blur", blur); document.addEventListener("visibilitychange", hidden);
  return () => {
    finishRecord(); releaseAll(); offLearnBinding(); active = false; offStop(); offAudio(); offArm(); offSong(); offLearn(); offSetup(); clearInterval(tickTimer); clearTimeout(tapRest); taps.length = 0;
    voice?.abort.abort(); voice = undefined; take = undefined;
    noteRepeat("off"); usePerformance.setState({ keys: false, recording: "off", keyOffer: undefined });
    if (access) access.onstatechange = null;
    for (const input of attachedInputs.values()) input.onmidimessage = null;
    attachedInputs.clear();
    for (const run of rides.values()) { run.ride.cancel(); run.dispose(); } rides.clear(); useMidiLearn.setState({ previews: {}, learning: undefined });
    window.removeEventListener("blur", blur); document.removeEventListener("visibilitychange", hidden);
  };
}

director.registerState("midi", () => {
  const s = usePerformance.getState();
  return { inputs: s.inputs, input: s.input, channel: s.channel, source: s.source, keys: s.keys, octave: s.octave, recording: s.recording, countdown: s.countdown, notes: takeReport?.notes ?? 0, problem: s.problem };
});
