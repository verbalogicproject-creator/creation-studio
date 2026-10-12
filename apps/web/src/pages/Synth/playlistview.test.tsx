// The Playlist view as markup (server-side render, no browser), Open going to the right editor with the block, the roll following that block, and the shape tile's menu item.
import { applyEnvelope, type Command, type Song } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { PlaylistView } from "./parts/PlaylistView.tsx";
import { openTarget } from "./playlist.ts";
import { PLAYLIST_DEFAULTS, openBlockInRoll, resetPlaylist, usePlaylist } from "./playlistui.ts";
import { patternBeatAt } from "./roll.ts";
import { resetRoll, useRoll } from "./rollui.ts";
import { useDroll } from "./drollui.ts";
import { createSynthStore } from "./store.ts";
import { addShapeTile } from "./shapes.ts";
import { surfaceMenu } from "./surfacemenu.ts";
import { psyTemplate } from "./template.ts";

let n = 0;
const apply = (song: Song, ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `plv-key-${++n}-${Math.random().toString(36).slice(2, 10)}`, commands });
const html = (e: React.ReactElement) => renderToStaticMarkup(e);
const tagOf = (m: string, ctl: string) => {
  const at = m.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return m.slice(m.lastIndexOf("<", at), m.indexOf(">", at) + 1);
};

/** Server-side rendering reads the store's INITIAL state (zustand's getServerSnapshot), so a test sets it there too. */
const setMemory = (patch: Partial<typeof PLAYLIST_DEFAULTS>) => {
  usePlaylist.setState(patch);
  Object.assign(usePlaylist.getInitialState(), patch);
};

beforeEach(() => {
  Object.assign(usePlaylist.getInitialState(), PLAYLIST_DEFAULTS);
  resetPlaylist();
  resetRoll();
});

