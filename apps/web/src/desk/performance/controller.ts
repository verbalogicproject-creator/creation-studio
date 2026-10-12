import { director } from "../../debug/director.ts";
import { noteInput, completeTake, rememberProblem } from "../../debug/reporters.ts";
import { create } from "zustand";
import { fromUnit, specOf as conversionSpec, nodeAt, parseMidiMessage, REPEAT_TICKS, tapTempo, type NodeAddress, type RepeatRate } from "@creation-studio/synth";
import { audioClock, liveParam, metronomeClick, noteRepeat, onAudioStop, pause, playbackBeat, play, positionBeat, pressNote, releaseNote, silenceMetronome, startAudio, syncArm, useAudio, useLive, wantArm, releaseArm } from "../../pages/Synth/audio.ts";
import { synthStore } from "../../pages/Synth/store.ts";
import { dominantChannel } from "../../pages/Synth/playlist.ts";
import { workspaceStore } from "../workspace.ts";
import type { Song, WindowState } from "@creation-studio/synth";
import { headNode } from "../../pages/Synth/params.ts";
import { beatsPerBar } from "../../pages/Synth/roll.ts";
import { engineTargetOf, studioBridge } from "../../pages/Synth/pluginbridge.ts";
import { acceptLearn, mappingKey, previewMidi, RestGesture, useMidiLearn } from "../../pages/Synth/midilearn.ts";
import { specOf } from "../catalog.ts";
import { openEditorTarget } from "../editors/actions.ts";
import { memoryFor } from "../editors/memory.ts";
import { countInBeats, countInEnd, keyPitch, MidiRouter, prepareTake } from "./model.ts";

