import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Pattern, type Song, unroll, Workspace } from "@creation-studio/synth";
import { EDITOR_VERBS } from "../../desk/editors/verbs.ts";
import { workspaceStore } from "../../desk/workspace.ts";
import { setSelection } from "../../desk/selection.ts";
import { useAudio } from "./audio.ts";
import { noteOverlaps, notesMini, peaksMini, placedOf, seams } from "./playlist.ts";
import { ClipPopover } from "./parts/ClipPopover.tsx";
import { PlaylistView } from "./parts/PlaylistView.tsx";
import { NoteOverlap, watchPlaylistClock } from "./parts/PlaylistBlock.tsx";
import { newShape } from "./shapes.ts";
import { setPlaylist } from "./playlistui.ts";
import { synthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const counts = vi.hoisted(() => ({ block: 0, auto: 0, beat: 0 }));
// Instrument inside the real memo boundary; React still decides whether the body runs.
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return { ...react, memo: (body: (props: Record<string, unknown>) => ReactNode) => react.memo(function Counted(props: Record<string, unknown>) {
    if (body.name === "PlaylistBlock") counts.block++;
    if (body.name === "AutoClip") counts.auto++;
    return body(props);
  }) };
});
vi.mock("./audio.ts", async (original) => ({ ...await original<typeof import("./audio.ts")>(), positionBeat: () => counts.beat }));

function fixture(): Song {
  const song = psyTemplate();
  song.patterns = [{ id: "phrase", name: "Phrase", kind: "midi", lengthBeats: 4, notes: { bass: [
    { id: "one", start: 0, duration: 0.5, pitch: 48, velocity: 0.8, slide: false, accent: false },
    { id: "two", start: 2, duration: 3, pitch: 60, velocity: 0.8, slide: false, accent: false },
  ] } }];
  song.lanes = [{ id: "L", name: "Notes", channel: "bass", muted: false, blocks: [
    { id: "a", pattern: "phrase", start: 0, offset: 0, length: 64, muted: false },
    { id: "b", pattern: "phrase", start: 4, offset: 0, length: 8, muted: false },
  ] }];
  return song;
}

describe("what the note miniature plays", () => {
  it("draws all sixteen repeats without stretching the source notes", () => {
    const song = fixture(), block = song.lanes[0]!.blocks[0]!;
    const dashes = notesMini(song, "phrase", 96, { ...block, patternLength: 4 });
    expect(dashes).toHaveLength(32);
    expect(dashes[0]).toEqual({ x: 0, y: 1, w: 0.5 / 64 });
    expect(dashes[2]!.x).toBe(4 / 64);
    expect(dashes.at(-1)!.x).toBe(62 / 64);
    expect(dashes.at(-1)!.w).toBe(2 / 64); // Cut at the seam, as in unroll.
    expect(seams(block, 4)).toHaveLength(15);
  });
  it("matches actual note onsets and cuts at an offset, a seam and the final partial repeat", () => {
    const song = fixture(), block = { ...song.lanes[0]!.blocks[0]!, offset: 5, length: 8.25 };
    song.lanes[0]!.blocks = [block];
    const dashes = notesMini(song, "phrase", 96, { ...block, patternLength: 4 });
    const played = unroll(song).timeline.tracks.find((t) => t.id === "bass")!.notes;
    expect(dashes.map((d) => [d.x * block.length, d.w * block.length])).toEqual(played.map((n) => [n.time - block.start, n.duration]));
    expect(dashes[0]!.x * block.length).toBe(1); // Note at pattern beat 0 is before the slice.
    expect(seams(block, 4)).toEqual([3, 7]);
  });
  it("omits muted notes and notes outside the pattern", () => {
    const song = fixture(), pattern = song.patterns[0]!;
    if (pattern.kind !== "midi") throw new Error("fixture");
    pattern.notes.bass![0]!.muted = true;
    pattern.notes.bass!.push({ id: "outside", start: 4, duration: 1, pitch: 12, velocity: 1, slide: false, accent: false });
    expect(notesMini(song, pattern.id, 96, { offset: 0, length: 8, patternLength: 4 })).toHaveLength(2);
    expect(notesMini(song, "missing")).toEqual([]);
  });
});

