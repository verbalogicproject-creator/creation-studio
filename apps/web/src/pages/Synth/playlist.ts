// The playlist's model (task B20): blocks on free lanes, as plain functions over a Song and the commands that edit it. No DOM, no React. The song already holds all of
// it: `song.lanes[].blocks[]` place a pattern (notes, audio or modulation) at a start, for a length, from an offset; a block longer than its pattern repeats it.
// The gesture machine is playlistgesture.ts (one finger), the view is parts/PlaylistView.tsx.
//
// Rules of the model: a block never starts before beat 0 and is never shorter than the snap step; painting never stacks (a copy that would land on an occupied span
// of its lane is skipped); a block may overlap another on purpose (a move or a resize can), as the format allows. Every edit is ONE envelope.
import { bpmAt, curveAt, instrumentRoot, snapBeat, type Block, type ClipFade, type Command, type Pattern, type Shape, type Song } from "@creation-studio/synth";
import { channelCap } from "./tracks.ts";
import { beatsPerBar, freshIds, midiPattern, TICK } from "./roll.ts";

export type Kind = "notes" | "audio" | "modulation";
export const KINDS: readonly { id: Kind | "all"; label: string }[] = [{ id: "all", label: "All" }, { id: "notes", label: "Notes" }, { id: "audio", label: "Audio" }, { id: "modulation", label: "Modulation" }];
export const kindOf = (p: Pattern): Kind => (p.kind === "midi" ? "notes" : p.kind === "audio" ? "audio" : "modulation");

// ---------- the view: scroll and zoom (time only; the lanes scroll with the page) ----------

/** The beat at the left edge of the lanes, and pixels per beat. */
export type PView = { x: number; ppb: number };
export const PPB_RANGE = { min: 4, max: 160 } as const;
export const LANE_H = 64;
export const HEAD_W = 76;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const xOfBeat = (v: PView, beat: number): number => (beat - v.x) * v.ppb;
export const beatAtX = (v: PView, x: number): number => v.x + x / v.ppb;
export const laneAtY = (y: number, lanes: number): number => clamp(Math.floor(y / LANE_H), 0, Math.max(0, lanes - 1));

/** Keep the view inside the song: not before beat 0, not further than a bar past the end. */
export function clampPView(v: PView, o: { width: number; lengthBeats: number }): PView {
  const ppb = clamp(v.ppb, PPB_RANGE.min, PPB_RANGE.max);
  return { ppb, x: clamp(v.x, 0, Math.max(0, o.lengthBeats - o.width / ppb)) };
}
/** Scroll by pixels (two fingers dragging, a wheel). */
export const panPView = (v: PView, dx: number): PView => ({ ...v, x: v.x + dx / v.ppb });
/** Zoom about a pixel position (the +/− keys, ctrl and wheel). */
export function zoomPView(v: PView, factor: number, aboutX: number): PView {
  const ppb = clamp(v.ppb * factor, PPB_RANGE.min, PPB_RANGE.max);
  const beat = v.x + aboutX / v.ppb;
  return { ppb, x: beat - aboutX / ppb };
}
/** The view after two fingers moved from (a0, b0) to (a1, b1): the spread zooms, the midpoint carries the time under it. x pixels only. */
export function pinchPView(start: PView, a0: number, b0: number, a1: number, b1: number): PView {
  const d0 = Math.max(24, Math.abs(a0 - b0)), d1 = Math.abs(a1 - b1);
  const ppb = clamp(start.ppb * (d1 / d0), PPB_RANGE.min, PPB_RANGE.max);
  const beat = start.x + (a0 + b0) / 2 / start.ppb;
  return { ppb, x: beat - (a1 + b1) / 2 / ppb };
}
/** A first view: pixel width shows about four bars. */
export const initialPView = (song: Song, width: number): PView => ({ x: 0, ppb: clamp(width / (beatsPerBar(song) * 4), PPB_RANGE.min, PPB_RANGE.max) });

// ---------- snap, bars ----------

