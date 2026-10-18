// Song → what plays: every block unrolled into timeline notes per channel (for the scheduler
// in core/schedule.ts) and audio regions per channel. Pure and deterministic; the render
// Worker, offline export and inspect_region all read the song through this.
import { eventsInWindow, type ScheduledEvent, type Timeline, type TimelineNote } from "./core/schedule.ts";
import { snapBeat } from "./schema/common.ts";
import type { AssetRef, ClipFade, Song } from "./schema/index.ts";

export type AudioRegion = {
  channel: string;
  block: string;
  pattern: string;
  asset: AssetRef;
  /** Song beats [start, start + length). */
  start: number;
  length: number;
  /** The placement's outer song-time edges. A looping pattern can make several regions inside this one block. */
  blockStart: number;
  blockEnd: number;
  /** Per-placement audio controls. They deliberately stay on the block rather than restarting at a pattern repeat. */
  gainDb?: number;
  fadeIn?: ClipFade;
  fadeOut?: ClipFade;
  /** Beats into the pattern where this region begins (loops restart at 0). */
  patternOffset: number;
  srcIn: number;
  srcOut?: number;
};

export type Unrolled = { timeline: Timeline; audio: AudioRegion[]; endBeat: number };

/**
 * Blocks are half-open [start, start + length). A block longer than its pattern repeats it; a
 * note that would run past the block's end is cut there, so it can never hang. Note ids become
 * `${block}:${repeat}:${note}`, unique and stable across edits elsewhere in the song.
 */
export function unroll(song: Song): Unrolled {
  const patterns = new Map(song.patterns.map((p) => [p.id, p]));
  const notes = new Map<string, TimelineNote[]>(song.channels.map((c) => [c.id, []]));
  const audio: AudioRegion[] = [];
  let endBeat = 0;
  for (const lane of song.lanes) {
    for (const b of lane.blocks) {
      const p = patterns.get(b.pattern);
      if (!p || b.muted || lane.muted) continue;
      const blockEnd = b.start + b.length;
      endBeat = Math.max(endBeat, blockEnd);
      const len = p.lengthBeats;
      // Pattern repeat k starts at b.start - offset + k·len; only repeats overlapping the block matter.
      const first = Math.floor(b.offset / len), last = Math.ceil((b.offset + b.length) / len);
      for (let k = first; k < last; k++) {
        const origin = b.start - b.offset + k * len;
        if (p.kind === "automation") break; // automation clips are played by the transport (roadmap R11)
        if (p.kind === "audio") {
          const start = Math.max(b.start, origin), end = Math.min(blockEnd, origin + len);
          if (end > start) audio.push({
            channel: p.channel,
            block: b.id,
            pattern: p.id,
            asset: p.asset,
            start: snapBeat(start),
            length: snapBeat(end - start),
            blockStart: b.start,
            blockEnd,
            ...(b.gainDb === undefined ? {} : { gainDb: b.gainDb }),
            ...(b.fadeIn === undefined ? {} : { fadeIn: b.fadeIn }),
            ...(b.fadeOut === undefined ? {} : { fadeOut: b.fadeOut }),
            patternOffset: snapBeat(start - origin),
            srcIn: p.srcIn,
            srcOut: p.srcOut,
          });
          if (!p.loop) break;
          continue;
        }
        for (const [channel, list] of Object.entries(p.notes)) {
          const out = notes.get(channel);
          if (!out) continue;
          for (const n of list) {
            if (n.start >= len || n.muted) continue;
            const at = origin + n.start;
            if (at < b.start || at >= blockEnd) continue;
            const end = Math.min(at + n.duration, blockEnd, origin + len);
            out.push({ id: `${b.id}:${k}:${n.id}`, time: snapBeat(at), duration: Math.max(1 / 960, snapBeat(end - at)), pitch: n.pitch, velocity: n.velocity, ...(n.slide ? { slide: true } : {}), ...(n.accent ? { accent: true } : {}) });
          }
        }
      }
    }
  }
  const timeline: Timeline = {
    tracks: song.channels.map((c) => ({ id: c.id, notes: (notes.get(c.id) ?? []).sort((a, b) => a.time - b.time || a.pitch - b.pitch), muted: c.mute, solo: c.solo })),
    loop: song.loop,
    swing: song.swing,
    swingSubdivision: song.swingSubdivision,
  };
  // The song's end handle, when set, is the end; otherwise the end of the last playing block.
  return { timeline, audio: audio.sort((a, b) => a.start - b.start), endBeat: song.lengthBeats ?? endBeat };
}

/** Note events in playback time [from, to) (beats), offsets relative to `from`. */
export function eventsBetween(song: Song, from: number, to: number, unrolled = unroll(song)): ScheduledEvent[] {
  return eventsInWindow(unrolled.timeline, from, to - from);
}
