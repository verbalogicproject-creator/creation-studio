import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("../pages/Synth/session.ts", () => ({ session: {} }));
import type { Song } from "@creation-studio/synth";
import { psyTemplate } from "../pages/Synth/template.ts";
import { ContextMenu } from "./ContextMenu.tsx";
import { allowsNativeMenu, contextAction, menuFor, routeOf, type Probe } from "./contextmenu.ts";
import { COMMANDS } from "./registry.ts";
import { OBJECT_VERBS } from "./verbs.ts";

/** A chain of elements, innermost first: each is its attributes and its tag. */
function chain(...nodes: Array<{ tag?: string; attrs?: Record<string, string>; editable?: boolean }>): Probe {
  let parent: Probe | null = null;
  for (const n of [...nodes].reverse()) {
    const attrs = n.attrs ?? {}, up: Probe | null = parent;
    parent = { getAttribute: (name) => attrs[name] ?? null, parentElement: up, ...(n.tag ? { tagName: n.tag } : {}), ...(n.editable ? { isContentEditable: true } : {}) };
  }
  return parent!;
}
const el = (attrs: Record<string, string> = {}, tag = "DIV") => ({ tag, attrs });

const base = psyTemplate();
const song: Song = {
  ...base,
  channels: [{ ...base.channels[0]!, id: "kick", name: "Kick" }, { ...base.channels[0]!, id: "bass.1", name: "Bass" }],
  patterns: [{ id: "p1", name: "Kick 1", kind: "midi", lengthBeats: 4, notes: { kick: [{ id: "n1", pitch: 36, start: 0, duration: 1, velocity: 100 }] } } as unknown as Song["patterns"][number]],
  lanes: [{ id: "l1", name: "", blocks: [{ id: "b.1", pattern: "p1", start: 0, length: 4, offset: 0, muted: false }], muted: false, channel: "kick" }, { id: "l2", name: "", blocks: [], muted: false, channel: null }],
};

