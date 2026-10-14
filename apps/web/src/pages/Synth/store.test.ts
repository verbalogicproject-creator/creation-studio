import { validateSong, type Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { dbTaper, dragEnd, dragMove, dragStart, type Tap } from "./controls/logic.ts";
import { VOLUME_DB, effectiveMute, paramValue, rackTargets, targetId } from "./params.ts";
import { LOG_LIMIT, commitEdit, createSynthStore, initialEditor, redoStep, saveBadge, undoStep } from "./store.ts";
import { BASS_DB, PSY_BASS_PARAMS, psyTemplate } from "./template.ts";

const FIXED = "2026-09-29T12:00:00.000Z";
const fresh = () => {
  let n = 0, t = 1_000;
  return createSynthStore(psyTemplate(() => FIXED), { uid: () => `test-key-${++n}`, now: () => (t += 10) });
};
/** A song with the parts a comparison should ignore (revision, timestamp) removed. */
const body = (song: Song) => {
  const { revision, updated, ...rest } = song;
  void revision;
  void updated;
  return rest;
};
const bass = (song: Song) => song.channels.find((c) => c.id === "bass")!;
const tap = (t: number, x = 0, y = 0): Tap => ({ t, x, y });

describe("the template", () => {
  it("is a valid psy song: a kick, a ducked rolling bass, the Lite effects (reverb and delay returns, a limiter on the master), 145 BPM, a 16-bar loop", () => {
    const song = psyTemplate(() => FIXED);
    expect(validateSong(song).problems.filter((p) => p.severity === "error")).toEqual([]);
    expect(song.channels.map((c) => c.id)).toEqual(["kick", "bass", "drums"]);
    expect(song.tempo).toEqual([{ beat: 0, bpm: 145 }]);
    expect(song.loop).toEqual({ enabled: true, start: 0, end: 64 });
    expect(song.master.inserts.nodes[0]!.module.id).toBe("limiter");
    expect(song.buses.map((b) => b.id)).toEqual(["verb", "delay"]);
    expect(bass(song).duckFrom?.channel).toBe("kick");
    expect(song.revision).toBe(0);
  });
});

describe("a fader gesture", () => {
  it("is many live values in the drag and ONE command, one undo step and one log line when it ends", () => {
    const store = fresh();
    const taper = dbTaper();
    let d = dragStart(bass(store.getState().song).volDb, VOLUME_DB, taper, tap(0, 100, 400));
    let live = 0;
    for (let i = 0; i < 60; i++) {
      d = dragMove(d, 1, VOLUME_DB, taper, { travel: 194 }); // 60 moves toward +6
      live++;
    }
    expect(live).toBe(60);
    // Nothing was committed while dragging.
    expect(store.getState().undoStack).toHaveLength(0);
    expect(store.getState().song.revision).toBe(0);

    const end = dragEnd(d, tap(900, 100, 340), undefined, VOLUME_DB);
    expect(end.kind).toBe("commit");
    if (end.kind !== "commit") return;
    expect(store.getState().setChannelVolume("bass", end.value)).toBe(true);

    const s = store.getState();
    expect(bass(s.song).volDb).toBe(end.value);
    expect(end.value).toBeGreaterThan(-3);
    expect(s.undoStack).toHaveLength(1);
    expect(s.redoStack).toHaveLength(0);
    expect(s.song.revision).toBe(1);
    expect(s.log).toHaveLength(1);
    expect(s.log[0]).toMatchObject({ label: "Bass volume", changes: 1, source: "ui", revision: 1 });
  });

  it("clamps to the fader's range and ignores a value that isn't a change", () => {
    const store = fresh();
    expect(store.getState().setChannelVolume("bass", BASS_DB)).toBe(false);
    expect(store.getState().song.revision).toBe(0);
    expect(store.getState().setChannelVolume("bass", 40)).toBe(true);
    expect(bass(store.getState().song).volDb).toBe(6);
    expect(store.getState().setChannelVolume("bass", -400)).toBe(true);
    expect(bass(store.getState().song).volDb).toBe(-96);
  });
});

describe("undo and redo", () => {
  it("undo restores the exact previous song; redo puts the edit back", () => {
    const store = fresh();
    const before = store.getState().song;
    store.getState().setChannelVolume("bass", -9);
    const edited = store.getState().song;
    expect(body(edited)).not.toEqual(body(before));

    expect(store.getState().undo()).toBe(true);
    expect(body(store.getState().song)).toEqual(body(before));
    expect(bass(store.getState().song).volDb).toBe(BASS_DB);
    expect(store.getState().undoStack).toHaveLength(0);
    expect(store.getState().redoStack).toHaveLength(1);

    expect(store.getState().redo()).toBe(true);
    expect(body(store.getState().song)).toEqual(body(edited));
    expect(bass(store.getState().song).volDb).toBe(-9);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(store.getState().redoStack).toHaveLength(0);
  });

  it("goes back through several edits in order, and a new edit clears the redo stack", () => {
    const store = fresh();
    const s0 = store.getState().song;
    store.getState().setChannelVolume("bass", -12);
    const s1 = store.getState().song;
    store.getState().setChannelMute("kick", true);
    store.getState().setInstrumentParam("bass", "cutoff", 1200);
    expect(store.getState().undoStack).toHaveLength(3);

    store.getState().undo();
    store.getState().undo();
    expect(body(store.getState().song)).toEqual(body(s1));
    store.getState().undo();
    expect(body(store.getState().song)).toEqual(body(s0));
    expect(store.getState().undo()).toBe(false); // nothing left

    store.getState().redo();
    expect(store.getState().redoStack).toHaveLength(2);
    store.getState().setChannelPan("bass", 0.25);
    expect(store.getState().redoStack).toHaveLength(0);
    expect(store.getState().redo()).toBe(false);
  });

  it("the revision only goes forward: an edit, an undo and a redo are three revisions", () => {
    const store = fresh();
    const revisions = [store.getState().song.revision];
    store.getState().setChannelVolume("bass", -12);
    revisions.push(store.getState().song.revision);
    store.getState().undo();
    revisions.push(store.getState().song.revision);
    store.getState().redo();
    revisions.push(store.getState().song.revision);
    expect(revisions).toEqual([0, 1, 2, 3]);
  });

  it("undo also restores a value that had no entry before (the instrument parameter)", () => {
    const store = fresh();
    const before = store.getState().song;
    store.getState().setInstrumentParam("kick", "tune", 52);
    expect(paramValue(store.getState().song, { kind: "instrument", channel: "kick", param: "tune" })).toBe(52);
    store.getState().undo();
    expect(body(store.getState().song)).toEqual(body(before));
    expect(paramValue(store.getState().song, { kind: "instrument", channel: "kick", param: "tune" })).toBeUndefined();
  });

  it("the pure transitions behave the same without a store", () => {
    let n = 0;
    const env = { uid: () => `pure-key-${++n}`, now: () => 5 };
    let s = initialEditor(psyTemplate(() => FIXED));
    s = commitEdit(s, { label: "Loop off", commands: [{ op: "set", field: "loop", value: { enabled: false, start: 0, end: 64 } }] }, env);
    expect(s.song.loop.enabled).toBe(false);
    s = undoStep(s, env);
    expect(s.song.loop.enabled).toBe(true);
    s = redoStep(s, env);
    expect(s.song.loop.enabled).toBe(false);
  });
});

describe("the command log", () => {
  it("records label, change count, source and revision for every edit, undo and redo", () => {
    const store = fresh();
    store.getState().setChannelVolume("bass", -12);
    store.getState().setChannelMute("kick", true);
    store.getState().undo();
    store.getState().redo();
    const log = store.getState().log;
    expect(log.map((l) => [l.source, l.label, l.changes, l.revision])).toEqual([
      ["ui", "Bass volume", 1, 1],
      ["ui", "Kick mute", 1, 2],
      ["undo", "Undo: Kick mute", 1, 3],
      ["redo", "Redo: Kick mute", 1, 4],
    ]);
    expect(log.map((l) => l.seq)).toEqual([1, 2, 3, 4]);
    expect(new Set(log.map((l) => l.key)).size).toBe(4);
    expect(log.every((l) => l.at > 1000)).toBe(true);
  });

  it("counts the primitive changes inside a batch", () => {
    const store = fresh();
    store.getState().edit("Balance", [
      { op: "update", coll: "channels", id: "kick", patch: { volDb: -1 } },
      { op: "update", coll: "channels", id: "bass", patch: { volDb: -4 } },
    ]);
    expect(store.getState().log.at(-1)).toMatchObject({ label: "Balance", changes: 2 });
    expect(store.getState().undoStack).toHaveLength(1); // one batch, one undo step
    store.getState().undo();
    expect(bass(store.getState().song).volDb).toBe(BASS_DB);
  });

  it("keeps the last 50", () => {
    const store = fresh();
    for (let i = 0; i < LOG_LIMIT + 12; i++) store.getState().setChannelVolume("bass", i % 2 === 0 ? -20 : -10);
    const log = store.getState().log;
    expect(log).toHaveLength(LOG_LIMIT);
    expect(log.at(-1)!.revision).toBe(LOG_LIMIT + 12);
    expect(log[0]!.revision).toBe(13);
  });
});

describe("mute, solo, pan and the instrument edit validate", () => {
  it("mute and solo are edits to the song, so they undo", () => {
    const store = fresh();
    store.getState().setChannelMute("kick", true);
    expect(store.getState().song.channels[0]!.mute).toBe(true);
    store.getState().setChannelSolo("bass", true);
    expect(bass(store.getState().song).solo).toBe(true);
    expect(validateSong(store.getState().song).problems.filter((p) => p.severity === "error")).toEqual([]);
    store.getState().undo();
    expect(bass(store.getState().song).solo).toBe(false);
    store.getState().undo();
    expect(store.getState().song.channels[0]!.mute).toBe(false);
  });

  it("solo silences the other channels in what the engine plays", () => {
    const store = fresh();
    expect(effectiveMute(store.getState().song, "kick")).toBe(false);
    store.getState().setChannelSolo("bass", true);
    expect(effectiveMute(store.getState().song, "kick")).toBe(true);
    expect(effectiveMute(store.getState().song, "bass")).toBe(false);
    expect(paramValue(store.getState().song, { kind: "strip", channel: "kick", param: "mute" })).toBe(1);
    expect(paramValue(store.getState().song, { kind: "strip", channel: "bass", param: "mute" })).toBe(0);
    store.getState().setChannelMute("bass", true);
    expect(effectiveMute(store.getState().song, "bass")).toBe(true);
  });

  it("pan is clamped to -1..1", () => {
    const store = fresh();
    store.getState().setChannelPan("kick", 3);
    expect(store.getState().song.channels[0]!.pan).toBe(1);
    store.getState().setChannelPan("kick", -0.5);
    expect(store.getState().song.channels[0]!.pan).toBe(-0.5);
  });

  it("the cutoff is stored in the instrument's parameters, and undone", () => {
    const store = fresh();
    expect(paramValue(store.getState().song, { kind: "instrument", channel: "bass", param: "cutoff" })).toBe(PSY_BASS_PARAMS.cutoff);
    store.getState().setInstrumentParam("bass", "cutoff", 1200);
    expect(bass(store.getState().song).instrument!.nodes[0]!.state.params.cutoff).toBe(1200);
    expect(store.getState().log.at(-1)).toMatchObject({ label: "Bass cutoff", changes: 1 });
    store.getState().undo();
    expect(bass(store.getState().song).instrument!.nodes[0]!.state.params.cutoff).toBe(PSY_BASS_PARAMS.cutoff);
  });

  it("refuses an edit to a channel that isn't there, and leaves the song and history alone", () => {
    const store = fresh();
    const before = store.getState().song;
    expect(store.getState().setChannelMute("nope", true)).toBe(false);
    expect(store.getState().error).toMatch(/no channel nope/i);
    expect(store.getState().setInstrumentParam("nope", "cutoff", 1)).toBe(false);
    expect(store.getState().song).toBe(before);
    expect(store.getState().undoStack).toHaveLength(0);
    expect(store.getState().log).toHaveLength(0);
    store.getState().clearError();
    expect(store.getState().error).toBeUndefined();
  });

  it("refuses a batch that would break the song, and says why", () => {
    const store = fresh();
    const before = store.getState().song;
    const ok = store.getState().edit("Bad", [{ op: "update", coll: "channels", id: "bass", patch: { duckFrom: { channel: "ghost", depthDb: 3, attackMs: 1, releaseMs: 60 } } }]);
    expect(ok).toBe(false);
    expect(store.getState().error).toBeTruthy();
    expect(store.getState().song).toBe(before);
    expect(store.getState().undoStack).toHaveLength(0);
    // An id the command set doesn't know is refused as well.
    expect(store.getState().edit("Bad 2", [{ op: "update", coll: "channels", id: "ghost", patch: { mute: true } }])).toBe(false);
  });

  it("a synth-owned field can be set: loop and tempo", () => {
    const store = fresh();
    expect(store.getState().setLoopEnabled(false)).toBe(true);
    expect(store.getState().song.loop.enabled).toBe(false);
    expect(store.getState().setLoopEnabled(false)).toBe(false);
    expect(store.getState().setTempo(150)).toBe(true);
    expect(store.getState().song.tempo).toEqual([{ beat: 0, bpm: 150 }]);
    expect(store.getState().setTempo(9999)).toBe(true);
    expect(store.getState().song.tempo[0]!.bpm).toBe(400);
    store.getState().undo();
    store.getState().undo();
    expect(store.getState().song.tempo[0]!.bpm).toBe(145);
  });
});

describe("what the engine needs to know", () => {
  it("lists a slot for every strip's gain and mute, and each shown instrument parameter", () => {
    const targets = rackTargets(psyTemplate(() => FIXED)).map(targetId);
    expect(targets).toEqual(["kick/strip/gainDb", "kick/strip/mute", "bass/strip/gainDb", "bass/strip/mute", "bass/instrument/cutoff", "drums/strip/gainDb", "drums/strip/mute"]);
  });

  it("reads gain, pan and the instrument value back out of a song", () => {
    const song = psyTemplate(() => FIXED);
    expect(paramValue(song, { kind: "strip", channel: "bass", param: "gainDb" })).toBe(BASS_DB);
    expect(paramValue(song, { kind: "strip", channel: "bass", param: "pan" })).toBe(0);
    expect(paramValue(song, { kind: "instrument", channel: "bass", param: "cutoff" })).toBe(PSY_BASS_PARAMS.cutoff);
    expect(paramValue(song, { kind: "instrument", channel: "kick", param: "decay" })).toBe(0.12);
    expect(paramValue(song, { kind: "strip", channel: "ghost", param: "gainDb" })).toBeUndefined();
  });
});

describe("the revision badge", () => {
  it("says saved, saving or unsaved", () => {
    const song = psyTemplate(() => FIXED);
    const base = { song, savedRevision: null, saving: false, saveFailed: false };
    expect(saveBadge(base)).toEqual({ kind: "unsaved", text: "unsaved · r0" });
    expect(saveBadge({ ...base, savedRevision: 0 })).toEqual({ kind: "saved", text: "saved r0" });
    expect(saveBadge({ ...base, savedRevision: 3, song: { ...song, revision: 5 } })).toEqual({ kind: "unsaved", text: "unsaved · r5" });
    expect(saveBadge({ ...base, saving: true }).kind).toBe("saving");
    expect(saveBadge({ ...base, saving: true, saveFailed: true }).kind).toBe("unsaved"); // a failed send is "unsaved", and it is retried
  });

  it("markSaved follows the store", () => {
    const store = fresh();
    store.getState().setChannelVolume("bass", -5);
    store.getState().markSaved(store.getState().song.revision);
    expect(saveBadge(store.getState())).toEqual({ kind: "saved", text: "saved r1" });
    store.getState().setChannelVolume("bass", -12);
    expect(saveBadge(store.getState()).kind).toBe("unsaved");
  });
});

describe("commitQuiet", () => {
  it("applies as the agent, queues for the server, and leaves the undo and redo stacks alone", () => {
    const store = fresh();
    store.getState().loadSong(store.getState().song, { sync: "server" });
    expect(store.getState().setChannelVolume("bass", -9)).toBe(true);
    const undoBefore = store.getState().undoStack;
    expect(store.getState().commitQuiet("Cell arrived", [{ op: "update", coll: "channels", id: "kick", patch: { name: "Kick two" } }])).toBe(true);
    const s = store.getState();
    expect(s.song.channels.find((c) => c.id === "kick")!.name).toBe("Kick two");
    expect(s.undoStack).toBe(undoBefore);
    expect(s.log.at(-1)).toMatchObject({ source: "agent", label: "Cell arrived" });
    expect(s.pending.at(-1)).toMatchObject({ source: "agent" });
    // A later undo skips the quiet edit: it undoes the fader, and the quiet change stays.
    store.getState().undo();
    expect(bass(store.getState().song).volDb).not.toBe(-9);
    expect(store.getState().song.channels.find((c) => c.id === "kick")!.name).toBe("Kick two");
  });
  it("keeps the redo stack, and a refused batch changes nothing", () => {
    const store = fresh();
    store.getState().setChannelVolume("bass", -9);
    store.getState().undo();
    expect(store.getState().redoStack).toHaveLength(1);
    const song = store.getState().song;
    expect(store.getState().commitQuiet("Bad", [{ op: "update", coll: "channels", id: "nope", patch: { name: "x" } }])).toBe(false);
    expect(store.getState().song).toBe(song);
    store.getState().commitQuiet("Fine", [{ op: "update", coll: "channels", id: "kick", patch: { name: "K" } }]);
    expect(store.getState().redoStack).toHaveLength(1);
    expect(store.getState().undoStack).toHaveLength(0);
  });
});