it("caches waveform spans and invalidates gain, block geometry, pattern revision, peaks and tempo", () => {
  const block = fixture().lanes[0]!.blocks[0]!;
  const pattern: Extract<Pattern, { kind: "audio" }> = { id: "take", name: "Take", kind: "audio", channel: "bass", asset: { id: "asset", provider: "test", sensitive: false, retention: "keep" }, srcIn: 0, lengthBeats: 4, loop: true };
  const peaks = [0.25, 1, 0.5, 0.75];
  const span = { block, pattern, duration: 4, bpm: 120 };
  const result = peaksMini(peaks, 96, span);
  expect(peaksMini(peaks, 96, { ...span, block: { ...block } })).toBe(result);
  for (const next of [
    { ...span, block: { ...block, gainDb: -6 } }, { ...span, block: { ...block, offset: 1 } },
    { ...span, block: { ...block, length: 16 } }, { ...span, pattern: { ...pattern, srcIn: 1 } },
    { ...span, bpm: 90 }, { ...span, duration: 8 },
  ]) expect(peaksMini(peaks, 96, next)).not.toBe(result);
  expect(peaksMini([...peaks], 96, span)).not.toBe(result);
  expect(peaksMini(peaks, 96, { ...span, block: { ...block, gainDb: -6 } })[0]).toBeCloseTo(result[0]! * 10 ** (-6 / 20));
});

it("hatches only note intersections on the same lane, including containment and equal starts", () => {
  const song = fixture(), a = song.lanes[0]!.blocks[0]!;
  song.lanes[0]!.blocks.push({ ...a, id: "same", length: 2 }, { ...a, id: "touch", start: 64, length: 4 });
  song.lanes.push({ ...song.lanes[0]!, id: "other", blocks: [{ ...a, id: "other-block" }] });
  const overlaps = noteOverlaps(song);
  expect(overlaps.map((o) => [o.left.block.id, o.right.block.id, o.start, o.end])).toEqual([["a", "b", 4, 12], ["a", "same", 0, 2]]);
  const html = renderToStaticMarkup(createElement(NoteOverlap, { overlap: overlaps[0]!, view: { x: 0, ppb: 20 }, index: 0 }));
  expect(html).toContain('class="cs-pl__overlap"');
  expect(html).toContain('data-ctl="playlist.overlap.a.b"');
  expect(html).toContain("left:80px;width:160px");
});

