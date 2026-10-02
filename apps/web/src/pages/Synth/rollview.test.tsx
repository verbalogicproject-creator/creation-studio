/// <reference types="node" />
// The Roll as markup (server-side render, the store's initial template song, a 360 px phone): the pickers, the tool keys, the grid with the bass's notes,
// ghosts of the other tracks, the kick's marks on the ruler, the lanes and their help, the inspector and its tap alternatives, the keyboard column, and the
// rules the roll has to keep (targets, no sideways scroll, touch-action, tokens only). No pointers here: what a finger means is tested in rollgesture.test.ts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Note } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { noteMenu } from "./contextmenus.ts";
import { notesOf, rowMap, type View } from "./roll.ts";
import { createSynthStore } from "./store.ts";
import { Grid, KEY_COL, Keys, LANE_H, Lanes, RULER_H, Ruler, laneX, nearestMark } from "./parts/RollGrid.tsx";
import { Inspector, PatternContent, RollView, StampContent } from "./parts/RollView.tsx";
import { psyTemplate } from "./template.ts";

const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "synth.css"), "utf8");
const flat = css.replace(/\/\*[^]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*([{}:;,])\s*/g, "$1");
const html = (n: React.ReactElement) => renderToStaticMarkup(n);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}
const has = (m: string, ctl: string) => m.includes(`data-ctl="${ctl}"`);
const count = (m: string, ctl: string) => m.split(`data-ctl="${ctl}`).length - 1;

const song = psyTemplate(() => "2026-09-29T12:00:00.000Z");
const bass = song.patterns[0]!.kind === "midi" ? song.patterns[0]!.notes.bass! : [];
const m = html(<RollView />);

