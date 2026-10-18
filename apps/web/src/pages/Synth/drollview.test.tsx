/// <reference types="node" />
// The drum roll as markup (server-side render, the template song, a 360 px phone) and the folded tool rows of both rolls: the Pads / Roll switch, the rows and their
// names, the steps drawn from the notes (off, on, accent, not by colour alone), the page pager, the tool row and its actions, the step sheet's items, and the Tools key
// that folds the rows of the drum roll and of the piano roll, remembered per view. No pointers here: what a finger means is tested in droll.test.ts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Note } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stepMenu } from "./contextmenus.ts";
import { channelNotes, drumRows } from "./droll.ts";
import { DROLL_GRIDS, PAGE_STEPS, pageCount, pageRange } from "./drollui.ts";
import { DrumGrid, DrumRoll, NAME_W, ROW_H } from "./parts/DrumRoll.tsx";
import { DrumKitPanelView } from "./parts/DrumKitPanel.tsx";
import { RollView } from "./parts/RollView.tsx";
import { TOOLS_DEFAULT, TOOLS_STORAGE_KEY, parseTools, resetTools, setToolsOpen, toggled, useTools } from "./toolsui.ts";
import { psyTemplate } from "./template.ts";

const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "synth.css"), "utf8");
const flat = css.replace(/\/\*[^]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*([{}:;,])\s*/g, "$1");
const html = (n: React.ReactElement) => renderToStaticMarkup(n);
const has = (m: string, ctl: string) => m.includes(`data-ctl="${ctl}"`);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}

const song = psyTemplate(() => "2026-09-29T12:00:00.000Z");
const rows = drumRows(song);

describe("the Drums tab's Pads / Roll switch", () => {
  it("is two keys, Pads pressed by default, with Roll beside it", () => {
    const m = html(<DrumKitPanelView channelId="drums" index={2} facts={undefined} />);
    expect(tagOf(m, "drums.view.pads")).toContain('aria-pressed="true"');
    expect(tagOf(m, "drums.view.roll")).toContain('aria-pressed="false"');
    expect(has(m, "drums.body")).toBe(true); // the pads view is as it was
  });
});