// Minimal DOM host for React's real client renderer: no browser, layout engine or new dependency.
// Geometry is a fixture; these tests count renders/updates, not frame rate or browser layout.
class HostNode extends EventTarget {
  nodeType = 1;
  namespaceURI = "http://www.w3.org/1999/xhtml";
  parentNode: HostNode | null = null;
  childNodes: HostNode[] = [];
  attributes = new Map<string, string>();
  style = { setProperty(name: string, value: string) { Object.assign(this, { [name]: value }); } } as CSSStyleDeclaration;
  ownerDocument!: HostDocument;
  clientWidth = 500;
  scrollTop = 0;
  value = "";
  private text = "";
  constructor(public tagName = "DIV") { super(); }
  get nodeName() { return this.tagName; }
  get options(): HostNode[] { return this.childNodes.filter((n) => n.tagName === "OPTION"); }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild(): HostNode | null { return this.childNodes.at(-1) ?? null; }
  get textContent(): string { return this.text + this.childNodes.map((n) => n.textContent).join(""); }
  set textContent(value: string) { this.text = value; this.childNodes = []; }
  set nodeValue(value: string) { this.text = value; }
  get nodeValue() { return this.text; }
  get dataset() { return { ctl: this.getAttribute("data-ctl") }; }
  appendChild(node: HostNode) { node.parentNode?.removeChild(node); this.childNodes.push(node); node.parentNode = this; return node; }
  removeChild(node: HostNode) { this.childNodes.splice(this.childNodes.indexOf(node), 1); node.parentNode = null; return node; }
  insertBefore(node: HostNode, before: HostNode) { node.parentNode?.removeChild(node); this.childNodes.splice(this.childNodes.indexOf(before), 0, node); node.parentNode = this; return node; }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
  setAttributeNS(_ns: string, name: string, value: string) { this.setAttribute(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  getBoundingClientRect() { return { left: 0, top: 0, bottom: 64, width: 500, height: 64 }; }
  querySelectorAll(selector: string): HostNode[] { return this.childNodes.flatMap((n) => [...(selector === ".cs-pl__blk" && n.getAttribute("class")?.split(" ").includes("cs-pl__blk") ? [n] : []), ...n.querySelectorAll(selector)]); }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
  focus() {}
}
class HostDocument extends HostNode {
  override nodeType = 9;
  documentElement: HostNode;
  body: HostNode;
  activeElement: HostNode;
  defaultView = { HTMLIFrameElement: class {}, HTMLElement: HostNode, innerWidth: 1000, innerHeight: 800, visualViewport: null };
  constructor() {
    super("#document"); this.ownerDocument = this;
    this.documentElement = this.createElement("html"); this.body = this.createElement("body");
    this.appendChild(this.documentElement); this.documentElement.appendChild(this.body); this.activeElement = this.body;
  }
  createElement(tag: string) { const el = new HostNode(tag.toUpperCase()); el.ownerDocument = this; return el; }
  createElementNS(ns: string, tag: string) { const el = this.createElement(tag); el.namespaceURI = ns; return el; }
  createTextNode(value: string) { const el = this.createElement("#text"); el.nodeType = 3; el.textContent = value; return el; }
}
let root: Root | undefined;
let container: HostNode;
const realEdit = synthStore.getState().edit;
beforeEach(() => {
  counts.block = 0; counts.auto = 0; counts.beat = 0;
  synthStore.getState().loadSong(fixture(), { sync: "memory" });
  workspaceStore.getState().load(Workspace.parse({}));
  setPlaylist({ selected: [], view: { x: 0, ppb: 20 }, tool: "select" });
});
afterEach(async () => {
  if (root) await act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
  synthStore.setState({ edit: realEdit });
  useAudio.setState({ playing: false });
});
async function mount(playing = false, content?: ReactNode) {
  vi.useFakeTimers();
  const doc = new HostDocument();
  vi.stubGlobal("document", doc); vi.stubGlobal("window", doc.defaultView);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(() => fn(0), 16));
  vi.stubGlobal("cancelAnimationFrame", (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  container = doc.createElement("div"); doc.body.appendChild(container);
  useAudio.setState({ playing });
  root = createRoot(container as unknown as HTMLElement);
  await act(() => root!.render(content ?? createElement(PlaylistView, { onOpen() {}, desktop: true })));
}
function ctl(id: string, node = container): HostNode {
  if (node.getAttribute("data-ctl") === id) return node;
  for (const child of node.childNodes) { const found = findCtl(id, child); if (found) return found; }
  throw new Error(`Missing ${id}`);
}
function findCtl(id: string, node: HostNode): HostNode | undefined {
  if (node.getAttribute("data-ctl") === id) return node;
  for (const child of node.childNodes) { const found = findCtl(id, child); if (found) return found; }
}

it("an audible playhead tick moves only its DOM layer: zero PlaylistBlock renders", async () => {
  await mount(true);
  expect(counts.block).toBeGreaterThanOrEqual(2);
  const before = counts.block;
  counts.beat = 8;
  await act(() => vi.advanceTimersByTime(96));
  expect(ctl("playlist.playhead").style.transform).toBe("translateX(160px)");
  expect(ctl("playlist.position").textContent).toBe("Bar 3");
  expect(counts.block).toBe(before);
  // A parent inspector update also retains stable block props and callbacks.
  await act(() => setPlaylist({ query: "Phrase" }));
  expect(counts.block).toBe(before);
  expect(findCtl("playlist.overlap.a.b", container)).toBeDefined();
});
it("a same-id pattern edit redraws every block using that pattern", async () => {
  await mount();
  const before = counts.block;
  await act(() => synthStore.getState().edit("Move note", [{ op: "update", coll: "patterns/phrase/notes/bass", id: "one", patch: { start: 1 } }]));
  expect(synthStore.getState().error).toBeUndefined();
  expect(counts.block - before).toBe(2);
  const svg = ctl("playlist.block.a").childNodes.find((n) => n.tagName === "SVG")!;
  expect(Number(svg.firstChild!.getAttribute("x"))).toBeCloseTo(1 / 64 * 100);
});
it("memoises AutoClip through block selection and redraws it on a shape revision", async () => {
  const song = fixture(), shape = newShape(song);
  song.shapes.push(shape);
  song.patterns.push({ id: "auto", kind: "automation", name: "Curve", lengthBeats: 4, shape: shape.id });
  song.lanes.push({ id: "auto-lane", name: "Automation", channel: null, muted: false, blocks: [{ id: "auto-block", pattern: "auto", start: 0, offset: 0, length: 16, muted: false }] });
  synthStore.getState().loadSong(song, { sync: "memory" });
  await mount(true);
  const before = counts.auto;
  expect(before).toBeGreaterThan(0);
  await act(() => setPlaylist({ selected: ["auto-block"] }));
  expect(counts.auto).toBe(before);
  counts.beat = 4;
  await act(() => vi.advanceTimersByTime(96));
  expect(counts.auto).toBe(before);
  const current = synthStore.getState().song;
  await act(() => synthStore.setState({ song: { ...current, shapes: current.shapes.map((s) => s.id === shape.id ? { ...s, layers: s.layers.map((l) => ({ ...l, points: l.points.map((p) => ({ ...p, value: 0.5 })) })) } : s) } }));
  expect(counts.auto).toBe(before + 1);
});
it("measures the popover anchor once, including when clip properties change", async () => {
  const song = fixture(), block = song.lanes[0]!.blocks[0]!;
  song.patterns = [{ id: "phrase", name: "Take", kind: "audio", lengthBeats: 4, channel: "bass", srcIn: 0, loop: true, asset: { id: "asset", provider: "test", sensitive: false, retention: "keep" } }];
  const measure = vi.fn(() => ({ left: 50, bottom: 100 }));
  const anchor = { getBoundingClientRect: measure } as unknown as HTMLElement;
  const props = { song, lane: "L", block: block.id, anchor, onClose() {}, edit() {}, onBake() {} };
  await mount(false, createElement(ClipPopover, props));
  expect(measure).toHaveBeenCalledTimes(1);
  const changed = { ...song, lanes: [{ ...song.lanes[0]!, blocks: [{ ...block, gainDb: -6 }] }] };
  await act(() => root!.render(createElement(ClipPopover, { ...props, song: changed })));
  expect(measure).toHaveBeenCalledTimes(1);
});
it("Split into repeats sends one envelope with the requested prefix, and one undo restores the original", () => {
  const before = structuredClone(synthStore.getState().song.lanes);
  synthStore.setState({ sync: "server" });
  EDITOR_VERBS["clip.split-repeats"]!({ kind: "clip", lane: "L", block: "a" });
  const state = synthStore.getState();
  expect(state.error).toBeUndefined();
  expect(state.pending).toHaveLength(1);
  expect(state.pending[0]!.commands).toEqual([{ op: "split_into_repeats", lane: "L", block: "a", idPrefix: expect.stringMatching(/^repeats-[0-9a-f-]+$/) }]);
  expect(state.undoStack).toHaveLength(1);
  expect(placedOf(state.song)).toHaveLength(17);
  state.undo();
  expect(synthStore.getState().song.lanes).toEqual(before);
});
it("Split into repeats ignores a clip no longer than its pattern", () => {
  const song = fixture(); song.lanes[0]!.blocks = [{ ...song.lanes[0]!.blocks[0]!, length: 4 }];
  synthStore.getState().loadSong(song, { sync: "memory" });
  setSelection({ lane: "L", pattern: "phrase" });
  EDITOR_VERBS["clip.split-repeats"]!({ kind: "clip", lane: "L", block: "a" });
  expect(synthStore.getState().undoStack).toHaveLength(0);
});
it("hides the clock completely and watches stopped seeks only at the slow cadence", () => {
  vi.useFakeTimers();
  const read = vi.fn();
  expect(watchPlaylistClock(read, false, true)).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
  const stop = watchPlaylistClock(read, true, false);
  expect(read).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(200);
  expect(read).toHaveBeenCalledTimes(3);
  stop?.(); expect(vi.getTimerCount()).toBe(0);
});