export type SnapId = "auto" | "bar" | "beat" | "1/8" | "1/16";
/** A fixed grid (what "auto" resolves to). */
export type GridId = Exclude<SnapId, "auto">;
export const SNAPS: readonly { id: SnapId; label: string }[] = [{ id: "auto", label: "Auto" }, { id: "bar", label: "Bar" }, { id: "beat", label: "Beat" }, { id: "1/8", label: "1/8" }, { id: "1/16", label: "1/16" }];
/** The grid that follows the zoom: bars when zoomed out, then beats, then eighths, then sixteenths when zoomed right in. By pixels per beat, so it holds at any width. */
export const AUTO_GRID: readonly { below: number; id: GridId }[] = [{ below: 24, id: "bar" }, { below: 56, id: "beat" }, { below: 110, id: "1/8" }, { below: Infinity, id: "1/16" }];
export const autoGrid = (ppb: number): GridId => AUTO_GRID.find((g) => ppb < g.below)!.id;
/** The fixed grid a snap setting means at this zoom ("auto" follows `ppb`; without a zoom it is the bar). */
export const gridOf = (id: SnapId, ppb?: number): GridId => (id !== "auto" ? id : ppb === undefined ? "bar" : autoGrid(ppb));
export const GRID_LABEL: Record<GridId, string> = { bar: "Bar", beat: "Beat", "1/8": "1/8", "1/16": "1/16" };
export const snapStep = (song: Song, id: SnapId, ppb?: number): number => {
  const g = gridOf(id, ppb);
  return g === "bar" ? beatsPerBar(song) : g === "beat" ? 1 : g === "1/8" ? 0.5 : 0.25;
};
/** With Alt held the snap is off: the step is one tick of the song's own grid. */
export const FREE_STEP = TICK;
/** The nearest multiple of `step`, never negative, on the 1/960 grid. */
export const snapTo = (beat: number, step: number): number => Math.max(0, snapBeat(Math.round(beat / step) * step));
export const floorTo = (beat: number, step: number): number => Math.max(0, snapBeat(Math.floor(beat / step + 1e-9) * step));
export const barOf = (song: Song, beat: number): number => Math.floor(beat / beatsPerBar(song) + 1e-9) + 1;
export const beatOfBar = (song: Song, bar: number): number => (bar - 1) * beatsPerBar(song);
/** "Bar 5" for a position, "Bar 5, beat 3" when it is not on a bar line. */
export function positionText(song: Song, beat: number): string {
  const bpb = beatsPerBar(song), bar = Math.floor(beat / bpb + 1e-9);
  const inside = beat - bar * bpb;
  return inside < 1e-6 ? `Bar ${bar + 1}` : `Bar ${bar + 1}, beat ${Math.floor(inside + 1e-9) + 1}`;
}

// ---------- reading the song ----------

/** A block with the lane it is on (the unit the gesture machine works with). */
export type Placed = { lane: string; block: Block };
export const placedOf = (song: Song): Placed[] => song.lanes.flatMap((l) => l.blocks.map((block) => ({ lane: l.id, block })));
export const blockEnd = (b: Pick<Block, "start" | "length">): number => b.start + b.length;
export const patternOf = (song: Song, id: string): Pattern | undefined => song.patterns.find((p) => p.id === id);

/** The end of the arrangement: the last block (or the song's end handle when set, which can also be shorter), the loop's end, and at least four bars. Where the view stops scrolling. */
export function songLength(song: Song): number {
  return Math.max(4 * beatsPerBar(song), song.loop.end, ...placedOf(song).map((p) => blockEnd(p.block)), song.lengthBeats ?? 0);
}

/** Where a block's pattern starts over inside it (absolute beats strictly inside the block): the seams drawn on it. */
export function seams(block: Block, patternLength: number): number[] {
  if (!(patternLength > 0)) return [];
  const out: number[] = [];
  const end = blockEnd(block);
  for (let at = block.start + (patternLength - block.offset % patternLength); at < end - TICK; at += patternLength) out.push(snapBeat(at));
  return out;
}

/** What a pattern is called on its block. */
export const patternName = (song: Song, id: string): string => patternOf(song, id)?.name || id;

/** The track a notes pattern is mostly for (the channel with the most notes), for the block's colour and for opening it. */
export function dominantChannel(song: Song, pattern: Pattern): string | undefined {
  if (pattern.kind === "audio") return pattern.channel;
  if (pattern.kind !== "midi") return undefined;
  return Object.entries(pattern.notes).filter(([id]) => song.channels.some((c) => c.id === id)).sort((a, b) => b[1].length - a[1].length)[0]?.[0];
}