describe("the drum roll", () => {
  const m = html(<DrumRoll tools={false} />);
  it("has a row name for the kick and each pad, the names as the kit names them, each with a mute key", () => {
    for (const r of rows) {
      expect(has(m, `droll.name.${r.id}`), r.id).toBe(true);
      expect(tagOf(m, `droll.mute.${r.id}`)).toContain('aria-pressed="false"');
    }
    expect(m).toMatch(/data-ctl="droll.name.pad1"[^>]*>Snare</);
    expect(m).toMatch(/data-ctl="droll.name.kick"[^>]*>Kick</);
  });
  it("draws the template's steps: some of the kick's on, the closed hat's on, and says on or accent in a data attribute and a mark, not by colour alone", () => {
    expect(m).toMatch(/data-ctl="droll.step.kick.\d+" data-state="(on|accent)"/);
    expect(m).toMatch(/data-ctl="droll.step.pad3.\d+" data-state="on"/);
    expect(m).toMatch(/data-state="off"/);
    expect(m).toContain("cs-droll__hit"); // a lit step is a drawn block, an off step is not
  });
  it("shows 16 steps of the first page, 36 px or more tall, with a grid that fits a 360 px phone", () => {
    expect(ROW_H).toBeGreaterThanOrEqual(36);
    expect(m.match(/data-ctl="droll\.step\.kick\.\d+"/g)).toHaveLength(PAGE_STEPS);
    const w = Number(/<svg[^>]*class="cs-droll__grid"[^>]*width="(\d+)"/.exec(m)![1]);
    expect(w + NAME_W).toBeLessThanOrEqual(360 - 16);
    expect(tagOf(m, "droll.grid")).toContain('role="group"');
    expect(tagOf(m, "droll.grid")).toContain("drag along a row to paint");
  });
  it("starts with the pattern's name, the grid and the length in a summary line, and a one-line help", () => {
    expect(m).toMatch(/data-ctl="droll.summary"[^>]*>Roll · 1\/16 · 1 bar</);
    expect(m).toContain("Tap a step to switch it on, tap again for accent, again for off");
    expect(m).toContain("Hold a step for its sheet");
    expect(has(m, "droll.page.next")).toBe(false); // one bar of 1/16 is one page
  });
  it("the tool row is folded by default (a Tools key shows its state), and open it holds everything in ONE row", () => {
    expect(tagOf(m, "droll.tools")).toContain('aria-pressed="false"');
    expect(has(m, "droll.toolrow")).toBe(false);
    const open = html(<DrumRoll tools />);
    expect(tagOf(open, "droll.tools")).toContain('aria-pressed="true"');
    expect((open.match(/data-ctl="droll.toolrow"/g) ?? []).length).toBe(1);
    for (const id of ["droll.pattern", "droll.new", "droll.unique", "droll.grid.select", "droll.length.1", "droll.length.2", "droll.length.4", "droll.clear", "droll.copybar", "droll.shift.left", "droll.shift.right", "droll.loadpattern"]) expect(has(open, id), id).toBe(true);
  });
  it("offers 1/8, 1/16, 1/32 and the triplets as the grid, 1/16 chosen", () => {
    const open = html(<DrumRoll tools />);
    const sel = open.slice(open.indexOf('data-ctl="droll.grid.select"'), open.indexOf("</select>", open.indexOf('data-ctl="droll.grid.select"')));
    for (const g of ["1/8", "1/16", "1/32", "1/8 triplet", "1/16 triplet", "1/32 triplet"]) expect(sel).toContain(`>${g}</option>`);
    expect(sel).toMatch(/<option value="1\/16" selected="">/);
    expect([...DROLL_GRIDS]).toEqual(["1/8", "1/16", "1/32", "1/8T", "1/16T", "1/32T"]);
  });
  it("the length keys are 1, 2 and 4 bars with the pattern's pressed; Copy bar 1 waits for a second bar", () => {
    const open = html(<DrumRoll tools />);
    expect(tagOf(open, "droll.length.1")).toContain('aria-pressed="true"');
    expect(tagOf(open, "droll.length.4")).toContain('aria-pressed="false"');
    expect(tagOf(open, "droll.copybar")).toContain("disabled");
    expect(tagOf(open, "droll.unique")).toContain("disabled");
  });
  it("the helper offered is the row's: Backbeat on the snare (the row chosen first); Four on the floor and Offbeat belong to the kick and the hats", () => {
    const open = html(<DrumRoll tools />);
    expect(open).toContain("Row: Snare");
    expect(has(open, "droll.helper.backbeat")).toBe(true);
    expect(has(open, "droll.helper.floor")).toBe(false);
    expect(has(open, "droll.helper.offbeat")).toBe(false);
  });
  it("the pattern from a pack is a clearly marked seam: its key is there and off, with the reason", () => {
    const open = html(<DrumRoll tools />);
    expect(tagOf(open, "droll.loadpattern")).toContain("disabled");
    expect(tagOf(open, "droll.loadpattern")).toContain("Waiting for the MIDI drum-pattern reader");
  });
});