export type PerformanceSettings = { keys: boolean; octave: number; velocity: number; input: string; channel: string; countIn: number; metro: boolean; level: number; grid: number; strength: number; repeat: RepeatRate | "off" };
export const DEFAULT_SETTINGS: PerformanceSettings = { keys: false, octave: 4, velocity: 100, input: "all", channel: "all", countIn: 1, metro: false, level: 0.5, grid: 0.25, strength: 1, repeat: "off" };
export const usePerformance = create<PerformanceSettings & { recording: "off" | "starting" | "count-in" | "recording"; countdown: number; midi: string; inputs: { id: string; name: string }[]; problem: string; last: string }>(() => ({ ...DEFAULT_SETTINGS, recording: "off", countdown: 0, midi: "Connect MIDI to choose an input. Chrome will ask for permission.", inputs: [], problem: "", last: "" }));
export function configure(patch: Partial<PerformanceSettings>) {
  if (patch.keys === false) releaseComputerKeys();
  if (patch.input !== undefined || patch.channel !== undefined) router.clear();
  usePerformance.setState(patch);
  if (patch.repeat !== undefined) { noteRepeat(patch.repeat); take?.recorder.setRepeat(patch.repeat === "off" ? 0 : REPEAT_TICKS[patch.repeat]); }
}
const held = new Map<string, { channel: string; pitch: number; velocity: number }>();
let take: ReturnType<typeof prepareTake> | undefined;
let count: { end: number; start: number; next: number; beats: number; bpm: number } | undefined;
let request = 0;
let active = false;
let preparing = false;
let tickTimer: ReturnType<typeof setInterval> | undefined;
let access: MIDIAccess | undefined;
let nextClick = 0;
const clickStep = () => 4 / (synthStore.getState().song.meter[0]?.denominator ?? 4);
const rides = new Map<string, { ride: RestGesture; dispose(): void }>();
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
function noteOn(source: string, pitch: number, velocity: number) {
  const journey = routedNote ?? noteInput(`${source.startsWith("key:") ? "computer keys" : source}: note ${pitch}, velocity ${velocity}`);
  const auto = !armed() && !useLive.getState().wanted;
  noteOff(source);
  const channel = ensureArmed();
  if (!channel) { director.stage(journey, "track", false, "No instrument track to arm"); director.end(journey); error("Add an instrument track to play keys or MIDI."); return; }
  const note = { channel, pitch, velocity };
  held.set(source, note);
  // Multiple keys/devices holding the same pitch share one gate. Release only after the last source lifts.
  if (![...held.entries()].some(([s, n]) => s !== source && n.channel === channel && n.pitch === pitch)) {
    const track = synthStore.getState().song.channels.find((c) => c.id === channel)?.name ?? channel;
    usePerformance.setState({ last: `Note ${pitch} at velocity ${velocity} plays ${track}` });
    void pressNote(channel, pitch, velocity, false, journey, auto).then((ok) => {
      if (!ok) { error(`${track} could not sound: the sound engine is off. Press Play (Space) once, then play again.`); return; }
      if (![...held.values()].some((n) => n.channel === channel && n.pitch === pitch)) releaseNote(channel, pitch);
    }).catch((e: unknown) => error(String(e)));
    if (take?.channel === channel && usePerformance.getState().recording === "recording") { take.recorder.noteOn(pitch, velocity / 127, playbackBeat()); if (takeReport) takeReport.notes++; }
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
  releaseNote(note.channel, note.pitch);
  if (take?.channel === note.channel && usePerformance.getState().recording === "recording") take.recorder.noteOff(note.pitch, playbackBeat());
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
export function learnedCC(channel: number, controller: number, value: number, now = performance.now()): boolean {
  const input = `${ccDevice}, channel ${channel + 1}, CC ${controller}, value ${value}`;
  const learning = useMidiLearn.getState().learning;
  if (acceptLearn(channel, controller)) {
    const id = director.begin("cc", input); director.stage(id, "input", true, input);
    director.stage(id, "learn", true, learning ? mappingKey(learning.address, learning.param) : "Mapping saved");
    director.stage(id, "gesture", null, "Learn captured; move the control again to play it");
    director.stage(id, "commit", null, "MIDI mapping saved, no song undo step"); director.end(id); return true;
  }
  let used = false;
  for (const m of useMidiLearn.getState().mappings) {
    if (m.channel !== channel || m.controller !== controller) continue;
    const node = nodeAt(synthStore.getState().song, m.address), spec = node && specOf(node.module.id), p = spec?.params.find((p) => p.name === m.param);
    if (!node || !spec || !p || !p.caps.editable || p.caps.readOnly || p.caps.hostOwned || p.caps.noteDriven) continue;
    const key = mappingKey(m.address, m.param);
    let run = rides.get(key);
    if (!run) { const adapter = studioBridge(m.address, spec); run = { ride: new RestGesture(adapter.bridge, m.param, `${input} → ${key}`, key), dispose: adapter.dispose }; rides.set(key, run); }
    const mapped = fromUnit(conversionSpec({ ...p, curve: p.curve === "log" ? "log" : "lin" }), value / 127);
    run.ride.move(mapped, now); previewMidi(key, mapped);
    used = true;
  }
  if (!used && controller !== 1) {
    const id = director.begin("cc", input); director.stage(id, "input", true, input);
    director.stage(id, "learn", null, "not learned");
    director.stage(id, "gesture", null, controller === 64 ? "Sustain pedal route" : controller === 120 || controller === 123 ? "All notes off route" : "No live parameter sent");
    director.stage(id, "commit", null, "No song undo step"); director.end(id);
  }
  return used;
}
const router = new MidiRouter({ on: noteOn, off: noteOff, param: armedParam, cc: learnedCC });
export function midiMessage(device: string, bytes: ArrayLike<number>) {
  const settings = usePerformance.getState(), message = parseMidiMessage(bytes);
  const deviceName = settings.inputs.find((i) => i.id === device)?.name ?? device;
  const reason = settings.input !== "all" && device !== settings.input ? "Input filter refused this device" : settings.channel !== "all" && "channel" in message && message.channel !== Number(settings.channel) ? "Channel filter refused this message" : undefined;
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
  const inputs = [...access.inputs.values()].filter((i) => i.state === "connected");
  usePerformance.setState({ inputs: inputs.map((i) => ({ id: i.id, name: i.name || "MIDI input" })), midi: inputs.length ? "MIDI connected" : "MIDI permission granted. Connect a MIDI keyboard or pad controller." });
  for (const input of access.inputs.values()) {
    input.onmidimessage = active && input.state === "connected" ? (event) => { if (event.data) midiMessage(input.id, event.data); } : null;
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
  takeReport = { channel: "none", arm: "Preparing", countIn: "Not started", notes: 0, started: Date.now() };
  usePerformance.setState({ recording: "starting", problem: "" });
  ensureArmed();
  if (!await startAudio() || !await syncArm()) { if (mine === request) { usePerformance.setState({ recording: "off" }); completeTake(takeReport, false, "Recording needs a running sound engine and an armed instrument track."); takeReport = undefined; error("Recording needs a running sound engine and an armed instrument track."); } return; }
  if (mine !== request || !active) return;
  const channel = armed();
  if (!channel) { usePerformance.setState({ recording: "off" }); completeTake(takeReport, false, "Arm an instrument track before recording."); takeReport = undefined; error("Arm an instrument track before recording."); return; }
  // Count-in is heard alone; keep the position, then begin playback there.
  if (useAudio.getState().playing) { preparing = true; pause(); preparing = false; }
  const s = synthStore.getState().song, settings = usePerformance.getState(), beat = positionBeat();
  const bpm = [...s.tempo].reverse().find((t) => t.beat <= beat)?.bpm ?? 120;
  take = prepareTake(s, channel, beat, { grid: settings.grid, strength: settings.strength, bpm });
  take.recorder.setRepeat(settings.repeat === "off" ? 0 : REPEAT_TICKS[settings.repeat]);
  const beats = countInBeats(s, settings.countIn), start = audioClock() + 0.05;
  if (takeReport) { takeReport.channel = channel; takeReport.arm = `${channel}, ${useAudio.getState().playing ? "shared" : "light"}`; takeReport.countIn = `${beats} beats`; }
  if (beats > 0) { count = { start, end: countInEnd(start, bpm, beats), next: 0, beats, bpm }; usePerformance.setState({ recording: "count-in", countdown: beats }); }
  else beginTake();
}
function beginTake() {
  count = undefined;
  usePerformance.setState({ recording: "recording", countdown: 0 });
  nextClick = Math.ceil(playbackBeat() / clickStep() - 1e-9) * clickStep();
  play(); noteRepeat(usePerformance.getState().repeat);
  const captured = new Set<number>();
  for (const n of held.values()) if (n.channel === take?.channel && !captured.has(n.pitch)) { captured.add(n.pitch); take.recorder.noteOn(n.pitch, n.velocity / 127, playbackBeat()); if (takeReport) takeReport.notes++; }
}
export function finishRecord() {
  ++request;
  const writing = usePerformance.getState().recording === "recording", pending = take;
  take = undefined; count = undefined; silenceMetronome();
  usePerformance.setState({ recording: "off", countdown: 0 });
  const report = takeReport; takeReport = undefined;
  if (!pending || !writing) { completeTake(report, null, "Take cancelled before recording"); return; }
  const commands = pending.stop(playbackBeat());
  if (!commands.length) { completeTake(report, null, "No notes to write"); return; }
  if (!synthStore.getState().edit("Record notes", commands)) { completeTake(report, false, synthStore.getState().error ?? "Take refused"); error("The take could not be written because its destination changed. Keep the pattern and track open while recording."); return; }
  completeTake(report, true, `One envelope accepted, revision ${synthStore.getState().song.revision}`);
  const song = synthStore.getState().song, channel = song.channels.find((c) => c.id === pending.channel);
  const kind = channel && headNode(channel)?.module.id === "drumkit" ? "drums" : "roll";
  const id = openEditorTarget({ kind, pattern: pending.pattern, channel: pending.channel, block: pending.block, lane: pending.lane });
  memoryFor(song, { id, ref: { kind: "pattern", id: pending.pattern } }).roll.setState({ view: undefined });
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
      if (s.metro || s.recording === "recording") metronomeClick(now + (nextClick - beat) * 60 / bpm, nextClick % beatsPerBar(song) === 0, s.level);
      nextClick += clickStep();
    }
  }
  for (const [key, run] of rides) if (run.ride.flush(performance.now())) { run.dispose(); rides.delete(key); previewMidi(key, undefined); }
}
/** One desk mount owns all listeners, and releases every note on exit or focus loss. */
export function mountPerformance() {
  active = true; refreshInputs(); if (access) access.onstatechange = refreshInputs;
  const offStop = onAudioStop(() => { if (!preparing) { finishRecord(); releaseAll(); } });
  const offAudio = useAudio.subscribe((s, old) => { if (s.status === "ready" && old.status !== "ready") noteRepeat(usePerformance.getState().repeat); });
  const offArm = useLive.subscribe((s, old) => { if (old.armed !== null && s.armed !== old.armed) { finishRecord(); releaseAll(); } });
  const offSong = synthStore.subscribe((s, old) => {
    if (s.song.id === old.song.id && s.song.channels.some((c) => c.id === take?.channel)) return;
    if (take && (s.song.id !== old.song.id || !s.song.channels.some((c) => c.id === take?.channel))) { take = undefined; finishRecord(); releaseAll(); error("Recording ended because the song or armed track changed."); }
    if (s.song.id !== old.song.id) { clearTimeout(tapRest); taps.length = 0; for (const run of rides.values()) { run.ride.cancel(); run.dispose(); } rides.clear(); useMidiLearn.setState({ previews: {}, learning: undefined }); }
  });
  const offLearn = useMidiLearn.subscribe((s, old) => {
    if (s.mappings === old.mappings) return;
    for (const [key, run] of rides) if (!s.mappings.some((m) => mappingKey(m.address, m.param) === key)) { run.ride.cancel(); run.dispose(); rides.delete(key); previewMidi(key, undefined); }
  });
  tickTimer = setInterval(tick, 25);
  const blur = () => releaseAll();
  const hidden = () => { if (document.hidden) { finishRecord(); releaseAll(); } };
  window.addEventListener("blur", blur); document.addEventListener("visibilitychange", hidden);
  return () => {
    finishRecord(); releaseAll(); active = false; offStop(); offAudio(); offArm(); offSong(); offLearn(); clearInterval(tickTimer); clearTimeout(tapRest); taps.length = 0;
    noteRepeat("off"); usePerformance.setState({ keys: false });
    if (access) { access.onstatechange = null; for (const input of access.inputs.values()) input.onmidimessage = null; }
    for (const run of rides.values()) { run.ride.cancel(); run.dispose(); } rides.clear(); useMidiLearn.setState({ previews: {}, learning: undefined });
    window.removeEventListener("blur", blur); document.removeEventListener("visibilitychange", hidden);
  };
}

director.registerState("midi", () => {
  const s = usePerformance.getState();
  return { inputs: s.inputs, input: s.input, channel: s.channel, keys: s.keys, octave: s.octave, recording: s.recording, countdown: s.countdown, notes: takeReport?.notes ?? 0, problem: s.problem };
});
