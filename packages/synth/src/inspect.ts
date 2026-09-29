// What happens in a stretch of the song, in plain data: for agents (MCP inspect_region), the
// CLI and tests. Beats [from, to).
import type { Song } from "./schema/song.ts";
import { eventsBetween, unroll } from "./unroll.ts";

export function inspectRegion(song: Song, from: number, to: number) {
  const u = unroll(song);
  const overlaps = (start: number, length: number) => start < to && start + length > from;
  const notes = eventsBetween(song, from, to, u).filter((e) => e.kind === "on").map((e) => ({ beat: +(from + e.offset).toFixed(4), channel: e.trackId, pitch: e.pitch, velocity: e.velocity, audible: e.audible }));
  const perChannel = Object.fromEntries(song.channels.map((c) => [c.id, notes.filter((n) => n.channel === c.id).length]));
  return {
    song: { id: song.id, title: song.title, revision: song.revision, bpm: song.tempo[0]!.bpm, loop: song.loop },
    region: { from, to },
    sections: song.sections.filter((s) => overlaps(s.start, s.length)).map(({ id, name, role, start, length, locked }) => ({ id, name, role, start, length, locked })),
    blocks: song.lanes.flatMap((l) => l.blocks.filter((b) => overlaps(b.start, b.length)).map((b) => ({ lane: l.id, ...b }))),
    audio: u.audio.filter((r) => overlaps(r.start, r.length)).map(({ channel, block, pattern, start, length }) => ({ channel, block, pattern, start, length })),
    notesPerChannel: perChannel,
    notes: notes.slice(0, 400),
    automation: song.automation.map((a) => ({ id: a.id, target: a.target, points: a.points.filter((p) => p.beat >= from && p.beat < to) })).filter((a) => a.points.length),
  };
}
