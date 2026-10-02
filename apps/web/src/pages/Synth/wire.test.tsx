// Wiring mode: the one legal-target rule against the picker's lists, marks (toggle, per song, persisted, dead marks dropped), the Marked scope, the new control with its
// cable in one envelope, tap-tap connect, and that a tap on a wired control marks and never edits. No browser: the handlers take plain objects. No measured numbers.
import { applyEnvelope, type Command, type Song } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import compRaw from "../../../public/wam/comp/descriptor.json?raw";
import delayRaw from "../../../public/wam/delay/descriptor.json?raw";
import eqRaw from "../../../public/wam/eq3/descriptor.json?raw";
import kickRaw from "../../../public/wam/kick/descriptor.json?raw";
import limiterRaw from "../../../public/wam/limiter/descriptor.json?raw";
import roomRaw from "../../../public/wam/room/descriptor.json?raw";
import { optionGroups, targetCatalog, targetKey } from "./bay.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { CableContent } from "./parts/CableSheet.tsx";
import { tapWired, wireHandlers } from "./parts/Wire.tsx";
import { addControl } from "./surface.ts";
import { synthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import { WIRE_STORAGE_PREFIX, clearMarks, isLegalTarget, tapResult, legalTargets, markedEntries, marksOf, newControlAndCable, parseMarks, resetWire, storedMarks, toggleMark, useWire, validMarks, type Mark } from "./wire.ts";

for (const [id, raw] of [["psybass", bassRaw], ["kick", kickRaw], ["eq3", eqRaw], ["comp", compRaw], ["room", roomRaw], ["delay", delayRaw], ["limiter", limiterRaw]] as const) setModuleFacts(parseDescriptor(id, JSON.parse(raw)));

// A localStorage that works in node.
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });

let n = 0;
const apply = (song: Song, ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `wire-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });
const song0 = psyTemplate();
const CUTOFF: Mark = { kind: "instrument", channel: "bass", param: "cutoff" };
const BASS_EQ: Mark = { kind: "insert", owner: "bass", node: "eq", param: "low_gain" };
const SEND: Mark = { kind: "strip", owner: "bass", param: "sendLevel", bus: "verb" };

beforeEach(() => {
  store.clear();
  resetWire();
});

describe("the one rule: what can be marked is what the picker lists", () => {
  it("every instrument, insert and strip target of the picker can be marked", () => {
    const entries = targetCatalog(song0).filter((e) => e.target.kind === "instrument" || e.target.kind === "insert" || e.target.kind === "strip");
    expect(entries.length).toBeGreaterThan(20);
    for (const e of entries) expect(isLegalTarget(song0, e.target), e.id).toBe(true);
    expect(legalTargets(song0).size).toBe(entries.length);
  });
  it("nothing else can: the note-driven and host-written parameters, a control or macro, a track or a parameter that is not there", () => {
    for (const param of ["gate", "gain", "freq", "bpm", "retrig", "nonsense"]) expect(isLegalTarget(song0, { kind: "instrument", channel: "bass", param }), param).toBe(false);
    expect(isLegalTarget(song0, { kind: "instrument", channel: "ghost", param: "cutoff" })).toBe(false);
    expect(isLegalTarget(song0, { kind: "insert", owner: "bass", node: "nope", param: "low_gain" })).toBe(false);
    expect(isLegalTarget(song0, { kind: "control", ref: "ctl1" })).toBe(false);
    expect(isLegalTarget(song0, { kind: "macro", channel: "bass", ref: "m1" })).toBe(false);
  });
  it("a strip's volume, pan and send are targets, as the mixer shows them", () => {
    for (const t of [{ kind: "strip", owner: "bass", param: "volDb" }, { kind: "strip", owner: "bass", param: "pan" }, SEND, { kind: "strip", owner: "master", param: "volDb" }] as const) expect(isLegalTarget(song0, t), targetKey(t)).toBe(true);
  });
});

describe("marks", () => {
  it("toggle on and off; a target the picker does not list is refused", () => {
    expect(toggleMark(song0, CUTOFF)).toBe(true);
    expect(marksOf(song0)).toEqual([CUTOFF]);
    expect(toggleMark(song0, BASS_EQ)).toBe(true);
    expect(marksOf(song0)).toEqual([CUTOFF, BASS_EQ]);
    expect(toggleMark(song0, CUTOFF)).toBe(true);
    expect(marksOf(song0)).toEqual([BASS_EQ]);
    expect(toggleMark(song0, { kind: "instrument", channel: "bass", param: "gate" })).toBe(false);
    expect(marksOf(song0)).toEqual([BASS_EQ]);
  });
  it("persist per song: kept in storage, read again after the page forgets, and another song has its own", () => {
    toggleMark(song0, CUTOFF);
    expect(store.get(`${WIRE_STORAGE_PREFIX}${song0.id}`)).toBeDefined();
    resetWire(); // the page forgets everything it held in memory
    expect(marksOf(song0)).toEqual([CUTOFF]);
    const other: Song = { ...song0, id: "another" };
    expect(marksOf(other)).toEqual([]);
    toggleMark(other, BASS_EQ);
    expect(marksOf(song0)).toEqual([CUTOFF]);
    expect(marksOf(other)).toEqual([BASS_EQ]);
  });
  it("a mark whose target is gone is dropped silently (a removed effect, a deleted track), and the page works without storage", () => {
    toggleMark(song0, BASS_EQ);
    toggleMark(song0, CUTOFF);
    const noEq = structuredClone(song0);
    noEq.channels.find((c) => c.id === "bass")!.inserts.nodes = [];
    expect(marksOf(noEq)).toEqual([CUTOFF]);
    const noBass = structuredClone(song0);
    noBass.channels = noBass.channels.filter((c) => c.id !== "bass");
    expect(marksOf(noBass)).toEqual([]);
    // Garbage in storage is ignored, a broken storage does not break marking.
    expect(parseMarks("{not json")).toEqual([]);
    expect(parseMarks(JSON.stringify([{ kind: "control", ref: "x" }, CUTOFF]))).toEqual([CUTOFF]);
    expect(validMarks(song0, [CUTOFF, CUTOFF])).toEqual([CUTOFF]);
  });
  it("Clear marks takes them all", () => {
    toggleMark(song0, CUTOFF);
    toggleMark(song0, BASS_EQ);
    clearMarks(song0.id);
    expect(marksOf(song0)).toEqual([]);
    expect(storedMarks(song0.id)).toEqual([]);
  });
});

describe("the Marked scope in the cable picker", () => {
  const source = { kind: "control", ref: "ctl1" } as const;
  it("lists exactly the marks, in order, in front of Suggested, and is absent without marks", () => {
    const entries = targetCatalog(song0);
    expect(optionGroups(entries, "control", undefined, []).map((g) => g.id)[0]).toBe("suggested");
    toggleMark(song0, BASS_EQ);
    toggleMark(song0, CUTOFF);
    const groups = optionGroups(entries, "control", undefined, markedEntries(song0, entries));
    expect(groups.map((g) => g.id).slice(0, 2)).toEqual(["marked", "suggested"]);
    expect(groups[0]!.entries.map((e) => e.target)).toEqual([BASS_EQ, CUTOFF]);
    expect(groups[0]!.entries.every((e) => e.label !== "" && e.group !== "")).toBe(true);
  });
  it("the picker opens on it when there are marks, rows named as in the other scopes, ids cable.pick.scope.marked and cable.pick.marked.<n>", () => {
    toggleMark(song0, CUTOFF);
    toggleMark(song0, BASS_EQ);
    const withControl = apply(song0, ...addControl(song0, "slider", 4, 0).commands!).song;
    const html = renderToStaticMarkup(<CableContent sources={[{ ...source, ref: withControl.surface.controls[0]!.id }]} given={withControl} startPicking />);
    expect(html).toContain('data-ctl="cable.pick.scope.marked"');
    expect(html.indexOf("cable.pick.scope.marked")).toBeLessThan(html.indexOf("cable.pick.scope.suggested"));
    expect(html).toMatch(/data-ctl="cable.pick.scope.marked"[^>]*aria-pressed="true"/);
    expect(html).toContain('data-ctl="cable.pick.marked.1"');
    expect(html).toContain('data-ctl="cable.pick.marked.2"');
    expect(html).not.toContain('data-ctl="cable.pick.marked.3"');
    expect(html).toContain('data-ctl="cable.pick.marked.clear"');
  });
  it("a marked parameter that already has a cable says so, and stays marked", () => {
    toggleMark(song0, CUTOFF);
    const made = addControl(song0, "slider", 4, 0);
    const s1 = apply(song0, ...made.commands!).song;
    const entry = targetCatalog(s1).find((e) => targetKey(e.target) === targetKey(CUTOFF))!;
    const s2 = apply(s1, { op: "add", coll: "connections", item: { id: "c1", source: { kind: "control", ref: made.id }, target: entry.target, min: entry.param.min, max: entry.param.max, curve: "linear", mode: "add", depth: 1, invert: false, smoothMs: 0, on: true } }).song;
    const html = renderToStaticMarkup(<CableContent sources={[{ kind: "control", ref: made.id! }]} given={s2} startPicking />);
    expect(html).toContain("Already connected");
    expect(marksOf(s2)).toEqual([CUTOFF]);
  });
});

describe("a new control and its cable", () => {
  it("is ONE envelope, and one undo removes both", () => {
    const r = newControlAndCable(song0, CUTOFF, { type: "slider" }, 4, 0);
    if ("problem" in r) throw new Error(r.problem);
    const done = apply(song0, ...r.commands);
    expect(done.song.surface.controls).toHaveLength(1);
    expect(done.song.connections).toHaveLength(1);
    expect(done.song.connections[0]).toMatchObject({ source: { kind: "control", ref: r.control }, target: CUTOFF });
    const undone = apply(done.song, ...done.inverse);
    expect(undone.song.surface.controls).toEqual([]);
    expect(undone.song.connections).toEqual([]);
  });
  it("an XY pad's Y axis is the source of the cable", () => {
    const r = newControlAndCable(song0, BASS_EQ, { type: "xy", axis: "y" }, 4, 0);
    if ("problem" in r) throw new Error(r.problem);
    const done = apply(song0, ...r.commands);
    expect(done.song.connections[0]!.source).toEqual({ kind: "control", ref: r.control, axis: "y" });
  });
  it("a parameter that is not in the song is refused with a sentence", () => {
    const r = newControlAndCable(song0, { kind: "instrument", channel: "ghost", param: "cutoff" }, { type: "knob" }, 4, 0);
    expect("problem" in r).toBe(true);
  });
});

describe("tap-tap connect", () => {
  it("one cable per tap, from the chosen source to the tapped parameter, each its own envelope; the same parameter twice is refused; Undo takes the last", () => {
    const made = addControl(synthStore.getState().song, "slider", 4, 0);
    synthStore.getState().edit("add control", made.commands!);
    useWire.setState({ source: { kind: "control", ref: made.id! } });
    const before = synthStore.getState().song.connections.length;
    const stack = synthStore.getState().undoStack.length;
    tapWired(JSON.stringify(CUTOFF));
    expect(synthStore.getState().song.connections).toHaveLength(before + 1);
    expect(synthStore.getState().undoStack).toHaveLength(stack + 1);
    tapWired(JSON.stringify(BASS_EQ));
    expect(synthStore.getState().song.connections).toHaveLength(before + 2);
    expect(synthStore.getState().undoStack).toHaveLength(stack + 2);
    const rows = synthStore.getState().song.connections.slice(before);
    expect(rows.map((c) => c.target)).toEqual([CUTOFF, BASS_EQ]);
    for (const c of rows) expect(c.source).toEqual({ kind: "control", ref: made.id });
    tapWired(JSON.stringify(CUTOFF)); // already drives it
    expect(synthStore.getState().song.connections).toHaveLength(before + 2);
    expect(useWire.getState().toast?.undoable).toBe(false);
    synthStore.getState().undo();
    expect(synthStore.getState().song.connections).toHaveLength(before + 1);
  });
  it("without a source a tap marks instead", () => {
    useWire.setState({ source: undefined });
    const song = synthStore.getState().song;
    const before = song.connections.length;
    tapWired(JSON.stringify(SEND));
    expect(marksOf(synthStore.getState().song).some((m) => targetKey(m) === targetKey(SEND))).toBe(true);
    expect(synthStore.getState().song.connections).toHaveLength(before);
  });
});

describe("in wiring mode a tap marks and never edits", () => {
  const fake = (type: string, wired: boolean, extra: Record<string, unknown> = {}) => {
    const calls = { stop: 0, prevent: 0 };
    const ev = {
      type,
      ...extra,
      target: { closest: () => (wired ? { dataset: { wire: JSON.stringify(CUTOFF) } } : null) },
      stopPropagation: () => void calls.stop++,
      preventDefault: () => void calls.prevent++,
    };
    return { ev, calls };
  };
  it("a drag (pointer down, move, up), a double tap and a long press are swallowed on a wired control, and pass through on any other", () => {
    const h = wireHandlers();
    for (const type of ["pointerdown", "pointermove", "pointerup", "touchstart", "dblclick", "contextmenu"]) {
      const on = fake(type, true);
      h.swallow(on.ev);
      expect(on.calls.stop, type).toBe(1);
      const off = fake(type, false);
      h.swallow(off.ev);
      expect(off.calls.stop, type).toBe(0);
    }
  });
  it("the tap marks the parameter, the knob's value is untouched, and the click never reaches the control", () => {
    const song = synthStore.getState().song;
    const value = song.channels.find((c) => c.id === "bass")!.instrument!.nodes[0]!.state.params.cutoff;
    const revision = song.revision;
    const h = wireHandlers();
    const { ev, calls } = fake("click", true);
    h.click(ev);
    expect(calls.stop).toBe(1);
    expect(calls.prevent).toBe(1);
    const after = synthStore.getState().song;
    expect(marksOf(after).some((m) => targetKey(m) === targetKey(CUTOFF))).toBe(true);
    expect(after.channels.find((c) => c.id === "bass")!.instrument!.nodes[0]!.state.params.cutoff).toBe(value);
    expect(after.revision).toBe(revision);
    // A second tap unmarks.
    h.click(fake("click", true).ev);
    expect(marksOf(synthStore.getState().song).some((m) => targetKey(m) === targetKey(CUTOFF))).toBe(false);
  });
  it("the arrow keys are swallowed and Enter marks, so the keyboard cannot edit a wired control either", () => {
    const h = wireHandlers();
    const arrow = fake("keydown", true, { key: "ArrowUp" });
    h.key(arrow.ev);
    expect(arrow.calls.stop).toBe(1);
    const enter = fake("keydown", true, { key: "Enter" });
    h.key(enter.ev);
    expect(enter.calls.stop).toBe(1);
    expect(enter.calls.prevent).toBe(1);
    expect(marksOf(synthStore.getState().song).some((m) => targetKey(m) === targetKey(CUTOFF))).toBe(true);
    const tab = fake("keydown", true, { key: "Tab" });
    h.key(tab.ev);
    expect(tab.calls.stop).toBe(0);
  });
});

describe("the pure tap (for the Patch view later)", () => {
  it("without a source it marks or unmarks, with one it cables, and a refused target is ignored", () => {
    const marks = tapResult(song0, [], undefined, CUTOFF, "");
    expect(marks).toEqual({ kind: "marks", marks: [CUTOFF] });
    expect(tapResult(song0, [CUTOFF], undefined, CUTOFF, "")).toEqual({ kind: "marks", marks: [] });
    expect(tapResult(song0, [], undefined, { kind: "instrument", channel: "bass", param: "gate" }, "")).toEqual({ kind: "ignored" });
    const made = addControl(song0, "slider", 4, 0);
    const s1 = apply(song0, ...made.commands!).song;
    const r = tapResult(s1, [], { kind: "control", ref: made.id! }, CUTOFF, "Slider 1");
    expect(r.kind).toBe("cable");
    if (r.kind === "cable") {
      expect(r.text).toContain("Slider 1 →");
      expect(apply(s1, ...r.commands).song.connections).toHaveLength(1);
    }
    expect(tapResult(s1, [], { kind: "control", ref: "ghost" }, CUTOFF, "x").kind).toBe("problem");
  });
});