describe("the drum grid, from props", () => {
  const notes = (channel: string): Note[] =>
    channel === "drums"
      ? [
          { id: "a", pitch: 36, start: 0, duration: 0.25, velocity: 0.8, slide: false, accent: false },
          { id: "b", pitch: 36, start: 0.5, duration: 0.25, velocity: 0.8, slide: false, accent: true },
        ]
      : [];
  const none = () => undefined;
  const grid = (over: Partial<Parameters<typeof DrumGrid>[0]> = {}) =>
    html(<DrumGrid rows={rows} notesOf={notes} stepBeats={0.25} from={0} count={16} stepW={16} playhead={undefined} lengthBeats={4} selectedRow="pad1" muted={() => false} handlers={{ onPointerDown: none, onPointerMove: none, onPointerUp: none, onPointerCancel: none }} {...over} />);
  it("draws on and accent steps differently (an accent has its own mark), off steps empty, and shades by beat", () => {
    const g = grid();
    expect(g).toContain('data-ctl="droll.step.pad1.1" data-state="on"');
    expect(g).toContain('data-ctl="droll.step.pad1.3" data-state="accent"');
    expect(g).toContain('data-ctl="droll.step.pad1.2" data-state="off"');
    expect(g.match(/class="cs-droll__acc"/g)).toHaveLength(1);
    expect(g).toContain("is-shade");
    expect(g).toContain("is-beat");
  });
  it("indexes a row's notes once for a render instead of filtering every cell", () => {
    const row = rows.find((candidate) => candidate.id === "pad1")!;
    const counted = notes("drums");
    const filter = vi.fn(counted.filter.bind(counted));
    counted.filter = filter;
    grid({ rows: [row], notesOf: () => counted });
    expect(filter).toHaveBeenCalledTimes(1);
  });
  it("shows only the page asked for, with step numbers from there", () => {
    const g = grid({ from: 16, count: 16, lengthBeats: 8 });
    expect(g).toContain('data-ctl="droll.step.pad1.17"');
    expect(g).not.toContain('data-ctl="droll.step.pad1.16"');
    expect(g).toContain('data-ctl="droll.step.pad1.32"');
  });
  it("draws the playhead inside the page only, and the selected row's outline", () => {
    expect(grid({ playhead: 1 })).toContain('data-ctl="droll.playhead"');
    expect(grid({ playhead: 3.9, from: 0, count: 8 })).not.toContain('data-ctl="droll.playhead"');
    expect(grid()).toContain("cs-droll__selrow");
  });
  it("a muted row's steps are marked muted", () => {
    expect(grid({ muted: (r) => r.id === "pad1" })).toContain("is-muted");
    expect(grid()).not.toContain("is-muted");
  });
  it("pages: 16 steps a page, the last page the rest", () => {
    expect(pageCount(16)).toBe(1);
    expect(pageCount(17)).toBe(2);
    expect(pageCount(64)).toBe(4);
    expect(pageRange(40, 2)).toEqual({ from: 32, count: 8 });
    expect(pageRange(40, 9)).toEqual({ from: 32, count: 8 }); // a page that is gone is the last
    expect(pageRange(8, 0)).toEqual({ from: 0, count: 8 });
    expect(channelNotes(song, "roll", "kick").length).toBeGreaterThan(0);
  });
});

describe("the step sheet", () => {
  const items = (state: "off" | "on" | "accent", calls: string[] = []) =>
    stepMenu({ state, velocity: 0.8, onAccent: (on) => calls.push(`accent ${on}`), onVelocity: (v) => calls.push(`vel ${v}`), onFill: (n) => calls.push(`fill ${n}`), onDelete: () => calls.push("delete") });
  it("offers Accent, Velocity, Fill every... and Delete", () => {
    expect(items("on").map((i) => i.id)).toEqual(["accent", "velocity", "fill", "delete"]);
  });
  it("an off step has nothing to accent, soften or delete, and says so; fill still works", () => {
    const off = items("off");
    expect(off[0]).toMatchObject({ disabled: true, reason: "Switch the step on first" });
    expect(off[1]).toMatchObject({ disabled: true });
    expect(off[3]).toMatchObject({ disabled: true });
    expect(off[2]!.disabled).toBeUndefined();
  });
  it("Accent shows its state and toggles; velocity and fill are sub-lists whose items each make one call", () => {
    const calls: string[] = [];
    const on = items("accent", calls);
    expect(on[0]!.pressed).toBe(true);
    on[0]!.onSelect!();
    expect(on[1]!.children!.map((c) => c.label)).toEqual(["Soft, 30 %", "Medium, 55 %", "Normal, 80 %", "Hard, 100 %"]);
    expect(on[1]!.children!.find((c) => c.pressed)!.label).toBe("Normal, 80 %");
    on[1]!.children![0]!.onSelect!();
    on[2]!.children!.forEach((c) => c.onSelect!());
    on[3]!.onSelect!();
    expect(calls).toEqual(["accent false", "vel 0.3", "fill 2", "fill 4", "fill 8", "delete"]);
    expect(on[3]).toMatchObject({ danger: true });
  });
});

