// Long press timing, the context sheet's list, and the menus of knobs and faders (run against a fresh store).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import { ContextList, runnable, type CtxItem } from "./controls/ContextSheet.tsx";
import { toggleFineMode, useFineMode } from "./controls/fine.ts";
import { LONG_PRESS_MS, LONG_PRESS_SLOP, createLongPress, isContextKey, type Timers } from "./controls/longpress.ts";
import { faderMenu, knobMenu } from "./contextmenus.ts";
import { buildPanel } from "./layouts.ts";
import { parseDescriptor } from "./modules.ts";
import { createSynthStore } from "./store.ts";
import { PSY_BASS_PARAMS, psyTemplate } from "./template.ts";

/** A clock that only moves when the test says so. */
function fakeTimers() {
  let now = 0, next = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: Timers = { set: (fn, ms) => (pending.set(next, { at: now + ms, fn }), next++), clear: (h) => void pending.delete(h as number) };
  return {
    timers,
    advance(ms: number) {
      now += ms;
      for (const [id, t] of [...pending]) if (t.at <= now) (pending.delete(id), t.fn());
    },
    get waiting() {
      return pending.size;
    },
  };
}

describe("long press", () => {
  it("fires after 500 ms of holding still, buzzes once, and says it fired", () => {
    const clock = fakeTimers();
    let long = 0, buzz = 0;
    const lp = createLongPress(() => long++, { timers: clock.timers, vibrate: () => buzz++ });
    expect(LONG_PRESS_MS).toBe(500);
    lp.down(10, 10);
    expect(lp.pending).toBe(true);
    clock.advance(499);
    expect(long).toBe(0);
    expect(lp.fired).toBe(false);
    clock.advance(1);
    expect(long).toBe(1);
    expect(buzz).toBe(1);
    expect(lp.fired).toBe(true);
    expect(lp.pending).toBe(false);
    clock.advance(5000);
    expect(long).toBe(1);
  });
  it("is cancelled by movement of more than 8 px, but not by a little jitter", () => {
    expect(LONG_PRESS_SLOP).toBe(8);
    const clock = fakeTimers();
    let long = 0;
    const lp = createLongPress(() => long++, { timers: clock.timers, vibrate: () => undefined });
    lp.down(0, 0);
    lp.move(5, 5); // 7.07 px
    clock.advance(500);
    expect(long).toBe(1);
    lp.down(0, 0);
    lp.move(8, 1); // 8.06 px
    expect(lp.pending).toBe(false);
    clock.advance(1000);
    expect(long).toBe(1);
    expect(lp.fired).toBe(false);
  });
  it("is cancelled by the press ending, by a cancelled pointer and by a scroll (all cancel())", () => {
    const clock = fakeTimers();
    let long = 0;
    const lp = createLongPress(() => long++, { timers: clock.timers, vibrate: () => undefined });
    lp.down(0, 0);
    clock.advance(300);
    lp.cancel();
    clock.advance(1000);
    expect(long).toBe(0);
    expect(clock.waiting).toBe(0);
    lp.cancel(); // twice is fine
    lp.down(0, 0);
    lp.down(0, 0); // a second press restarts the clock; there is only one timer
    expect(clock.waiting).toBe(1);
    clock.advance(500);
    expect(long).toBe(1);
  });
  it("forgets that it fired when the next press begins, and a vibration failure does not stop it", () => {
    const clock = fakeTimers();
    let long = 0;
    const lp = createLongPress(() => long++, { timers: clock.timers });
    lp.down(0, 0);
    clock.advance(500);
    expect(lp.fired).toBe(true);
    lp.down(0, 0);
    expect(lp.fired).toBe(false);
    clock.advance(500);
    expect(long).toBe(2);
  });
  it("the context-menu key and Shift+F10 open the same menu", () => {
    expect(isContextKey({ key: "ContextMenu" })).toBe(true);
    expect(isContextKey({ key: "F10", shiftKey: true })).toBe(true);
    expect(isContextKey({ key: "F10" })).toBe(false);
    expect(isContextKey({ key: "Enter" })).toBe(false);
  });
});

const html = (n: React.ReactElement) => renderToStaticMarkup(n);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}

