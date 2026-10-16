import { director, useDirector } from "../../debug/director.ts";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const clock = vi.hoisted(() => ({ seconds: 0, beat: 0, stops: new Set<() => void>(), oracle: vi.fn() }));
const voiceInput = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(async () => ({ pcm: new Float32Array(0), sampleRate: 16000, originBeat: 0 })), cancel: vi.fn(), signal: undefined as AbortSignal | undefined }));
vi.mock("./voice.ts", () => ({ openVoice: vi.fn(async (_context: unknown, _clock: unknown, _bpm: number, signal: AbortSignal) => { voiceInput.signal = signal; return voiceInput; }) }));
vi.mock("../../pages/Synth/audio.ts", async () => {
  const { create } = await import("zustand");
  const useAudio = create(() => ({ status: "off", playing: false }));
  const useLive = create(() => ({ armed: null as string | null, wanted: "bass" as string | null }));
  return {
    useAudio, useLive, audioClock: () => clock.seconds, playbackBeat: () => clock.beat, positionBeat: () => clock.beat,
    masterAnalysisSource: () => ({ context: { currentTime: clock.seconds } }),
    play: vi.fn(() => useAudio.setState({ playing: true })), pause: vi.fn(() => { for (const f of clock.stops) f(); useAudio.setState({ playing: false }); }),
    // Like the real engine: off -> starting -> ready (a Voice take that starts the engine must survive "starting").
    startAudio: vi.fn(async () => { if (useAudio.getState().status !== "ready") useAudio.setState({ status: "starting" }); await Promise.resolve(); useAudio.setState({ status: "ready" }); return true; }),
    syncArm: vi.fn(async () => { useLive.setState({ armed: useLive.getState().wanted }); return true; }),
    wantArm: vi.fn((channel: string) => useLive.setState({ wanted: channel })), releaseArm: vi.fn(() => useLive.setState({ wanted: null, armed: null })),
    pressNote: vi.fn(async () => true), releaseNote: vi.fn(), liveParam: vi.fn(), noteRepeat: vi.fn(), metronomeClick: vi.fn(), silenceMetronome: vi.fn(),
    setTouched: vi.fn(), holdParam: vi.fn(), appliedValue: vi.fn(async () => undefined), watchSpectrum: vi.fn(), watchInsertSpectrum: vi.fn(), watchMasterSpectrum: vi.fn(), watchVoice: vi.fn(),
    onAudioStop: (fn: () => void) => { clock.stops.add(fn); return () => clock.stops.delete(fn); },
  };
});
vi.mock("../../pages/Synth/session.ts", () => ({ session: { controllerParam: vi.fn(), controllerHold: vi.fn(), controllerMidi: vi.fn(), controllerSource: vi.fn(), controllerSourceHold: vi.fn(), oracle: clock.oracle } }));
vi.mock("../midi/setup.ts", async (original) => ({ ...await original<typeof import("../midi/setup.ts")>(), loadSetup: vi.fn() }));
vi.mock("../workspace.ts", () => ({ workspaceStore: { getState: () => ({ open: vi.fn(() => "take-window"), selection: {}, windows: [], keymap: {}, reconcile: vi.fn(), setSelection: vi.fn() }), subscribe: () => () => {}, setState: vi.fn() }, useWorkspace: vi.fn() }));
import { MidiSection } from "./MidiSection.tsx";
import { answerVoiceKey, armTrack, configure, connectMidi, learnedCC, midiMessage, mountPerformance, performanceKey, tap, toggleRecord, usePerformance, DEFAULT_SETTINGS } from "./controller.ts";
import { openVoice } from "./voice.ts";
import { RecordControl } from "./RecordControl.tsx";
import { metronomeClick, noteRepeat, pressNote, releaseNote, useAudio, useLive } from "../../pages/Synth/audio.ts";
import { synthStore, createSynthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { learnMidi, useMidiLearn } from "../../pages/Synth/midilearn.ts";
import { headNode } from "../../pages/Synth/params.ts";
import { memoryFor } from "../editors/memory.ts";
import { useMidiSetup, emptySetup } from "../midi/setup.ts";
import { armMidi } from "../../pages/Synth/midilearn.ts";
import { session } from "../../pages/Synth/session.ts";
import { COMMANDS } from "../registry.ts";
import { applyCommands } from "@creation-studio/synth";
import { addOracleTrackCommands } from "../../pages/Synth/addtrack.ts";
const resetSong = (song = psyTemplate()) => synthStore.setState(Object.fromEntries(Object.entries(createSynthStore(song).getState()).filter(([, value]) => typeof value !== "function")));
let unmount: () => void;
beforeEach(() => {
  director.clear(); vi.useFakeTimers(); vi.clearAllMocks(); clock.seconds = 0; clock.beat = 0;
  vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal("document", { addEventListener: vi.fn(), removeEventListener: vi.fn(), hidden: false });
  resetSong(); synthStore.setState({ sync: "server" });
  useAudio.setState({ status: "off", playing: false }); useLive.setState({ armed: null, wanted: "bass" });
  usePerformance.setState({ ...DEFAULT_SETTINGS, recording: "off", countdown: 0, problem: "", inputs: [], keyOffer: undefined });
  useMidiSetup.setState({ setup: emptySetup(), ready: true });
  useMidiLearn.setState({ mappings: [], previews: {}, learning: undefined });
  unmount = mountPerformance();
});
afterEach(() => {
  unmount(); director.clear();
  try { expect(vi.getTimerCount()).toBe(0); expect(clock.stops.size).toBe(0); }
  finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});
const key = (key: string, code = key, repeat = false) => ({ key, code, repeat, ctrlKey: false, metaKey: false, altKey: false, preventDefault: vi.fn() });
describe("desk performance flow", () => {
  it("has Record R, Keys K in View and Tap T, and renders choices without native selects", () => {
    expect(COMMANDS.find((c) => c.id === "transport.record")?.keys).toBe("R");
    expect(COMMANDS.find((c) => c.id === "view.keys")).toMatchObject({ keys: "K", menu: "View" });
    expect(COMMANDS.find((c) => c.id === "transport.tap")?.keys).toBe("T");
    const html = renderToStaticMarkup(<MidiSection />); expect(html).not.toContain("<select"); expect(html).toContain("MIDI input"); expect(html).toContain("Count-in");
  });
  it("takes only the note keys and Z/X while Keys is on (R, C and Ctrl shortcuts stay desk commands), leaves Space alone, suppresses repeats and releases the original pitch after octave shifts", () => {
    configure({ keys: true });
    expect(performanceKey(key("a"), true)).toBe(true); expect(pressNote).toHaveBeenCalledWith("bass", 48, 100, false, expect.any(String), false);
    performanceKey(key("a", "a", true), true); expect(pressNote).toHaveBeenCalledTimes(1);
    performanceKey(key("x"), true); expect(usePerformance.getState().octave).toBe(5);
    performanceKey(key("a"), false); expect(releaseNote).toHaveBeenLastCalledWith("bass", 48);
    expect(performanceKey(key(" "), true)).toBe(false); expect(performanceKey(key("c"), true)).toBe(false); expect(performanceKey(key("r"), true)).toBe(false);
    expect(performanceKey({ ...key("z"), ctrlKey: true }, true)).toBe(false);
    performanceKey(key("Escape"), true); expect(usePerformance.getState().keys).toBe(false);
  });
  it("can arm a track directly in Project without an open piano roll", async () => {
    useLive.setState({ wanted: null }); await armTrack("bass"); expect(useLive.getState().armed).toBe("bass");
    configure({ keys: true }); performanceKey(key("a"), true); expect(pressNote).toHaveBeenCalledWith("bass", 48, 100, false, expect.any(String), false);
    await armTrack(""); expect(useLive.getState().armed).toBeNull(); expect(releaseNote).toHaveBeenCalledWith("bass", 48);
  });
  it("filters MIDI devices and channels and keeps one gate for overlapping input sources", () => {
    useLive.setState({ armed: "bass" }); configure({ input: "usb", channel: "2" });
    midiMessage("other", [0x92, 60, 100]); midiMessage("usb", [0x91, 60, 100]); expect(pressNote).not.toHaveBeenCalled();
    midiMessage("usb", [0x92, 60, 100]); expect(pressNote).toHaveBeenCalledOnce();
    configure({ input: "all", channel: "all" }); vi.clearAllMocks();
    midiMessage("one", [0x90, 60, 100]); midiMessage("two", [0x90, 60, 80]); expect(pressNote).toHaveBeenCalledOnce();
    midiMessage("one", [0x80, 60, 0]); expect(releaseNote).not.toHaveBeenCalled();
    midiMessage("two", [0x80, 60, 0]); expect(releaseNote).toHaveBeenCalledExactlyOnceWith("bass", 60);
  });
  it("routes an armed Oracle channel's note on and off through the session, never pressNote", () => {
    const song = psyTemplate(); resetSong(applyCommands(song, addOracleTrackCommands(song)).song);
    useLive.setState({ armed: "oracle1", wanted: "oracle1" });
    midiMessage("oracle-keys", [0x90, 64, 111]);
    expect(clock.oracle).toHaveBeenCalledWith({ oracle: "oracle1", kind: "key", note: 64, on: true, velocity: 111 });
    expect(pressNote).not.toHaveBeenCalled();
    midiMessage("oracle-keys", [0x80, 64, 0]);
    expect(clock.oracle).toHaveBeenLastCalledWith({ oracle: "oracle1", kind: "key", note: 64, on: false });
    expect(releaseNote).not.toHaveBeenCalled();
  });
  it("starts from cold audio, counts one bar before recording and writes one envelope only on Stop", async () => {
    await toggleRecord(); expect(usePerformance.getState().recording).toBe("count-in"); expect(synthStore.getState().undoStack).toHaveLength(0);
    vi.advanceTimersByTime(25); expect(metronomeClick).toHaveBeenCalledOnce();
    clock.seconds = 1; vi.advanceTimersByTime(25); expect(usePerformance.getState().recording).toBe("count-in");
    clock.seconds = 0.05 + 240 / 145; vi.advanceTimersByTime(25); expect(usePerformance.getState().recording).toBe("recording");
    clock.beat = 0.1; midiMessage("usb", [0x90, 48, 110]); clock.beat = 0.45; midiMessage("usb", [0x80, 48, 0]);
    expect(synthStore.getState().undoStack).toHaveLength(0);
    for (const f of clock.stops) f(); expect(synthStore.getState().undoStack).toHaveLength(1);
    expect(synthStore.getState().pending).toHaveLength(1); expect(usePerformance.getState().recording).toBe("off");
    expect(memoryFor(synthStore.getState().song, { id: "take-window", ref: { kind: "pattern", id: "roll" } }).roll.getState()).toMatchObject({ pattern: "roll", channel: "bass", block: "b1", view: undefined });
  });
  it("writes a new pattern and block with the take in one undo and cancels count-in without edits", async () => {
    const song = psyTemplate(); song.patterns = []; song.lanes = []; resetSong(song);
    configure({ countIn: 0 }); await toggleRecord(); midiMessage("usb", [0x90, 60, 100]); clock.beat = 0.4;
    await toggleRecord(); expect(synthStore.getState().undoStack).toHaveLength(1); expect(synthStore.getState().song.patterns).toHaveLength(1);
    synthStore.getState().undo(); expect(synthStore.getState().song.patterns).toHaveLength(0); expect(synthStore.getState().song.lanes).toHaveLength(0);
    configure({ countIn: 2 }); await toggleRecord(); await toggleRecord(); expect(usePerformance.getState().recording).toBe("off");
    expect(synthStore.getState().undoStack).toHaveLength(0);
  });
  it("Voice forces one bar, then mutes even an enabled metronome, and writes one take with a key offer", async () => {
    const song = psyTemplate(); delete song.key;
    if (song.patterns[0]!.kind === "midi") song.patterns[0]!.notes.bass = [];
    resetSong(song); synthStore.setState({ sync: "server" });
    voiceInput.stop.mockResolvedValue({ pcm: Float32Array.from({ length: 16000 }, (_, i) => i >= 4000 && i < 12000 ? 0.3 * Math.sin(2 * Math.PI * 440 * i / 16000) : 0), sampleRate: 16000, originBeat: 0 });
    configure({ source: "voice", countIn: 0, metro: true, repeat: "1/16" });
    expect(renderToStaticMarkup(<RecordControl enabled />)).toContain("Record source");
    await toggleRecord(); expect(openVoice).toHaveBeenCalledOnce(); expect(usePerformance.getState().recording).toBe("count-in");
    clock.seconds = 0.05 + 240 / 145; vi.advanceTimersByTime(25);
    expect(voiceInput.start).toHaveBeenCalledOnce(); expect(usePerformance.getState().recording).toBe("recording");
    vi.mocked(metronomeClick).mockClear(); clock.beat = 1; vi.advanceTimersByTime(25); expect(metronomeClick).not.toHaveBeenCalled();
    midiMessage("usb", [0x90, 80, 100]); midiMessage("usb", [0x80, 80, 0]);
    configure({ repeat: "1/32" });
    await toggleRecord(); await Promise.resolve(); await Promise.resolve();
    expect(voiceInput.stop).toHaveBeenCalledOnce(); expect(usePerformance.getState().recording).toBe("off");
    expect(synthStore.getState().undoStack).toHaveLength(1); expect(synthStore.getState().undoStack[0]!.label).toBe("Record notes");
    expect(synthStore.getState().song.patterns[0]).toMatchObject({ notes: { bass: [{ pitch: 69 }] } });
    expect(usePerformance.getState().keyOffer).toBeDefined(); expect(synthStore.getState().song.key).toBeUndefined();
    answerVoiceKey(false); expect(usePerformance.getState().keyOffer).toBeUndefined(); expect(synthStore.getState().undoStack).toHaveLength(1);
  });
  it("cancels Voice count-in and releases its mic when the song switches or audio tears down", async () => {
    configure({ source: "voice" }); await toggleRecord();
    const cancelled = voiceInput.signal; await toggleRecord(); expect(cancelled?.aborted).toBe(true);
    expect(synthStore.getState().undoStack).toHaveLength(0);
    await toggleRecord(); const switched = voiceInput.signal;
    resetSong({ ...psyTemplate(), id: "another-song" }); expect(switched?.aborted).toBe(true); expect(usePerformance.getState().recording).toBe("off");
    await toggleRecord(); const teardown = voiceInput.signal;
    useAudio.setState({ status: "off" }); expect(teardown?.aborted).toBe(true); expect(usePerformance.getState().recording).toBe("off");
    expect(synthStore.getState().undoStack).toHaveLength(0);
  });
  it("keeps Voice armed through the engine's initial track handover", async () => {
    useLive.setState({ armed: "kick", wanted: "bass" }); configure({ source: "voice" });
    await toggleRecord(); expect(usePerformance.getState().recording).toBe("count-in"); expect(voiceInput.signal?.aborted).toBe(false);
    await toggleRecord(); expect(voiceInput.signal?.aborted).toBe(true);
  });
  it("surfaces mic refusal with no count-in and no song edit", async () => {
    configure({ source: "voice" }); vi.mocked(openVoice).mockRejectedValueOnce(new Error("Microphone denied"));
    await toggleRecord(); expect(usePerformance.getState().recording).toBe("off"); expect(usePerformance.getState().problem).toContain("Microphone denied");
    expect(synthStore.getState().undoStack).toHaveLength(0);
  });
  it("learns then moves a closed-face parameter live, committing after 400 ms of rest", async () => {
    const ch = synthStore.getState().song.channels.find((c) => c.id === "bass")!, node = headNode(ch)!;
    learnMidi({ owner: { kind: "channel", id: "bass" }, patch: "instrument", node: node.id }, "cutoff");
    learnedCC(0, 74, 0); learnedCC(0, 74, 80, performance.now());
    expect(synthStore.getState().song.midi.controls[0]).toMatchObject({ device: "MIDI", channel: 0, cc: 74 });
    expect(synthStore.getState().undoStack).toHaveLength(1);
    // Cross the current cutoff to pick it up before the hardware controls it.
    learnedCC(0, 74, 0, performance.now());
    vi.advanceTimersByTime(399); expect(synthStore.getState().undoStack).toHaveLength(1);
    vi.advanceTimersByTime(26); expect(synthStore.getState().undoStack).toHaveLength(2);
    expect(Object.keys(useMidiLearn.getState().previews)).toHaveLength(0);
    await Promise.resolve();
    const cc = useDirector.getState().journeys.filter((j) => j.kind === "cc");
    expect(cc).toHaveLength(2); expect(cc[1]!.stages.map((s) => s.name)).toEqual(["input", "learn", "gesture", "commit"]);
  });
  it("reports an unlearned CC and built-in mod wheel and bend routes", () => {
    midiMessage("usb", [0xb0, 74, 90]); midiMessage("usb", [0xb0, 1, 80]); midiMessage("usb", [0xe0, 0, 64]);
    const cc = useDirector.getState().journeys.filter((j) => j.kind === "cc");
    expect(cc).toHaveLength(3);
    for (const j of cc) expect(j.stages.map((s) => s.name)).toEqual(["input", "learn", "gesture", "commit"]);
    expect(cc[0]!.stages[1]!.detail).toBe("not learned");
    expect(cc[1]!.stages[1]!.detail).toContain("mod_wheel"); expect(cc[2]!.stages[1]!.detail).toContain("bend");
  });
  it("sets repeat through transport and commits tap tempo once after the last tap", () => {
    configure({ repeat: "1/32t" }); expect(noteRepeat).toHaveBeenLastCalledWith("1/32t");
    tap(0); tap(500); tap(1000); vi.advanceTimersByTime(799); expect(synthStore.getState().undoStack).toHaveLength(0);
    vi.advanceTimersByTime(1); expect(synthStore.getState().song.tempo[0]!.bpm).toBe(120); expect(synthStore.getState().undoStack).toHaveLength(1);
  });
  it("records several hardware destinations in one automation envelope", async () => {
    armMidi({ kind: "strip", owner: "bass", param: "pan" }); learnedCC(0, 10, 64, 0, "Box");
    armMidi({ kind: "strip", owner: "bass", param: "volDb" }); learnedCC(0, 11, 100, 0, "Box");
    const links = synthStore.getState().song.midi.links;
    synthStore.getState().edit("Disable pickup for recording fixture", links.map((l) => ({ op: "update", coll: "midi/links", id: l.id, patch: { pickup: false } })));
    const before = synthStore.getState().undoStack.length;
    configure({ countIn: 0 }); await toggleRecord();
    clock.beat = 1; learnedCC(0, 10, 20, 0, "Box"); learnedCC(0, 11, 80, 0, "Box");
    clock.beat = 2; learnedCC(0, 10, 100, 100, "Box"); learnedCC(0, 11, 105, 100, "Box");
    clock.beat = 3; await toggleRecord();
    expect(synthStore.getState().undoStack).toHaveLength(before + 1);
    expect(synthStore.getState().undoStack.at(-1)?.label).toBe("Record controller moves");
    expect(synthStore.getState().song.shapes).toHaveLength(2);
  });
  it("re-arms pickup after a mouse edit during an unfinished hardware gesture", () => {
    armMidi({ kind: "strip", owner: "bass", param: "pan" }); learnedCC(0, 10, 0, 0, "Box");
    learnedCC(0, 10, 64, 0, "Box"); learnedCC(0, 10, 80, 100, "Box");
    synthStore.getState().edit("Mouse pan", [{ op: "update", coll: "channels", id: "bass", patch: { pan: -0.8 } }]);
    learnedCC(0, 10, 81, 200, "Box");
    vi.advanceTimersByTime(600);
    expect(synthStore.getState().song.channels.find((c) => c.id === "bass")!.pan).toBe(-0.8);
    expect(synthStore.getState().undoStack).toHaveLength(2);
  });
  it("holds and releases incoming automation while a hardware mixer gesture moves", () => {
    armMidi({ kind: "strip", owner: "bass", param: "pan" }); learnedCC(0, 10, 64, 0, "Box");
    const link = synthStore.getState().song.midi.links[0]!;
    synthStore.getState().edit("No pickup", [{ op: "update", coll: "midi/links", id: link.id, patch: { pickup: false } }]);
    learnedCC(0, 10, 100, performance.now(), "Box");
    expect(session.controllerHold).toHaveBeenCalledWith("bass/strip", "pan", true);
    vi.advanceTimersByTime(450);
    expect(session.controllerHold).toHaveBeenCalledWith("bass/strip", "pan", false);
  });
  it("steps a relative encoder from a mouse edit made during a hardware gesture", () => {
    armMidi({ kind: "strip", owner: "bass", param: "pan" }); learnedCC(0, 10, 1, 0, "Box");
    const control = synthStore.getState().song.midi.controls[0]!;
    synthStore.getState().edit("Relative encoder", [{ op: "update", coll: "midi/controls", id: control.id, patch: { encoder: "relative-twos" } }]);
    learnedCC(0, 10, 1, performance.now(), "Box");
    synthStore.getState().edit("Mouse pan", [{ op: "update", coll: "channels", id: "bass", patch: { pan: -0.8 } }]);
    learnedCC(0, 10, 1, performance.now(), "Box");
    vi.advanceTimersByTime(450);
    expect(synthStore.getState().song.channels.find((c) => c.id === "bass")!.pan).toBeCloseTo(-0.8 + 2 / 127, 2);
  });
  it("cancels learned control recording when the song changes", async () => {
    armMidi({ kind: "strip", owner: "bass", param: "pan" }); learnedCC(0, 10, 64, 0, "Box");
    const link = synthStore.getState().song.midi.links[0]!;
    synthStore.getState().edit("No pickup", [{ op: "update", coll: "midi/links", id: link.id, patch: { pickup: false } }]);
    configure({ countIn: 0 }); await toggleRecord(); clock.beat = 1; learnedCC(0, 10, 20, 0, "Box");
    const next = psyTemplate(); next.id = "another-song"; resetSong(next);
    expect(synthStore.getState().song.shapes).toHaveLength(0); expect(usePerformance.getState().recording).toBe("off");
    vi.advanceTimersByTime(500); expect(synthStore.getState().song.shapes).toHaveLength(0);
  });
  it("learns modulation as a MIDI cable and sends live values and a quiet resting value", () => {
    const ch = synthStore.getState().song.channels.find((c) => c.id === "bass")!, node = headNode(ch)!;
    learnMidi({ owner: { kind: "channel", id: "bass" }, patch: "instrument", node: node.id }, "cutoff", "modulate");
    learnedCC(0, 74, 1, 0, "Sliders");
    const control = synthStore.getState().song.midi.controls[0]!;
    expect(synthStore.getState().song.connections.at(-1)?.source).toEqual({ kind: "midi", ref: control.id });
    learnedCC(0, 74, 90, performance.now(), "Sliders"); expect(session.controllerMidi).toHaveBeenCalledWith({ [control.id]: 90 / 127 });
    vi.advanceTimersByTime(450); expect(synthStore.getState().song.midi.controls[0]?.value).toBe(90 / 127);
    expect(synthStore.getState().undoStack).toHaveLength(1);
  });
  it("reports unavailable Web MIDI in words and never requests permission on mount", async () => {
    const request = vi.fn(async () => { throw new Error("Denied"); }); vi.stubGlobal("navigator", { requestMIDIAccess: request });
    expect(request).not.toHaveBeenCalled(); await connectMidi(); expect(usePerformance.getState().midi).toContain("Denied");
    vi.stubGlobal("navigator", {}); await connectMidi(); expect(usePerformance.getState().midi).toContain("unavailable");
  });
  it("uses fake MIDIAccess inputs, names duplicate ports and keeps controls active when a note input is selected", async () => {
    const input = (id: string, name: string) => ({ id, name, state: "connected", onmidimessage: null as ((e: { data: number[] }) => void) | null });
    const keys = input("keys", "Launchkey"), a = input("a", "Box"), b = input("b", "Box");
    const access = { inputs: new Map([[keys.id, keys], [a.id, a], [b.id, b]]), onstatechange: null as (() => void) | null };
    vi.stubGlobal("navigator", { requestMIDIAccess: vi.fn(async () => access) });
    await connectMidi(); expect(usePerformance.getState().inputs.map((i) => i.name)).toEqual(["Box (1)", "Box (2)", "Launchkey"]);
    configure({ input: "keys", channel: "2" });
    armMidi({ kind: "strip", owner: "bass", param: "pan" }); a.onmidimessage!({ data: [0xb0, 74, 64] });
    armMidi({ kind: "strip", owner: "kick", param: "pan" }); b.onmidimessage!({ data: [0xb0, 74, 64] });
    const links = synthStore.getState().song.midi.links;
    synthStore.getState().edit("No pickup", links.map((l) => ({ op: "update", coll: "midi/links", id: l.id, patch: { pickup: false } })));
    a.onmidimessage!({ data: [0xb0, 74, 127] }); b.onmidimessage!({ data: [0xb0, 74, 0] });
    vi.advanceTimersByTime(450);
    expect(synthStore.getState().song.channels.find((c) => c.id === "bass")?.pan).toBe(1);
    expect(synthStore.getState().song.channels.find((c) => c.id === "kick")?.pan).toBe(-1);
    expect(synthStore.getState().song.midi.controls.map((c) => c.device)).toEqual(["Box (1)", "Box (2)"]);
    access.inputs.delete(b.id); access.onstatechange!();
    expect(b.onmidimessage).toBeNull();
    expect(usePerformance.getState().inputs.find((i) => i.id === a.id)?.name).toBe("Box (1)");
    a.onmidimessage!({ data: [0xb0, 74, 64] }); vi.advanceTimersByTime(450);
    expect(synthStore.getState().song.channels.find((c) => c.id === "bass")?.pan).toBeCloseTo(1 / 127);
    useMidiSetup.setState({ setup: { ...emptySetup(), devices: [{ name: "Box (1)", displayName: "Sliders", role: "controls" }] } });
    configure({ input: "all", channel: "all" }); vi.mocked(pressNote).mockClear();
    a.onmidimessage!({ data: [0x90, 60, 100] }); expect(pressNote).not.toHaveBeenCalled();
    keys.onmidimessage!({ data: [0x90, 60, 100] }); expect(pressNote).toHaveBeenCalledOnce();
    keys.state = "disconnected"; access.onstatechange!(); expect(keys.onmidimessage).toBeNull();
    expect(releaseNote).toHaveBeenCalledWith("bass", 60);
    unmount();
    expect(access.onstatechange).toBeNull();
    for (const input of access.inputs.values()) expect(input.onmidimessage).toBeNull();
    unmount = () => {};
  });

});

describe("the track to arm when none is picked", () => {
  it("prefers the focused window's track, then any open window's, then the first instrument track", async () => {
    const { trackToArm } = await import("./controller.ts");
    const { Song } = await import("@creation-studio/synth");
    const { psyTemplate } = await import("../../pages/Synth/template.ts");
    const song = Song.parse(psyTemplate());
    const w = (id: string, ref: unknown, z: number) => ({ id, type: "roll", ref, x: 0, y: 0, w: 100, h: 100, z, minimised: false }) as never;
    expect(trackToArm(song, [w("a", { kind: "channel", id: "bass" }, 1), w("b", { kind: "channel", id: "kick" }, 2)], "a")).toBe("bass");
    expect(trackToArm(song, [w("a", { kind: "song" }, 1), w("b", { kind: "channel", id: "kick" }, 2)], "a")).toBe("kick");
    expect(trackToArm(song, [], undefined)).toBe(song.channels.find((c) => c.kind === "instrument")!.id);
  });
});