describe("the folded tool rows", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetTools();
  });
  it("the drum roll starts folded and the piano roll open", () => {
    expect(TOOLS_DEFAULT).toEqual({ roll: true, droll: false });
  });
  it("toggled flips one view and leaves the other, or sets it", () => {
    expect(toggled(TOOLS_DEFAULT, "droll")).toEqual({ roll: true, droll: true });
    expect(toggled(TOOLS_DEFAULT, "roll")).toEqual({ roll: false, droll: false });
    expect(toggled(TOOLS_DEFAULT, "roll", true)).toEqual(TOOLS_DEFAULT);
    expect(toggled({ roll: false, droll: true }, "droll", false)).toEqual({ roll: false, droll: false });
  });
  it("what was remembered is read defensively: junk, a missing view, a wrong type fall back to the defaults", () => {
    expect(parseTools(JSON.stringify({ roll: false, droll: true }))).toEqual({ roll: false, droll: true });
    expect(parseTools(JSON.stringify({ roll: false }))).toEqual({ roll: false, droll: false });
    expect(parseTools(JSON.stringify({ roll: "no", droll: 1 }))).toEqual(TOOLS_DEFAULT);
    expect(parseTools("not json")).toEqual(TOOLS_DEFAULT);
    expect(parseTools(null)).toEqual(TOOLS_DEFAULT);
    expect(parseTools(undefined)).toEqual(TOOLS_DEFAULT);
  });
  it("the choice is remembered per view in the store and written to storage; a browser that refuses storage still works", () => {
    const written: Record<string, string> = {};
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: (k: string, v: string) => void (written[k] = v) });
    setToolsOpen("droll");
    expect(useTools.getState().open).toEqual({ roll: true, droll: true });
    expect(JSON.parse(written[TOOLS_STORAGE_KEY]!)).toEqual({ roll: true, droll: true });
    setToolsOpen("roll", false);
    expect(useTools.getState().open).toEqual({ roll: false, droll: true });
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    expect(() => setToolsOpen("roll", true)).not.toThrow();
    expect(useTools.getState().open.roll).toBe(true);
  });
  it("the piano roll folds its pickers, grid and option rows but keeps the Tools key and the tool keys", () => {
    const open = html(<RollView tools />);
    const folded = html(<RollView tools={false} />);
    expect(tagOf(open, "roll.tools")).toContain('aria-pressed="true"');
    expect(tagOf(folded, "roll.tools")).toContain('aria-pressed="false"');
    for (const id of ["roll.pattern", "roll.track", "roll.new", "roll.grid.select", "roll.snap", "roll.length", "roll.stamp", "roll.pattern.open", "roll.zoom.in"]) {
      expect(has(open, id), `${id} open`).toBe(true);
      expect(has(folded, id), `${id} folded`).toBe(false);
    }
    for (const id of ["roll.tool.draw", "roll.tool.select", "roll.tool.erase"]) {
      expect(has(open, id), id).toBe(true);
      expect(has(folded, id), id).toBe(true);
    }
    // what the song shows does not fold: the grid, the lanes and the inspector
    for (const id of ["roll.grid", "roll.keys", "roll.lane.velocity", "roll.inspector"]) expect(has(folded, id), id).toBe(true);
  });
  it("the Tools key says what it does, and the landscape back key stays reachable when the rows are folded", () => {
    expect(tagOf(html(<RollView tools onLeave={() => undefined} />), "roll.tools")).toContain("Fold the tool rows away");
    expect(tagOf(html(<RollView tools={false} />), "roll.tools")).toContain("Show the tool rows");
    expect(has(html(<RollView tools={false} onLeave={() => undefined} />), "roll.back")).toBe(true);
  });
  it("the css puts each tool row in one wrapping bar and the grid on a touch surface", () => {
    expect(flat).toMatch(/\.cs-roll__bar\{display:flex;flex-wrap:wrap/);
    expect(flat).toMatch(/\.cs-droll__tools\{display:flex;flex-wrap:wrap/);
    expect(flat).toMatch(/\.cs-droll__grid\{[^}]*touch-action:none/);
    expect(flat).toMatch(/\.cs-droll__stage\{[^}]*overflow:hidden/);
  });
  it("the drum roll's rules use tokens only", () => {
    const start = flat.indexOf(".cs-drums__views");
    const part = flat.slice(start, flat.indexOf(".cs-droll__playhead"));
    expect(start).toBeGreaterThan(0);
    expect(part.length).toBeGreaterThan(500);
    expect(part).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(part).not.toMatch(/\brgba?\(/);
  });
});