/** Track keys include empty notes clips, which still belong to their instrument. */
export function patternChannels(song: Song, pattern: Pattern): string[] {
  return song.channels.filter((c) => pattern.kind === "midi" ? pattern.notes[c.id] !== undefined : pattern.kind === "audio" && pattern.channel === c.id).map((c) => c.id);
}
export function clipChannel(song: Song, pattern: Pattern, lane?: string): string | undefined {
  const channels = patternChannels(song, pattern);
  return channels.length === 1 ? channels[0] : song.lanes.find((l) => l.id === lane)?.channel ?? dominantChannel(song, pattern);
}
export function clipAppearance(song: Song, pattern: Pattern) {
  const channels = patternChannels(song, pattern);
  const colours = channels.map((id) => { const i = song.channels.findIndex((c) => c.id === id); return channelCap(song.channels[i]!, i); });
  const dominant = dominantChannel(song, pattern);
  return { name: channels.length === 1 ? song.channels.find((c) => c.id === channels[0])!.name : pattern.name || pattern.id,
    colour: colours[channels.indexOf(dominant ?? "")] ?? colours[0], stripes: channels.length > 1 ? colours : [] };
}

// ---------- miniatures ----------

export type Dash = { x: number; y: number; w: number };
/** Dashes over the real block span. Like unroll(), slices skip notes whose onset is before the offset,
 * and notes end at the pattern seam or block end. `max` limits source notes per repeat, never repeats. */
export function notesMini(song: Pick<Song, "patterns">, patternId: string, max = 96, span?: { offset: number; length: number; patternLength: number }): Dash[] {
  const p = song.patterns.find((p) => p.id === patternId);
  if (p?.kind !== "midi") return [];
  const all = Object.values(p.notes).flat().filter((n) => !n.muted && n.start < p.lengthBeats);
  if (all.length === 0) return [];
  const length = span?.length ?? p.lengthBeats, offset = span?.offset ?? 0, period = span?.patternLength ?? p.lengthBeats;
  if (!(length > 0 && period > 0)) return [];
  const hi = Math.max(...all.map((n) => n.pitch)), lo = Math.min(...all.map((n) => n.pitch));
  const out: Dash[] = [], source = all.slice(0, max);
  for (let k = Math.floor(offset / period); k < Math.ceil((offset + length) / period); k++) {
    const origin = k * period - offset;
    for (const n of source) {
      const at = origin + n.start;
      if (at < 0 || at >= length) continue;
      const end = Math.min(at + n.duration, origin + period, length);
      out.push({ x: at / length, y: hi === lo ? 0.5 : (hi - n.pitch) / (hi - lo), w: (end - at) / length });
    }
  }
  return out;
}
// Immutable song shapes are revisions. Weak keys release old undo revisions; each revision keeps a bounded span cache.
const modMiniCache = new WeakMap<Shape, Map<string, number[]>>();
/** Real clip span, including slices and repeats. Pattern length owns the block clock. */
export function modMini(shape: Shape | undefined, n = 32, span?: { offset: number; length: number; patternLength: number }): number[] {
  const layer = shape?.layers.find((l) => !l.muted) ?? shape?.layers[0];
  if (!shape || !layer || !layer.points.length || n < 1) return [];
  const offset = span?.offset ?? 0, length = span?.length ?? shape.lengthBeats, patternLength = span?.patternLength ?? shape.lengthBeats;
  const key = `${n}/${offset}/${length}/${patternLength}`;
  let cache = modMiniCache.get(shape);
  if (!cache) { cache = new Map(); modMiniCache.set(shape, cache); }
  const cached = cache.get(key);
  if (cached) return cached;
  const values = Array.from({ length: n }, (_, i) => {
    const at = offset + i / Math.max(1, n - 1) * length;
    // Right edge is the left limit of the exclusive block end, not the next repetition's first sample.
    const beat = span ? (((at - (i === n - 1 && i > 0 ? 1e-9 : 0)) % patternLength) + patternLength) % patternLength : at;
    return curveAt(layer.points, beat, shape.lengthBeats, false);
  });
  if (cache.size >= 64) cache.delete(cache.keys().next().value!);
  cache.set(key, values);
  return values;
}
// A peak array and pattern object are immutable revisions. Old assets/revisions are weakly held;
// a bounded span cache covers blocks, gain, offsets, duration and tempo without retaining drag history.
const peaksMiniCache = new WeakMap<readonly number[], { top: number; patterns: WeakMap<Pattern, Map<string, number[]>> }>();
/** Peaks (0..1) of an audio take, resampled to `n` bars. */
export function peaksMini(peaks: readonly number[] | undefined, n = 48, span?: { block: Block; pattern: Extract<Pattern, { kind: "audio" }>; duration: number; bpm: number }): number[] {
  if (peaks === undefined || peaks.length === 0) return [];
  let cache = peaksMiniCache.get(peaks);
  if (!cache) {
    let top = 1e-9;
    for (const peak of peaks) top = Math.max(top, peak);
    cache = { top, patterns: new WeakMap() };
    peaksMiniCache.set(peaks, cache);
  }
  const { top } = cache;
  let spans: Map<string, number[]> | undefined;
  let key = "";
  if (span) {
    spans = cache.patterns.get(span.pattern);
    if (!spans) { spans = new Map(); cache.patterns.set(span.pattern, spans); }
    const { block: b, duration, bpm } = span;
    key = `${n}/${b.id}/${b.start}/${b.offset}/${b.length}/${b.gainDb ?? 0}/${duration}/${bpm}`;
    const hit = spans.get(key);
    if (hit) return hit;
  }
  const values = Array.from({ length: n }, (_, i) => {
    if (!span) return (peaks[Math.min(peaks.length - 1, Math.floor(i / n * peaks.length))] ?? 0) / top;
    const { block, pattern: p, duration, bpm } = span;
    if (!(duration > 0)) return 0;
    const local = block.offset % p.lengthBeats + i / n * block.length;
    if (!p.loop && local >= p.lengthBeats) return 0;
    const beat = local % p.lengthBeats;
    const secondsPerBeat = p.stretch ? 60 / p.stretch.sourceBpm * (p.stretch.mode === "stretch" ? 1 : 2 ** (p.stretch.semitones / 12)) : 60 / bpm;
    const lo = Math.min(duration, p.srcIn), hi = Math.min(duration, p.srcOut ?? duration), width = hi - lo;
    if (!(width > 0)) return 0;
    const elapsed = beat * secondsPerBeat;
    if (!p.loop && elapsed >= width) return 0;
    const seconds = lo + (p.loop ? elapsed % width : elapsed);
    return (peaks[Math.min(peaks.length - 1, Math.floor(seconds / duration * peaks.length))] ?? 0) / top * 10 ** ((block.gainDb ?? 0) / 20);
  });
  if (spans) {
    if (spans.size >= 128) spans.delete(spans.keys().next().value!);
    spans.set(key, values);
  }
  return values;
}