describe("the context list", () => {
  const items: CtxItem[] = [
    { id: "a", label: "Do it", hint: "does it", onSelect: () => undefined },
    { id: "b", label: "Not yet", disabled: true, reason: "coming later" },
    { id: "c", label: "Freeze", disabled: true, reason: "Full version only", chip: "On PC" },
    { id: "d", label: "Delete", danger: true, onSelect: () => undefined },
    { id: "e", label: "Fine", pressed: true, onSelect: () => undefined },
    { id: "f", label: "Copy to", children: [{ id: "f1", label: "Pad 1", onSelect: () => undefined }] },
  ];
  const m = html(<ContextList ctl="x.menu" items={items} sub={undefined} onSub={() => undefined} onClose={() => undefined} />);
  it("every item is a button with its own id, in words", () => {
    for (const it of items) expect(tagOf(m, `x.menu.item.${it.id}`)).toContain("<button");
    expect(m).toContain("does it");
    expect(tagOf(m, "x.menu.item.e")).toContain('aria-pressed="true"');
    expect(m).toContain("Copy to …");
  });
  it("a disabled item stays visible with its reason in words (and a chip), never a silent dead key", () => {
    expect(tagOf(m, "x.menu.item.b")).toContain("disabled");
    expect(tagOf(m, "x.menu.item.b")).toContain("coming later");
    expect(m).toContain("Full version only");
    expect(m).toContain("On PC");
    expect(tagOf(m, "x.menu.item.d")).toContain("cs-key--danger");
  });
  it("a sub-list shows its own items and a Back key", () => {
    const sub = html(<ContextList ctl="x.menu" items={items} sub={items[5]} onSub={() => undefined} onClose={() => undefined} />);
    expect(sub).toContain('data-ctl="x.menu.item.f1"');
    expect(sub).toContain('data-ctl="x.menu.back"');
    expect(sub).not.toContain('data-ctl="x.menu.item.a"');
  });
  it("runnable() leaves out the disabled items", () => {
    expect(runnable(items).map((i) => i.id)).toEqual(["a", "d", "e", "f"]);
  });
});