describe("right-click routing", () => {
  it("makes a clip, a knob and a lane header each open their own verbs", () => {
    const clip = routeOf(chain(el({ "data-ctl": "playlist.block.b.1.stretch" }), el({ "data-window": "playlist" })), song);
    expect(clip.kind).toBe("clip");
    expect(clip.target).toEqual({ kind: "clip", lane: "l1", block: "b.1", pattern: "p1", channel: "kick" });
    expect(clip.select).toEqual({ lane: "l1", pattern: "p1", channel: "kick" });

    const knob = routeOf(chain(el(), el({ "data-sag-id": "p:channel:kick/instrument/inst#cutoff" }), el({ "data-window": "plugin" })), song);
    expect(knob.kind).toBe("knob");
    expect(knob.target).toEqual({ kind: "knob", node: "channel:kick/instrument/inst", param: "cutoff" });

    const lane = routeOf(chain(el({}, "SPAN"), el({ "data-ctl": "playlist.lane.2" }), el({ "data-window": "playlist" })), song);
    expect(lane.kind).toBe("lane");
    expect(lane.target).toEqual({ kind: "lane", lane: "l2" });
    expect(routeOf(chain(el({ "data-ctl": "playlist.lane.1.row" })), song).select).toEqual({ lane: "l1", channel: "kick" });

    for (const route of [clip, knob, lane]) expect(menuFor(route.kind).map((c) => c.id)).toEqual(OBJECT_VERBS[route.kind]);
    expect(menuFor("clip").map((c) => c.id)).not.toEqual(menuFor("lane").map((c) => c.id));
  });

  it("finds rack rows, mixer strips, cables, windows, and falls back to the bench", () => {
    expect(routeOf(chain(el({ "data-ctl": "channel.bass.1.id" })), song)).toMatchObject({ kind: "rackrow", target: { channel: "bass.1" }, select: { channel: "bass.1" } });
    expect(routeOf(chain(el({ "data-sag-id": "s:channel:kick/volDb" }), el({ "data-strip": "channel:kick" })), song)).toMatchObject({ kind: "strip", select: { channel: "kick" } });
    expect(routeOf(chain(el({ "data-strip": "channel:kick" })), song).kind).toBe("strip");
    expect(routeOf(chain(el(), el({ "data-cable": "c1" })), song)).toMatchObject({ kind: "cable", target: { cable: "c1" } });
    expect(routeOf(chain(el({ "data-window": "mixer" })), song, { id: "win-1", type: "mixer" })).toMatchObject({ kind: "window", target: { window: "win-1" } });
    expect(routeOf(chain(el({ "data-window": "mixer" })), song, { id: "win-2", type: "roll" }).target).toEqual({ kind: "window" });
    // a bus or the master has no track verbs: its strip falls to the window menu around it, an empty bench to the bench
    expect(routeOf(chain(el({ "data-strip": "master" }), el({ "data-window": "mixer" })), song).kind).toBe("window");
    expect(routeOf(chain(el({ class: "desk-bench" })), song)).toMatchObject({ kind: "bench", target: { kind: "bench" } });
    expect(routeOf(null, song).kind).toBe("bench");
  });

  it("routes a roll note and a steps cell to the note menu, with the note and the focused editor (Wave 2b)", () => {
    const note = routeOf(chain(el({ "data-ctl": "roll.note.n7" }, "g"), el({ "data-window": "roll" })), song, { id: "win-r", type: "roll" });
    expect(note).toMatchObject({ kind: "note", target: { kind: "note", note: "n7", window: "win-r" } });
    expect(menuFor("note").map((i) => i.id)).toContain("note.mute");
    const step = routeOf(chain(el({ "data-ctl": "droll.step.kick.5" }, "g"), el({ "data-window": "steps" })), song, { id: "win-s", type: "steps" });
    expect(step).toMatchObject({ kind: "note", target: { kind: "note", window: "win-s" } });
    expect(step.target).not.toHaveProperty("note");
  });
  it("leaves Chrome's menu only in text fields", () => {
    expect(contextAction(chain(el(), el({ class: "desk-bench" })))).toBe("route");
    expect(contextAction(chain(el({ "data-ctl": "playlist.block.b.1" })))).toBe("route");
    expect(contextAction(chain({ tag: "INPUT", attrs: { type: "text" } }, el()))).toBe("native");
    expect(contextAction(chain({ tag: "INPUT" }, el()))).toBe("native");
    expect(contextAction(chain({ tag: "TEXTAREA" }, el()))).toBe("native");
    expect(contextAction(chain({ editable: true }, el()))).toBe("native");
    expect(allowsNativeMenu(chain({ tag: "INPUT", attrs: { type: "range" } }))).toBe(false);
    expect(allowsNativeMenu(chain({ tag: "BUTTON" }))).toBe(false);
    expect(contextAction(chain(el(), el({ role: "menu" }), el()))).toBe("inert");
    expect(contextAction(chain(el(), el({ "data-param-port": "n#cutoff" })))).toBe("own");
  });

  it("shows each verb with the key it answers to, and follows a rebinding", () => {
    const html = (keymap: Record<string, string>) => renderToStaticMarkup(<ContextMenu label="Clip actions" commands={menuFor("clip")} keymap={keymap} onRun={() => {}} onClose={() => {}} />);
    const menu = html({});
    for (const c of menuFor("clip")) expect(menu).toContain(`>${c.label}</span>`);
    expect(menu).toMatch(/Duplicate<\/span><span class="desk-shortcut">Ctrl\+B</);
    expect(menu).toMatch(/Delete<\/span><span class="desk-shortcut">Delete</);
    expect(menu).toMatch(/Make unique<\/span><span class="desk-shortcut"><\/span>/);
    expect(html({ "clip.duplicate": "Ctrl+D" })).toMatch(/Duplicate<\/span><span class="desk-shortcut">Ctrl\+D</);
    expect(renderToStaticMarkup(<ContextMenu label="Bench actions" commands={menuFor("bench")} onRun={() => {}} onClose={() => {}} />)).toContain("Command palette");
  });

  it("registers every verb a menu lists", () => {
    const ids = new Set(COMMANDS.map((c) => c.id));
    expect(Object.values(OBJECT_VERBS).flat().filter((id) => !ids.has(id))).toEqual([]);
  });
});