/** Geometry shared by the drawn gain line and the DOM-free hit test (lane-relative pixels). */
export const clipGainY = (gainDb = 0): number => 22 + (12 - gainDb) / 72 * 32;
export const clipGainDb = (gainDb: number): number => Math.round(clamp(gainDb, -60, 12) * 10) / 10;
export type ClipLevelChange = Pick<Extract<Command, { op: "set_clip_fades" }>, "gainDb" | "fadeIn" | "fadeOut">;
export function clipLevelCommand(lane: string, block: string, change: ClipLevelChange): Command {
  return { op: "set_clip_fades", lane, block, ...change, ...(change.gainDb === 0 ? { gainDb: null } : {}) };
}
/** Zero means no fade, and changing one handle leaves room for the other. */
export function clipFade(block: Block, side: "fadeIn" | "fadeOut", beats: number, curve = block[side]?.curve ?? "lin"): ClipFade | null {
  const room = Math.min(4096, Math.max(0, block.length - (block[side === "fadeIn" ? "fadeOut" : "fadeIn"]?.beats ?? 0)));
  const length = Math.min(room, snapBeat(Math.max(0, beats)));
  return length > 0 ? { beats: length, curve } : null;
}
/** Display only: the engine owns the audible envelope. */
export function fadeValue(at: number, curve: ClipFade["curve"] = "lin"): number {
  const t = clamp(at, 0, 1);
  return curve === "eq" ? Math.sin(t * Math.PI / 2) : curve === "exp" ? t * t : t;
}
export function fadePoints(fade: ClipFade, side: "fadeIn" | "fadeOut", width = 100, height = 40): string {
  return Array.from({ length: 33 }, (_, i) => `${i / 32 * width},${height * (1 - fadeValue(side === "fadeIn" ? i / 32 : 1 - i / 32, fade.curve))}`).join(" ");
}
export type ClipOverlap = { left: Placed; right: Placed; start: number; end: number };
export function crossfadePoints(overlap: ClipOverlap, side: "left" | "right", width: number): string {
  const block = overlap[side].block, fade = side === "left" ? block.fadeOut : block.fadeIn;
  return Array.from({ length: 33 }, (_, i) => {
    const beat = overlap.start + i / 32 * (overlap.end - overlap.start);
    const at = side === "left" ? blockEnd(block) - beat : beat - block.start;
    return `${i / 32 * width},${40 * (1 - (fade ? fadeValue(at / fade.beats, fade.curve) : 1))}`;
  }).join(" ");
}
/** A crossfade needs staggered starts AND ends: a contained clip has no pair of meeting outer edges. */
export function audioOverlaps(song: Song, blocks = placedOf(song)): ClipOverlap[] {
  const audio = blocks.filter((p) => patternOf(song, p.block.pattern)?.kind === "audio");
  const out: ClipOverlap[] = [];
  for (const left of audio) for (const right of audio) {
    if (left.lane !== right.lane || left.block.start >= right.block.start || blockEnd(left.block) >= blockEnd(right.block) || blockEnd(left.block) <= right.block.start) continue;
    out.push({ left, right, start: right.block.start, end: blockEnd(left.block) });
  }
  return out;
}
/** Every intersecting pair of note clips, including containment and identical starts. Touching edges do not overlap. */
export function noteOverlaps(song: Song, blocks = placedOf(song)): ClipOverlap[] {
  const notes = blocks.filter((p) => patternOf(song, p.block.pattern)?.kind === "midi");
  const out: ClipOverlap[] = [];
  for (let i = 0; i < notes.length; i++) for (let j = i + 1; j < notes.length; j++) {
    const left = notes[i]!, right = notes[j]!;
    if (left.lane !== right.lane) continue;
    const start = Math.max(left.block.start, right.block.start), end = Math.min(blockEnd(left.block), blockEnd(right.block));
    if (end > start) out.push({ left, right, start, end });
  }
  return out;
}
/** Two domain commands, one caller-owned envelope. Outer fades fit alongside the new overlap. */
export function crossfadeCommands(overlap: ClipOverlap): Command[] {
  const beats = snapBeat(overlap.end - overlap.start), fade = { beats, curve: "eq" as const };
  return [clipLevelCommand(overlap.left.lane, overlap.left.block.id, { fadeIn: clipFade({ ...overlap.left.block, fadeOut: fade }, "fadeIn", overlap.left.block.fadeIn?.beats ?? 0), fadeOut: fade }),
    clipLevelCommand(overlap.right.lane, overlap.right.block.id, { fadeIn: fade, fadeOut: clipFade({ ...overlap.right.block, fadeIn: fade }, "fadeOut", overlap.right.block.fadeOut?.beats ?? 0) })];
}