describe("the view", () => {
  const m = html(<PlaylistView onOpen={() => undefined} />);
  it("has the tool row, the snap, the zoom, the ruler with the loop handles, the lanes and the strip", () => {
    for (const id of ["playlist", "playlist.tools", "playlist.tool.paint", "playlist.tool.select", "playlist.tool.erase", "playlist.snap.auto", "playlist.snap.bar", "playlist.snap.beat", "playlist.snap.1/16", "playlist.zoom.in", "playlist.zoom.out", "playlist.loop", "playlist.ruler", "playlist.loop.start", "playlist.loop.end", "playlist.lanes", "playlist.lane.1", "playlist.lane.add", "playlist.strip", "playlist.strip.new", "playlist.strip.kind.all", "playlist.strip.kind.notes", "playlist.strip.kind.audio", "playlist.strip.kind.modulation"]) expect(m, id).toContain(`data-ctl="${id}"`);
    expect(tagOf(m, "playlist.tool.select")).toContain('aria-pressed="true"');
    expect(tagOf(m, "playlist.snap.auto")).toContain('aria-pressed="true"');
    expect(m).toContain("Select: tap a block");
  });
  it("draws the template's block with its name, a miniature of its notes and a seam where its pattern repeats, and lists the patterns in the strip", () => {
    const block = psyTemplate().lanes[0]!.blocks[0]!;
    expect(m).toContain(`data-ctl="playlist.block.${block.id}"`);
    expect(tagOf(m, `playlist.block.${block.id}`)).toContain('data-kind="notes"');
    expect(m).toContain("cs-pl__mini");
    expect(m).toContain("cs-pl__seam");
    expect(m).toContain('data-ctl="playlist.strip.pattern.roll"');
  });
  it("has the sections row, the grid name, the arrangement end and the pattern search with its count", () => {
    for (const id of ["playlist.sections", "playlist.section.add", "playlist.grid", "playlist.end", "playlist.strip.search", "playlist.strip.count"]) expect(m, id).toContain(`data-ctl="${id}"`);
    expect(m).toContain("Grid: Bar (auto)");
    expect(m).toMatch(/\d+ of \d+ patterns?/);
  });
  it("gives each lane a mute latch and a draggable row", () => {
    expect(tagOf(m, "playlist.lane.1.mute")).toContain('aria-pressed="false"');
    expect(tagOf(m, "playlist.lane.1.row")).toContain('draggable="true"');
    expect(tagOf(m, "playlist.lane.1")).toContain("Alt plus Up or Down arrow to move");
  });
  it("has unique ids", () => {
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("folds the tool row away", () => {
    setMemory({ tools: false });
    const folded = html(<PlaylistView onOpen={() => undefined} />);
    expect(folded).toContain('data-ctl="playlist.tools"');
    expect(folded).not.toContain('data-ctl="playlist.tool.paint"');
    expect(PLAYLIST_DEFAULTS.tools).toBe(true);
  });
  it("Paint says what to do before a pattern is chosen, and names the chosen one", () => {
    setMemory({ tool: "paint" });
    expect(html(<PlaylistView onOpen={() => undefined} />)).toContain("choose a pattern below");
    setMemory({ tool: "paint", paint: "roll" });
    const chosen = html(<PlaylistView onOpen={() => undefined} />);
    expect(chosen).toContain("Paint Roll");
    expect(tagOf(chosen, "playlist.strip.pattern.roll")).toContain('aria-pressed="true"');
  });
});

describe("Open goes to the right editor on THAT block", () => {
  const t = psyTemplate();
  it("a notes block of a melodic track opens the piano roll with the pattern, the track and the block; the drum roll for the kick", () => {
    const s = apply(
      t,
      { op: "add", coll: "patterns", item: { id: "bp", kind: "midi", name: "B", lengthBeats: 4, notes: { bass: [{ id: "n1", pitch: 36, start: 0, duration: 0.25, velocity: 1, slide: false, accent: false }] } } },
      { op: "add", coll: "lanes/L1/blocks", item: { id: "bb", pattern: "bp", start: 100, length: 4, offset: 0, muted: false } },
      { op: "add", coll: "patterns", item: { id: "kp", kind: "midi", name: "K", lengthBeats: 4, notes: { kick: [{ id: "k1", pitch: 36, start: 0, duration: 0.25, velocity: 1, slide: false, accent: false }] } } },
      { op: "add", coll: "lanes/L1/blocks", item: { id: "kb", pattern: "kp", start: 110, length: 4, offset: 0, muted: false } },
    ).song;
    const roll = openTarget(s, "L1", "bb")!;
    expect(roll.kind).toBe("roll");
    expect(openBlockInRoll(roll as never)).toBe("roll");
    expect(useRoll.getState()).toMatchObject({ pattern: "bp", block: "bb", channel: "bass" });
    const drums = openTarget(s, "L1", "kb")!;
    expect(openBlockInRoll(drums as never)).toBe("drums");
    expect(useRoll.getState()).toMatchObject({ pattern: "kp", block: "kb", channel: "kick" });
    expect(useDroll.getState().view).toBe("roll");
  });
  it("the roll's playhead follows that block (its start, offset and repeats); with none it is the first block that plays the pattern, as before", () => {
    const s = apply(
      t,
      { op: "update", coll: "lanes/L1/blocks", id: "b1", patch: { start: 0, length: 16, offset: 0 } },
      { op: "add", coll: "lanes", item: { id: "L2", name: "", blocks: [{ id: "b9", pattern: "roll", start: 8, length: 8, offset: 1, muted: false }] } },
    ).song;
    expect(patternBeatAt(s, "roll", 9)).toBe(1); // the first block, as before
    expect(patternBeatAt(s, "roll", 9, "b9")).toBe(2); // 9 - 8 + 1
    expect(patternBeatAt(s, "roll", 2, "b9")).toBeUndefined(); // before that block starts
    expect(patternBeatAt(s, "roll", 9, "gone")).toBe(1); // a block that is gone: the first block
    expect(patternBeatAt(s, "roll", 9, "b1")).toBe(1);
  });
});

describe("the shape tile's menu offers Place on the playlist", () => {
  it("for a shape tile only", () => {
    const made = addShapeTile(psyTemplate(), 4)!;
    const store = createSynthStore(psyTemplate());
    store.getState().edit("add shape", made.commands!);
    let placed = 0;
    const items = surfaceMenu({ controlId: made.control!, ask: { rename: () => undefined, move: () => undefined, resize: () => undefined, cables: () => undefined, remove: () => undefined, edit: () => undefined, place: () => void placed++ }, store });
    const place = items.find((i) => i.id === "place")!;
    expect(place.label).toBe("Place on the playlist");
    place.onSelect!();
    expect(placed).toBe(1);
    const noPlace = surfaceMenu({ controlId: made.control!, ask: { rename: () => undefined, move: () => undefined, resize: () => undefined, cables: () => undefined, remove: () => undefined }, store });
    expect(noPlace.some((i) => i.id === "place")).toBe(false);
  });
});