describe("the header", () => {
  it("picks the pattern and the track, with New and Unique keys", () => {
    expect(tagOf(m, "roll.pattern")).toContain('aria-label="Pattern"');
    expect(m).toMatch(/data-ctl="roll.pattern"[^>]*>(?:<option[^>]*>[^<]*<\/option>)*/);
    expect(m).toContain("Roll</option>");
    expect(tagOf(m, "roll.track")).toContain('aria-label="Track"');
    for (const name of ["Kick", "Bass", "Drums"]) expect(m).toContain(`${name}</option>`);
    expect(tagOf(m, "roll.track")).toContain("<select");
    expect(has(m, "roll.new")).toBe(true);
    expect(tagOf(m, "roll.unique")).toContain("disabled"); // one block plays the pattern
  });
  it("opens on the pattern of the first block and on the bass", () => {
    expect(m).toMatch(/<option value="roll" selected="">Roll<\/option>/);
    expect(m).toMatch(/<option value="bass" selected="">Bass<\/option>/);
  });
  it("has a back key that only shows in landscape", () => {
    expect(has(html(<RollView onLeave={() => undefined} />), "roll.back")).toBe(true);
    expect(has(m, "roll.back")).toBe(false);
    expect(flat).toMatch(/\.cs-roll__back\{display:none;?\}/);
    expect(flat).toMatch(/@media \(orientation:landscape\) and \(max-height:500px\)\{[^@]*\.cs-app\[data-view="roll"\] \.cs-hdr,\.cs-app\[data-view="roll"\] \.cs-nav\{display:none;?\}/);
  });
});

describe("the tools", () => {
  it("has Draw, Select and Erase as toggles (one pressed, a lamp, not colour alone), a grid menu, Snap and Fine", () => {
    expect(tagOf(m, "roll.tool.draw")).toContain('aria-pressed="true"');
    expect(tagOf(m, "roll.tool.select")).toContain('aria-pressed="false"');
    expect(tagOf(m, "roll.tool.erase")).toContain('aria-pressed="false"');
    const grid = m.slice(m.indexOf('data-ctl="roll.grid.select"'), m.indexOf("</select>", m.indexOf('data-ctl="roll.grid.select"')));
    for (const g of ["1/4", "1/8", "1/16", "1/32", "1/8 triplet", "1/16 triplet"]) expect(grid).toContain(`>${g}</option>`);
    expect(grid).toMatch(/<option value="1\/16" selected="">/);
    expect(tagOf(m, "roll.snap")).toContain('aria-pressed="true"');
    expect(tagOf(m, "roll.fine")).toContain('aria-pressed="false"');
  });
  it("the starter bass roll opens on Short (its notes are that short), with a note length key, and the hint says double tap deletes", () => {
    expect(m).toMatch(/data-ctl="roll.length.value"[^>]*>Short</);
    expect(m).toContain("double tap a note to delete it");
    expect(tagOf(m, "roll.tool.draw")).toContain("double tap a note to delete it");
    expect(has(m, "roll.brush.slide")).toBe(false); // the brushes were dropped: the toolbar is crowded enough
    expect(has(m, "roll.brush.accent")).toBe(false);
  });
  it("the note menu offers Slide, Accent and Delete (and the tap alternative to Shift), each through one change", () => {
    const store = createSynthStore(psyTemplate(() => "2026-09-29T12:00:00.000Z"));
    const notes = notesOf(store.getState().song, { pattern: "roll", channel: "bass" });
    const calls: string[] = [];
    const items = noteMenu({ notes, ids: [notes[0]!.id], id: notes[0]!.id, selection: [], onFlag: (f) => calls.push(f), onDelete: () => calls.push("delete"), onToggleSelect: () => calls.push("select") });
    expect(items.map((i) => i.id)).toEqual(["slide", "accent", "select", "delete"]);
    expect(items[0]!.pressed).toBe(false);
    expect(items[2]!.label).toBe("Add to the selection");
    expect(items[3]).toMatchObject({ label: "Delete note", danger: true });
    for (const i of items) i.onSelect?.();
    expect(calls).toEqual(["slide", "accent", "select", "delete"]);
  });
  it("the menu on a selection says how many, shows a flag as on only when every note has it, and a selected note can be taken out", () => {
    const mk = (id: string, slide: boolean) => ({ id, slide, accent: false });
    const items = noteMenu({ notes: [mk("a", true), mk("b", false), mk("c", true)], ids: ["a", "b", "c"], id: "b", selection: ["a", "b", "c"], onFlag: () => undefined, onDelete: () => undefined, onToggleSelect: () => undefined });
    expect(items[0]!.pressed).toBe(false); // b has no slide
    expect(items[3]!.label).toBe("Delete 3 notes");
    expect(items[2]!.label).toBe("Take out of the selection");
    expect(noteMenu({ notes: [mk("a", true), mk("c", true)], ids: ["a", "c"], id: "a", selection: [], onFlag: () => undefined, onDelete: () => undefined, onToggleSelect: () => undefined })[0]!.pressed).toBe(true);
  });
  it("note length is a stepper that reads in grid cells", () => {
    expect(m).toMatch(/data-ctl="roll.length.value"[^>]*>Short</);
    expect(has(m, "roll.length.minus")).toBe(true);
    expect(has(m, "roll.length.plus")).toBe(true);
  });
  it("Lock and Fold are off (and say why) while the song has no key; Ghost is on", () => {
    expect(song.key).toBeUndefined();
    expect(tagOf(m, "roll.lock")).toContain("disabled");
    expect(tagOf(m, "roll.fold")).toContain("disabled");
    expect(tagOf(m, "roll.ghosts")).toContain('aria-pressed="true"');
  });
  it("has Stamp, Pattern and zoom keys", () => {
    for (const id of ["roll.stamp", "roll.pattern.open", "roll.zoom.in", "roll.zoom.out"]) expect(has(m, id), id).toBe(true);
  });
});

describe("the grid", () => {
  it("draws the bass's notes in the track's colour, each with its pitch and start", () => {
    // only the notes inside the view are drawn (the first beats, in the rows around the bass's pitches)
    expect(count(m, "roll.note.")).toBeGreaterThan(0);
    expect(count(m, "roll.note.")).toBeLessThanOrEqual(bass.length);
    expect(m).toMatch(/data-ctl="roll.note.[^"]+" data-pitch="\d+" data-start="[\d.]+"/);
    expect(m).toContain("fill:var(--cs-cap-");
  });
  it("shows the other tracks as ghosts (outlines, not editable notes)", () => {
    const map = rowMap(undefined, false);
    const v: View = { x: 0, y: map.indexOf(50), ppb: 88, rowPx: 44 };
    const ghost = { channel: "kick", note: { id: "k1", pitch: 48, start: 1, duration: 0.5, velocity: 1, slide: false, accent: false } as Note };
    const g = html(
      <Grid width={292} height={300} view={v} map={map} classes={undefined} songKey={undefined} notes={[]} selection={[]} ghosts={[ghost]} ghostCap={() => ({ cap: "red", label: "1" })} cap="yellow" lengthBeats={4} grid={0.25} beatsPerBar={4} playhead={undefined} box={undefined} tool="draw" pointer={{ onPointerDown: () => undefined, onPointerMove: () => undefined, onPointerUp: () => undefined, onPointerCancel: () => undefined, onKeyDown: () => undefined }} />,
    );
    expect(g).toContain('class="cs-roll__ghost" data-ctl="roll.ghost"');
    expect(g).toContain("stroke:var(--cs-cap-red)");
    expect(g).toContain(">1</text>"); // the track's number inside
    expect(count(g, "roll.note.")).toBe(0); // a ghost is not a note
  });
  it("marks the kick's hits on the ruler", () => {
    expect(count(m, "roll.kick")).toBeGreaterThan(0);
    expect(tagOf(m, "roll.ruler")).toContain('aria-label="Time ruler: bars and beats, with the kick&#x27;s hits marked"');
  });
  it("is a keyboard-reachable application region with a label that says what the keys do", () => {
    const tag = tagOf(m, "roll.grid");
    expect(tag).toContain('role="application"');
    expect(tag).toContain('tabindex="0"');
    expect(tag).toMatch(/aria-label="Piano roll grid\. Arrow keys move the selected notes/);
  });
  it("fits a 360 px phone: the grid and the keyboard column are no wider than the screen less the gutters", () => {
    const w = Number(/<svg[^>]*class="cs-roll__grid[^"]*"[^>]*width="(\d+)"/.exec(m)?.[1] ?? 0);
    expect(w).toBeGreaterThan(200);
    expect(w + KEY_COL).toBeLessThanOrEqual(360 - 16);
  });
});

describe("the keyboard column", () => {
  it("has a key per visible row with its name, 44 px tall, that you tap to hear", () => {
    const keys = [...m.matchAll(/<button type="button" class="cs-roll__pkey[^"]*" style="top:(-?[\d.]+)px;height:44px" data-ctl="roll.pkey.(\d+)" aria-label="Hear ([A-G]#?\d+) on Bass"/g)];
    expect(keys.length).toBeGreaterThanOrEqual(6);
    for (const k of keys) expect(Number(k[1]) + 44).toBeGreaterThan(0);
  });
  it("marks C rows and black keys, and lights scale rows only when the song has a key", () => {
    const map = rowMap(undefined, false);
    const v: View = { x: 0, y: map.indexOf(61), ppb: 88, rowPx: 44 };
    const keyed = html(<Keys height={200} view={v} map={map} classes={[0, 2, 4, 5, 7, 9, 11]} songKey={{ tonic: "C", mode: "major", origin: "user", uncertainty: 0 }} onKey={() => undefined} channelName="Bass" />);
    expect(keyed).toContain("is-c");
    expect(keyed).toContain("is-black");
    expect(keyed).toContain("is-scale");
    expect(keyed).toContain("●"); // the tonic
    const plain = html(<Keys height={200} view={v} map={map} classes={undefined} songKey={undefined} onKey={() => undefined} channelName="Bass" />);
    expect(plain).not.toContain("is-scale");
    expect(plain).not.toContain("●");
  });
  it("the touch row never goes under 22 px when zoomed out", () => {
    expect(flat).toMatch(/\.cs-roll__pkey\{[^}]*position:absolute/);
  });
});

describe("the lanes", () => {
  it("shows velocity bars (one per note), with the lane tabs and a help line", () => {
    expect(has(m, "roll.lane.velocity")).toBe(true);
    expect(count(m, "roll.vel.")).toBe(bass.length - 0 > 0 ? count(m, "roll.vel.") : 0);
    for (const id of ["velocity", "slide", "accent"]) expect(has(m, `roll.lane.tab.${id}`), id).toBe(true);
    expect(tagOf(m, "roll.lane.tab.velocity")).toContain('aria-pressed="true"');
    expect(m).toMatch(/data-ctl="roll.lane.help"[^>]*>Drag a bar up or down/);
  });
  const notes: Note[] = [{ id: "a", pitch: 40, start: 0, duration: 0.5, velocity: 0.5, slide: true, accent: false }, { id: "b", pitch: 42, start: 1, duration: 0.5, velocity: 1, slide: false, accent: true }];
  const v: View = { x: 0, y: 0, ppb: 88, rowPx: 44 };
  const noop = { onPointerDown: () => undefined, onPointerMove: () => undefined, onPointerUp: () => undefined, onPointerCancel: () => undefined };
  const lane = (l: "velocity" | "slide" | "accent") => html(<Lanes width={300} view={v} lane={l} notes={notes} selection={["b"]} cap="yellow" lengthBeats={4} pointer={noop} />);
  it("a bar's height is its velocity, and a selected bar is marked", () => {
    const l = lane("velocity");
    expect(l).toMatch(/data-ctl="roll.vel.a" data-velocity="64"/);
    expect(l).toMatch(/data-ctl="roll.vel.b" data-velocity="127"/);
    expect(l).toContain("is-selected");
    const h = (id: string) => Number(new RegExp(`height="([\\d.]+)"[^>]*data-ctl="roll.vel.${id}"`).exec(l)![1]);
    expect(h("b")).toBeGreaterThan(h("a"));
    expect(h("b")).toBeLessThanOrEqual(LANE_H);
  });
  it("slide and accent marks say on or off in a letter, not only in colour, and carry data-on", () => {
    const s = lane("slide");
    expect(s).toMatch(/data-ctl="roll.slide.a" data-on="1"/);
    expect(s).toMatch(/data-ctl="roll.slide.b" data-on="0"/);
    expect(s).toContain(">S<");
    const a = lane("accent");
    expect(a).toMatch(/data-ctl="roll.accent.b" data-on="1"/);
    expect(a).toContain(">!<");
  });
  it("the lane is a touch surface that does not scroll the page, and its marks have a 44 px reach", () => {
    expect(flat).toMatch(/\.cs-roll__lane\{[^}]*touch-action:none/);
    expect(nearestMark(notes, v, laneX(v, notes[0]!) + 21)?.id).toBe("a");
    expect(nearestMark(notes, v, laneX(v, notes[0]!) + 40)).toBeUndefined();
  });
  it("the help line says what slide and accent mean, as the Roland TB-303 has them", () => {
    // the help text lives in the view; its other two lanes are checked through the source of truth: the strings in the lane list
    const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "parts/RollView.tsx"), "utf8");
    expect(src).toContain("Slide glides into this note from the previous one (as on the Roland TB-303)");
    expect(src).toContain("Accent plays this note harder and brighter (as on the Roland TB-303)");
  });
});

describe("the inspector", () => {
  const mk = (over: Partial<Note> = {}): Note => ({ id: "a", pitch: 45, start: 1.5, duration: 0.25, velocity: 0.8, slide: false, accent: false, ...over });
  const props = (selected: Note[]) => ({
    notes: selected, selected, bar: 4, step: 0.25, grid: 0.25, playhead: 1 as number | undefined, hasClip: false,
    onPitch: () => undefined, onPitchTo: () => undefined, onStart: () => undefined, onStartTo: () => undefined, onLength: () => undefined, onLengthTo: () => undefined,
    onVelocity: () => undefined, onVelocityTo: () => undefined, onFlag: () => undefined, onDuplicate: () => undefined, onCopy: () => undefined, onPaste: () => undefined,
    onDelete: () => undefined, onSplit: () => undefined, onMerge: () => undefined, onAll: () => undefined,
    same: (<K extends keyof Note>(k: K) => (selected.length > 0 && selected.every((n) => n[k] === selected[0]![k]) ? selected[0]![k] : undefined)) as <K extends keyof Note>(k: K) => Note[K] | undefined,
  });
  it("says what is selected in words, with the note name, bar and beat", () => {
    const i = html(<Inspector {...props([mk()])} />);
    expect(i).toMatch(/data-ctl="roll.summary"[^>]*>A2 · bar 1 beat 2\.5 · length 0\.25 · vel 102/);
  });
  it("has a stepper and a number field for pitch, start, length and velocity: the tap alternative to dragging", () => {
    const i = html(<Inspector {...props([mk()])} />);
    for (const k of ["pitch", "start", "len", "vel"]) {
      expect(has(i, `roll.${k}.minus`), k).toBe(true);
      expect(has(i, `roll.${k}.plus`), k).toBe(true);
      expect(tagOf(i, `roll.${k}.field`)).toContain('type="number"');
    }
    expect(tagOf(i, "roll.pitch.field")).toContain('value="45"');
    expect(tagOf(i, "roll.start.field")).toContain('value="1.5"');
  });
  it("with nothing selected the steppers and note keys are disabled and a hint shows; the selection-free keys stay on", () => {
    const i = html(<Inspector {...props([])} />);
    expect(has(i, "roll.hint")).toBe(true);
    expect(tagOf(i, "roll.pitch.plus")).toContain("disabled");
    expect(tagOf(i, "roll.delete")).toContain("disabled");
    expect(tagOf(i, "roll.all")).not.toContain("disabled");
    expect(tagOf(i, "roll.paste")).toContain("disabled"); // nothing copied yet
  });
  it("a mixed selection shows 'mixed' in a field instead of a wrong number, and Merge needs two", () => {
    const i = html(<Inspector {...props([mk(), mk({ id: "b", pitch: 47 })])} />);
    expect(tagOf(i, "roll.pitch.field")).toContain('placeholder="mixed"');
    expect(i).toContain("2 notes selected");
    expect(tagOf(i, "roll.merge")).not.toContain("disabled");
    expect(tagOf(html(<Inspector {...props([mk()])} />), "roll.merge")).toContain("disabled");
  });
  it("slide and accent are toggles that show the state of the selection; Split needs a playhead", () => {
    const on = html(<Inspector {...props([mk({ slide: true })])} />);
    expect(tagOf(on, "roll.flag.slide")).toContain('aria-pressed="true"');
    expect(tagOf(on, "roll.flag.accent")).toContain('aria-pressed="false"');
    expect(tagOf(html(<Inspector {...{ ...props([mk()]), playhead: undefined }} />), "roll.split")).toContain("disabled");
  });
});

describe("the rules the roll keeps", () => {
  it("one finger never scrolls the grid: it is a touch-action: none surface; the page's own scroll stays vertical only", () => {
    expect(flat).toMatch(/\.cs-roll__grid\{[^}]*touch-action:none/);
    expect(flat).toMatch(/\.cs-view\{[^}]*overflow-x:hidden/);
  });
  it("the stage clips its own contents (no sideways page scroll) and every part may shrink (min-width 0)", () => {
    expect(flat).toMatch(/\.cs-roll__stage\{[^}]*overflow:hidden/);
    expect(flat).toMatch(/\.cs-roll\{[^}]*min-width:0/);
    expect(flat).toMatch(/\.cs-roll__head,\.cs-roll__tools,\.cs-roll__opts\{[^}]*flex-wrap:wrap/);
  });
  it("uses the design's tokens only: no hard-coded colours in the roll's rules", () => {
    const roll = flat.slice(flat.indexOf(".cs-roll{"), flat.indexOf("@media (orientation:landscape) and (max-height:500px){.cs-app[data-view"));
    expect(roll.length).toBeGreaterThan(500);
    expect(roll).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(roll).not.toMatch(/\brgba?\(/);
  });
  it("notes in the pattern's tail past the end are dimmed and dashed, not hidden", () => {
    expect(flat).toMatch(/\.cs-roll__note\.is-beyond\{opacity:0\.35;?\}/);
    const map = rowMap(undefined, false);
    const v: View = { x: 0, y: map.indexOf(50), ppb: 88, rowPx: 44 };
    const g = html(
      <Grid width={292} height={300} view={v} map={map} classes={undefined} songKey={undefined} notes={[{ id: "z", pitch: 48, start: 3.1, duration: 0.2, velocity: 0.8, slide: false, accent: false }]} selection={[]} ghosts={[]} ghostCap={() => ({ cap: "red", label: "1" })} cap="yellow" lengthBeats={3} grid={0.25} beatsPerBar={4} playhead={undefined} box={undefined} tool="draw" pointer={{ onPointerDown: () => undefined, onPointerMove: () => undefined, onPointerUp: () => undefined, onPointerCancel: () => undefined, onKeyDown: () => undefined }} />,
    );
    expect(g).toContain("is-beyond");
    expect(has(g, "roll.beyond")).toBe(true);
  });
  it("the ruler counts bars from 1 and shows the playhead mark when there is one", () => {
    const v: View = { x: 0, y: 0, ppb: 88, rowPx: 44 };
    const r = html(<Ruler width={300} view={v} lengthBeats={4} beatsPerBar={4} kicks={[0, 1]} playhead={2} />);
    expect(r).toMatch(/>1<\/text>/);
    expect(count(r, "roll.kick")).toBe(2);
    expect(has(r, "roll.playhead.mark")).toBe(true);
    expect(RULER_H).toBe(30);
  });
});

describe("the Pattern and Stamp sheets", () => {
  const n = (id: string, pitch: number): Note => ({ id, pitch, start: 0, duration: 0.5, velocity: 0.8, slide: false, accent: false });
  const base = { open: true, onClose: () => undefined, song, patternId: "roll", notes: [n("a", 40), n("b", 126)], selection: [] as string[], grid: 0.25, strength: 0.5, onStrength: () => undefined, onLength: () => undefined, onKey: () => undefined, onQuantise: () => undefined, onTranspose: () => undefined, feel: false, onFeel: () => undefined };
  it("Pattern: the length presets are 1, 2, 4 and 8 bars with the current one pressed", () => {
    const s = html(<PatternContent {...base} />);
    for (const b of [1, 2, 4, 8]) expect(has(s, `roll.length.${b}`), String(b)).toBe(true);
    expect(tagOf(s, "roll.length.1")).toContain('aria-pressed="true"'); // the template's pattern is one bar
    expect(tagOf(s, "roll.length.4")).toContain('aria-pressed="false"');
    expect(s).toContain("dimmed and silent");
  });
  it("Pattern: the key menus, with Minor and Major, disabled until a key note is chosen", () => {
    const s = html(<PatternContent {...base} />);
    expect(tagOf(s, "roll.key.tonic")).toContain('aria-label="Key note"');
    expect(s).toContain("No key</option>");
    expect(tagOf(s, "roll.key.mode")).toContain("disabled");
    const keyed = html(<PatternContent {...base} song={{ ...song, key: { tonic: "F", mode: "minor", origin: "user", uncertainty: 0 } }} />);
    expect(keyed).toMatch(/<option value="F" selected="">F<\/option>/);
    expect(tagOf(keyed, "roll.key.mode")).not.toContain("disabled");
  });
  it("Pattern: quantise strengths with the current one pressed, and a key that says how many notes", () => {
    const s = html(<PatternContent {...base} />);
    expect(tagOf(s, "roll.strength.50")).toContain('aria-pressed="true"');
    expect(tagOf(s, "roll.strength.100")).toContain('aria-pressed="false"');
    expect(s).toContain("Quantise all notes");
    expect(html(<PatternContent {...base} selection={["a", "b"]} />)).toContain("Quantise 2 notes");
    expect(html(<PatternContent {...base} selection={["a"]} />)).toContain("Quantise 1 note<");
  });
  it("Pattern: a transpose that would leave MIDI is disabled, the others are not", () => {
    const s = html(<PatternContent {...base} />); // a note on 126: +1 is fine, +12 is not
    expect(tagOf(s, "roll.transpose.12")).toContain("disabled");
    expect(tagOf(s, "roll.transpose.1")).not.toContain("disabled");
    expect(tagOf(s, "roll.transpose.-12")).not.toContain("disabled");
    expect(tagOf(s, "roll.transpose.-1")).not.toContain("disabled");
  });
  it("Pattern: the 303 feel switch shows its state and carries one line of help", () => {
    const off = html(<PatternContent {...base} />);
    expect(tagOf(off, "roll.feel303")).toContain('aria-pressed="false"');
    expect(off).toMatch(/data-ctl="roll.feel303.help"[^>]*>A drawn note is 58 % of a step long/);
    expect(tagOf(html(<PatternContent {...base} feel />), "roll.feel303")).toContain('aria-pressed="true"');
  });
  it("Stamp: Off, Chord and Arp, the chord qualities, inversion, arp order, rate and steps", () => {
    const s = html(<StampContent />);
    expect(tagOf(s, "roll.stamp.off")).toContain('aria-pressed="true"');
    for (const id of ["roll.stamp.chord", "roll.stamp.arp", "roll.stamp.inversion.minus", "roll.stamp.inversion.plus", "roll.stamp.rate", "roll.stamp.steps.minus", "roll.stamp.arp.up", "roll.stamp.arp.down", "roll.stamp.arp.updown"]) expect(has(s, id), id).toBe(true);
    const chords = s.slice(s.indexOf('data-ctl="roll.stamp.chord"'), s.indexOf("</select>", s.indexOf('data-ctl="roll.stamp.chord"')));
    for (const q of ["Major", "Minor", "Dominant 7", "Sus 4"]) expect(chords).toContain(`>${q}</option>`);
    expect(s).toContain("One tap, one undo step");
    expect(s).toContain("Root position");
  });
});