export const audioClipBpm = (song: Song, block: Block): number => bpmAt(song.tempo, block.start);

// ---------- commands ----------

const allBlockIds = (song: Song, extra: readonly Placed[] = []) => [...placedOf(song).map((p) => p.block.id), ...extra.map((p) => p.block.id)];
const newIds = (song: Song, count: number, extra: readonly Placed[] = []) => freshIds(allBlockIds(song, extra), count, "b");

/**
 * The commands that turn the blocks `before` into the blocks `after` (the gesture machine's two lists, or a menu action's): a removed block is removed, a new one is
 * added, a block on another lane is removed there and added to the new one, a changed one is updated. ONE envelope.
 */
export function diffBlocks(before: readonly Placed[], after: readonly Placed[]): Command[] {
  const was = new Map(before.map((p) => [p.block.id, p]));
  const now = new Map(after.map((p) => [p.block.id, p]));
  const out: Command[] = [];
  for (const p of before) if (!now.has(p.block.id) || now.get(p.block.id)!.lane !== p.lane) out.push({ op: "remove", coll: `lanes/${p.lane}/blocks`, id: p.block.id });
  for (const p of after) {
    const old = was.get(p.block.id);
    if (old === undefined || old.lane !== p.lane) out.push({ op: "add", coll: `lanes/${p.lane}/blocks`, item: { ...p.block } });
    else {
      const patch: Record<string, unknown> = {};
      for (const k of ["pattern", "start", "length", "offset", "muted"] as const) if (old.block[k] !== p.block[k]) patch[k] = p.block[k];
      if (Object.keys(patch).length > 0) out.push({ op: "update", coll: `lanes/${p.lane}/blocks`, id: p.block.id, patch });
      const levels: ClipLevelChange = {};
      for (const k of ["gainDb", "fadeIn", "fadeOut"] as const) {
        if (JSON.stringify(old.block[k]) !== JSON.stringify(p.block[k])) Object.assign(levels, { [k]: p.block[k] ?? null });
      }
      if (Object.keys(levels).length) out.push(clipLevelCommand(p.lane, p.block.id, levels));
    }
  }
  return out;
}

/** Does [a0, a1) overlap [b0, b1)? */
const overlaps = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 - TICK / 2 && b0 < a1 - TICK / 2;

/**
 * Paint a pattern on a lane from `from` to `to` (beats): copies of one pass of the pattern, end to end from the snapped start. A tap (`to` at or before the first copy's
 * end) places one. A copy that would overlap a block already on the lane (or a copy just placed) is SKIPPED, so painting never stacks. Ids are fresh.
 */