describe("a knob's menu", () => {
  const bass = parseDescriptor("psybass", JSON.parse(bassRaw));
  const model = buildPanel(bass).quick.find((c) => c.param === "cutoff")!;
  const fresh = () => createSynthStore(psyTemplate());
  const calls = (over: Partial<Parameters<typeof knobMenu>[0]> = {}) => {
    const log: string[] = [];
    const store = fresh();
    const items = knobMenu({ channelId: "bass", model, shown: 900, onChange: (v) => log.push(`live ${v}`), onCommit: (v) => log.push(`commit ${v}`), openEntry: () => log.push("entry"), store, ...over });
    return { items, log, store };
  };
  it("has Reset to default, Fine mode, Type a value, Connect from and an enabled automation item, in that order", () => {
    const { items, store } = calls();
    expect(items.map((i) => i.id)).toEqual(["reset", "fine", "type", "macro", "automation"]);
    expect(items[0]!.hint).toBe("300 Hz");
    expect(items[4]).toMatchObject({ disabled: false });
    items[4]!.onSelect!();
    const state = store.getState();
    expect(state.undoStack).toHaveLength(1);
    expect(state.song.patterns.some((p) => p.kind === "automation")).toBe(true);
    expect(state.song.connections[0]!.target).toMatchObject({ kind: "instrument", channel: "bass", param: "cutoff" });
    expect(items[3]).toMatchObject({ id: "macro", label: "Connect from…" });
    expect(items[3]!.children!.map((c) => c.label)).toEqual(["Bass Macro 1", "Bass Macro 2", "Bass Macro 3", "Bass Macro 4"]);
  });
  it("Reset sends the default live and commits it once; at the default it does nothing", () => {
    const { items, log } = calls();
    items[0]!.onSelect!();
    expect(log).toEqual(["live 300", "commit 300"]);
    const same = calls({ shown: 300 });
    same.items[0]!.onSelect!();
    expect(same.log).toEqual([]);
  });
  it("Type a value opens the knob's number entry", () => {
    const { items, log } = calls();
    items[2]!.onSelect!();
    expect(log).toEqual(["entry"]);
  });
  it("Fine mode toggles the page's fine mode and shows whether it is on", () => {
    expect(useFineMode.getState().on).toBe(false);
    const { items } = calls();
    expect(items[1]!.pressed).toBe(false);
    items[1]!.onSelect!();
    expect(useFineMode.getState().on).toBe(true);
    expect(calls().items[1]!.pressed).toBe(true);
    toggleFineMode();
    expect(useFineMode.getState().on).toBe(false);
  });
  it("Connect from a macro adds a cable with the parameter's full range as ONE command (the macros are written into the patch in the same one), and that macro is then greyed out", () => {
    const { items, store } = calls();
    items[3]!.children![1]!.onSelect!();
    const s = store.getState();
    expect(s.undoStack).toHaveLength(1);
    expect(s.song.connections).toMatchObject([{ source: { kind: "macro", channel: "bass", ref: "m2" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 40, max: 8000, curve: "linear", mode: "add", depth: 1, invert: false }]);
    const again = knobMenu({ channelId: "bass", model, shown: 300, onChange: () => undefined, onCommit: () => undefined, openEntry: () => undefined, store });
    expect(again[3]!.children![1]).toMatchObject({ disabled: true, reason: "Already driven by Bass Macro 2" });
    s.undo();
    expect(store.getState().song.connections).toEqual([]);
  });
  it("Connect from lists the controls on the Macros tab before the macros, and connects one", () => {
    const store = fresh();
    store.getState().edit("add controls", [
      { op: "add", coll: "surface/controls", item: { id: "s1", type: "slider", name: "Cut", x: 0, y: 0, w: 1, h: 2 } },
      { op: "add", coll: "surface/controls", item: { id: "xy1", type: "xy", name: "", x: 1, y: 0, w: 2, h: 2 } },
    ]);
    const items = knobMenu({ channelId: "bass", model, shown: 300, onChange: () => undefined, onCommit: () => undefined, openEntry: () => undefined, store });
    const kids = items.find((i) => i.id === "macro")!.children!;
    expect(kids.map((c) => c.label)).toEqual(["Cut", "XY pad 1 X", "XY pad 1 Y", "Bass Macro 1", "Bass Macro 2", "Bass Macro 3", "Bass Macro 4"]);
    kids[2]!.onSelect!();
    expect(store.getState().song.connections).toMatchObject([{ source: { kind: "control", ref: "xy1", axis: "y" }, target: { kind: "instrument", param: "cutoff" } }]);
  });
  it("What moves this? lists the cables on the parameter (and is absent when there are none)", () => {
    const { items, store } = calls();
    expect(items.map((i) => i.id)).not.toContain("moves");
    items[3]!.children![0]!.onSelect!();
    items[3]!.children![2]!.onSelect!();
    const after = knobMenu({ channelId: "bass", model, shown: 300, onChange: () => undefined, onCommit: () => undefined, openEntry: () => undefined, store });
    const moves = after.find((i) => i.id === "moves")!;
    expect(moves.hint).toBe("2 cables");
    expect(moves.children!.map((c) => c.label)).toEqual(["Bass Macro 1", "Bass Macro 3"]);
    expect(moves.children![0]!.hint).toBe(`adds, depth 100 % · ${PSY_BASS_PARAMS.cutoff} Hz to 8.00 kHz`);
    expect(moves.children![0]!.keepOpen).toBe(true);
  });
  it("a cable from a source the engine owns is listed with the word engine", () => {
    const { store } = calls();
    store.getState().edit("engine cable", [{ op: "add", coll: "connections", item: { id: "n1", source: { kind: "note", channel: "bass", ref: "velocity" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 300, max: 2000, curve: "linear", mode: "add", depth: 1, invert: false, smoothMs: 0, on: true } }]);
    const moves = knobMenu({ channelId: "bass", model, shown: 300, onChange: () => undefined, onCommit: () => undefined, openEntry: () => undefined, store }).find((i) => i.id === "moves")!;
    expect(moves.children![0]!.label).toBe("Bass note velocity");
    expect(moves.children![0]!.hint).toMatch(/^engine · adds/);
  });
  it("a parameter of nothing with an instrument has no Connect from", () => {
    expect(calls({ channelId: undefined }).items.map((i) => i.id)).toEqual(["reset", "fine", "type", "automation"]);
  });
});

describe("a fader's menu", () => {
  it("Reset, Fine mode, Type a value and the disabled automation item", () => {
    const log: string[] = [];
    const items = faderMenu({ spec: { default: 0 }, shown: -3, format: (v) => `${v} dB`, onChange: (v) => log.push(`live ${v}`), onCommit: (v) => log.push(`commit ${v}`), openEntry: () => log.push("entry") });
    expect(items.map((i) => i.id)).toEqual(["reset", "fine", "type", "automation"]);
    expect(items[0]!.hint).toBe("0 dB");
    items[0]!.onSelect!();
    items[2]!.onSelect!();
    expect(log).toEqual(["live 0", "commit 0", "entry"]);
    expect(items[3]!.disabled).toBe(true);
  });
});