export function paintBlocks(song: Song, lane: string, pattern: { id: string; length: number }, from: number, to: number, step: number, taken: readonly Placed[] = []): Placed[] {
  const len = pattern.length;
  if (!(len > 0)) return [];
  const start0 = floorTo(from, step);
  const count = Math.max(1, Math.floor((Math.max(to, start0) - start0) / len) + 1);
  const there = [...placedOf(song), ...taken].filter((p) => p.lane === lane).map((p) => [p.block.start, blockEnd(p.block)] as const);
  const made: Placed[] = [];
  const ids = newIds(song, count, taken);
  let used = 0;
  for (let i = 0; i < count; i++) {
    const s = snapBeat(start0 + i * len);
    if (there.some(([a, b]) => overlaps(s, s + len, a, b))) continue;
    there.push([s, s + len]);
    made.push({ lane, block: { id: ids[used++]!, pattern: pattern.id, start: s, length: len, offset: 0, muted: false } });
  }
  return made;
}

/** Move blocks by `dBeats` and `dLanes` (lane indices into `lanes`): never before beat 0 (the whole group stops together), never off the lanes. */
export function moveBlocks(blocks: readonly Placed[], ids: readonly string[], dBeats: number, dLanes: number, lanes: readonly string[]): Placed[] {
  const picked = blocks.filter((p) => ids.includes(p.block.id));
  const minStart = Math.min(...picked.map((p) => p.block.start));
  const d = Math.max(dBeats, -minStart);
  const lo = Math.min(...picked.map((p) => lanes.indexOf(p.lane))), hi = Math.max(...picked.map((p) => lanes.indexOf(p.lane)));
  const dl = Math.max(-lo, Math.min(lanes.length - 1 - hi, dLanes));
  return blocks.map((p) => (ids.includes(p.block.id) ? { lane: lanes[lanes.indexOf(p.lane) + dl] ?? p.lane, block: { ...p.block, start: snapBeat(p.block.start + d) } } : p));
}

/** Change the length of blocks by `dBeats`: never shorter than `minLength`. A block longer than its pattern repeats it (seams). */
export function resizeBlocks(blocks: readonly Placed[], ids: readonly string[], dBeats: number, minLength: number): Placed[] {
  return blocks.map((p) => {
    if (!ids.includes(p.block.id)) return p;
    const block = { ...p.block, length: Math.max(minLength, snapBeat(p.block.length + dBeats)) };
    if (block.fadeIn) block.fadeIn = { ...block.fadeIn, beats: Math.min(block.fadeIn.beats, block.length) };
    if (block.fadeOut) {
      const fade = clipFade(block, "fadeOut", block.fadeOut.beats);
      if (fade) block.fadeOut = fade; else delete block.fadeOut;
    }
    return { ...p, block };
  });
}

export const deleteBlocks = (blocks: readonly Placed[], ids: readonly string[]): Placed[] => blocks.filter((p) => !ids.includes(p.block.id));
export const muteBlocks = (blocks: readonly Placed[], ids: readonly string[], muted: boolean): Placed[] => blocks.map((p) => (ids.includes(p.block.id) ? { ...p, block: { ...p.block, muted } } : p));

/** Copies of blocks placed to the right of the group (the whole group's span after its end), on the same lanes. Returns the new list and the new ids. */
export function duplicateBlocks(song: Song, blocks: readonly Placed[], ids: readonly string[]): { blocks: Placed[]; ids: string[] } {
  const picked = blocks.filter((p) => ids.includes(p.block.id));
  if (picked.length === 0) return { blocks: [...blocks], ids: [] };
  const from = Math.min(...picked.map((p) => p.block.start)), to = Math.max(...picked.map((p) => blockEnd(p.block)));
  const fresh = newIds(song, picked.length, blocks);
  const copies = picked.map((p, i): Placed => ({ lane: p.lane, block: { ...p.block, id: fresh[i]!, start: snapBeat(p.block.start + (to - from)) } }));
  return { blocks: [...blocks, ...copies], ids: fresh };
}

/** "Make unique": the block gets its own copy of its pattern (the `make_unique` command). undefined when there is no such block. */
export function makeUniqueBlock(song: Song, laneId: string, blockId: string): { command: Command; pattern: string } | undefined {
  const lane = song.lanes.find((l) => l.id === laneId), block = lane?.blocks.find((b) => b.id === blockId);
  if (lane === undefined || block === undefined) return undefined;
  const pattern = freshIds(song.patterns.map((p) => p.id), 1, "p")[0]!;
  return { command: { op: "make_unique", lane: laneId, block: blockId, newPattern: pattern }, pattern };
}
/** How many blocks play a pattern. */
export const blocksUsing = (song: Song, patternId: string): number => placedOf(song).filter((p) => p.block.pattern === patternId).length;

// ---------- lanes ----------

const freshLaneId = (song: Song) => freshIds(song.lanes.map((l) => l.id), 1, "L")[0]!;
/** A new empty lane at `index` (0 = above all). Lanes are an ordered list, so the lanes from there on are removed and added back after it (blocks and all): ONE envelope. */
export function addLaneCommands(song: Song, index: number, name = ""): { commands: Command[]; id: string } {
  const at = Math.max(0, Math.min(song.lanes.length, index));
  const id = freshLaneId(song);
  const after = song.lanes.slice(at);
  return {
    id,
    commands: [
      ...after.map((l): Command => ({ op: "remove", coll: "lanes", id: l.id })),
      { op: "add", coll: "lanes", item: { id, name, blocks: [] } },
      ...after.map((l): Command => ({ op: "add", coll: "lanes", item: structuredClone(l) })),
    ],
  };
}
export const renameLaneCommand = (song: Song, laneId: string, name: string): Command | undefined => (song.lanes.some((l) => l.id === laneId) ? { op: "update", coll: "lanes", id: laneId, patch: { name: name.trim().slice(0, 40) } } : undefined);
/** Delete a lane with its blocks (patterns stay). */
export const deleteLaneCommand = (song: Song, laneId: string): Command | undefined => (song.lanes.some((l) => l.id === laneId) ? { op: "remove", coll: "lanes", id: laneId } : undefined);
/** Mute or unmute a lane (`muted` on the lane: it plays none of its blocks, and its blocks keep their own mute). */
export const muteLaneCommand = (song: Song, laneId: string, muted = !song.lanes.find((l) => l.id === laneId)?.muted): Command | undefined =>
  (song.lanes.some((l) => l.id === laneId) ? { op: "update", coll: "lanes", id: laneId, patch: { muted } } : undefined);
/**
 * Move a lane to place `to` (0 = top) in the list: the lane is removed and added back at that index with all its blocks, in ONE envelope (the generic `remove` and `add`
 * with an index; there is no move command). Undefined when the lane is unknown or already there. `to` is clamped to the list.
 */
export function moveLaneCommands(song: Song, laneId: string, to: number): Command[] | undefined {
  const from = song.lanes.findIndex((l) => l.id === laneId);
  const at = Math.max(0, Math.min(song.lanes.length - 1, Math.round(to)));
  if (from < 0 || from === at) return undefined;
  return [{ op: "remove", coll: "lanes", id: laneId }, { op: "add", coll: "lanes", item: structuredClone(song.lanes[from]!), index: at }];
}
/** A lane's name, or "Lane 3" by its place. */
export const laneName = (song: Song, laneId: string): string => {
  const i = song.lanes.findIndex((l) => l.id === laneId);
  return song.lanes[i]?.name || `Lane ${i + 1}`;
};

// ---------- the loop ----------

/** Set the loop's region (beats, snapped by the caller): ONE command; the end stays after the start. */
export function loopRegionCommand(song: Song, start: number, end: number, step: number): Command {
  const s = snapTo(start, step), e = Math.max(s + step, snapTo(end, step));
  return { op: "set", field: "loop", value: { ...song.loop, start: s, end: e } };
}

// ---------- the pattern strip ----------

/**
 * The patterns the strip lists: the kind filter and the search together. The search is words: each word must be found in the pattern's name, its id or its kind's
 * label ("drum notes" finds the notes patterns with "drum" in the name), whatever the case.
 */
export function stripPatterns(song: Song, kind: Kind | "all", query = ""): Pattern[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w !== "");
  return song.patterns.filter((p) => {
    if (kind !== "all" && kindOf(p) !== kind) return false;
    const hay = `${p.name} ${p.id} ${kindOf(p)} ${KINDS.find((k) => k.id === kindOf(p))?.label ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

// ---------- opening a block ----------

export type OpenTarget =
  | { kind: "roll"; pattern: string; channel: string | undefined; lane: string; block: string }
  | { kind: "drums"; pattern: string; channel: string | undefined; lane: string; block: string }
  | { kind: "shape"; shape: string; pattern: string; lane: string; block: string }
  | { kind: "audio"; pattern: string; lane: string; block: string };

/** Which editor a block opens, and on what: the piano roll (a melodic track) or the drum roll (the kick or the Drum Kit) for notes, the shape editor for a modulation block, the take's settings for audio. */
export function openTarget(song: Song, laneId: string, blockId: string): OpenTarget | undefined {
  const block = song.lanes.find((l) => l.id === laneId)?.blocks.find((b) => b.id === blockId);
  const pattern = block === undefined ? undefined : patternOf(song, block.pattern);
  if (block === undefined || pattern === undefined) return undefined;
  const at = { pattern: pattern.id, lane: laneId, block: blockId };
  if (pattern.kind === "audio") return { kind: "audio", ...at };
  if (pattern.kind === "automation") return { kind: "shape", shape: pattern.shape, ...at };
  const channel = clipChannel(song, pattern, laneId);
  const head = instrumentRoot(song.channels.find((c) => c.id === channel)?.instrument)?.module.id;
  return { kind: head === "kick" || head === "drumkit" ? "drums" : "roll", channel, ...at };
}

// ---------- "Place on the playlist" (a shape tile) ----------

/** The lane named "Modulation" (the first one), or a new lane's id when there is none. */
export const MODULATION_LANE = "Modulation";

/**
 * Place a shape on the playlist as a modulation block: the shape's clock becomes `blocks` (it only acts inside its blocks), an automation pattern names it, and a block of
 * one pass of the shape's length goes on the lane "Modulation" (made when there is none) at the first free bar. ONE envelope. `changesClock` says the shape had another
 * clock (the page asks before it does that). undefined when the shape is not in the song.
 */
export function placeShapeCommands(song: Song, shapeId: string): { commands: Command[]; changesClock: boolean; pattern: string; lane: string; block: string } | undefined {
  const shape = song.shapes.find((s) => s.id === shapeId);
  if (shape === undefined) return undefined;
  const pattern = freshIds(song.patterns.map((p) => p.id), 1, "m")[0]!;
  const existing = song.lanes.find((l) => l.name === MODULATION_LANE);
  const lane = existing?.id ?? freshLaneId(song);
  const block = newIds(song, 1)[0]!;
  const bar = beatsPerBar(song);
  const end = Math.max(0, ...(existing?.blocks ?? []).map((b) => blockEnd(b)));
  const start = Math.max(0, Math.ceil(end / bar - 1e-9)) * bar;
  const commands: Command[] = [];
  const changesClock = shape.clock.kind !== "blocks";
  if (changesClock) commands.push({ op: "update", coll: "shapes", id: shapeId, patch: { clock: { kind: "blocks" } } });
  commands.push({ op: "add", coll: "patterns", item: { id: pattern, kind: "automation", name: shape.name || "Modulation", lengthBeats: shape.lengthBeats, shape: shapeId } });
  if (existing === undefined) commands.push({ op: "add", coll: "lanes", item: { id: lane, name: MODULATION_LANE, blocks: [] } });
  commands.push({ op: "add", coll: `lanes/${lane}/blocks`, item: { id: block, pattern, start, length: shape.lengthBeats, offset: 0, muted: false } });
  return { commands, changesClock, pattern, lane, block };
}

// ---------- time selection (workspace-owned; never a song edit) ----------
export type TimeRange = { start: number; end: number };
/** Ruler endpoints in either direction, snapped to the playlist grid. A tap has no range. */
export function rangeFromDrag(a: number, b: number, step: number): TimeRange | undefined {
  const start = snapTo(Math.min(a, b), step), end = snapTo(Math.max(a, b), step);
  return end > start ? { start, end } : undefined;
}
export type RangeAction = "duplicate" | "clear" | "clear-track" | "slice" | "insert-time" | "delete-time";
/** One deterministic domain command; the caller supplies the envelope's replay prefix. */
export function rangeCommand(action: RangeAction, range: TimeRange, idPrefix: string, channel?: string): Command {
  if (action === "clear-track" && !channel) throw new Error("Select a track before clearing it in the range.");
  if (action === "insert-time") return { op: "insert_time", at: range.start, beats: snapBeat(range.end - range.start), idPrefix };
  const op = action === "duplicate" ? "duplicate_range" : action === "slice" ? "slice_range" : action === "delete-time" ? "delete_time" : "clear_range";
  return { op, ...range, idPrefix, ...(action === "clear-track" ? { channel } : {}) };
}
/** Slice only at the click inside this clip; its far edge is already a boundary. */
export function sliceClipCommand(lane: string, block: Block, at: number, idPrefix: string): Command | undefined {
  // Only this clip is cut (`blocks`), and a note sounding across the cut keeps its tail on the right piece (`carryTails`).
  return at > block.start && at < blockEnd(block) ? { op: "slice_range", start: at, end: blockEnd(block), lanes: [lane], blocks: [block.id], carryTails: true, idPrefix } : undefined;
}
