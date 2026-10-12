// AL1: listen to a stretch of a Synth song and read what was written there, side by side: `{ measured, intended }`.
// measured: the listening report of those bars, rendered locally (free). intended: the symbolic view of the same bars from
// inspect_region, plus a per-bar table of the notes per channel, their pitch names and the chord they spell. A model compares
// what was written with what sounds (a note that is written but not audible, a chord that sounds other than the one written).
import { chordOf, pitchClassName } from "./musical.ts";
import { listen, toText, type ListenReport } from "../listen.ts";

export type WrittenBar = {
  bar: number;
  fromBeat: number;
  toBeat: number;
  /** Per channel: audible notes starting in the bar, the distinct pitch names, and the chord they spell (two or more pitch classes). */
  channels: Record<string, { notes: number; pitches: string[]; chord: string | null }>;
};

export type ListenRegion = {
  schema: "listen.region/v1";
  song: string;
  fromBar: number;
  toBar: number;
  fromBeat: number;
  toBeat: number;
  measured: ListenReport;
  intended: ReturnType<typeof import("@creation-studio/synth").inspectRegion> & { bars: WrittenBar[]; patterns: { lane: string; pattern: string; start: number; length: number }[] };
};

const midiName = (n: number) => `${pitchClassName(n)}${Math.floor(n / 12) - 1}`;

/** The beat each bar of `song` starts at, from its meter map (the same walk the listener uses to cut a render into bars). */
export function barBeatsOf(song: { meter: { beat: number; numerator: number; denominator: number }[] }, upToBar: number): number[] {
  const meters = [...song.meter].sort((x, y) => x.beat - y.beat);
  const meterAt = (beat: number) => meters.filter((m) => m.beat <= beat).at(-1) ?? meters[0]!;
  const out = [0];
  while (out.length <= upToBar + 1 && out.length < 4000) { const m = meterAt(out.at(-1)!); out.push(out.at(-1)! + (m.numerator * 4) / m.denominator); }
  return out;
}

export async function listenRegion(songId: string, fromBar: number, toBar: number): Promise<ListenRegion> {
  fromBar = Math.max(1, Math.floor(fromBar)); toBar = Math.floor(toBar);
  if (!(toBar >= fromBar)) throw new Error("toBar must be at or after fromBar.");
  const { getSong } = await import("@creation-studio/synth/node");
  const { inspectRegion } = await import("@creation-studio/synth");
  const song = getSong(songId);
  const beats = barBeatsOf(song, toBar);
  const fromBeat = beats[fromBar - 1]!, toBeat = beats[toBar]!;
  const measured = await listen({ song: songId, fromBar, toBar }, { detail: "bars" });
  const region = inspectRegion(song, fromBeat, toBeat);
  const bars: WrittenBar[] = [];
  for (let bar = fromBar; bar <= toBar; bar++) {
    const a = beats[bar - 1]!, b = beats[bar]!;
    const notes = inspectRegion(song, a, b).notes.filter((n) => n.audible !== false);
    const channels: WrittenBar["channels"] = {};
    for (const id of new Set(notes.map((n) => n.channel))) {
      const mine = notes.filter((n) => n.channel === id);
      const pcs = new Array(12).fill(0) as number[];
      for (const n of mine) pcs[n.pitch % 12]! += 1;
      const spelled = pcs.filter((v) => v > 0).length >= 2 ? chordOf(pcs.map((v) => (v > 0 ? 1 : 0))) : null;
      channels[id] = { notes: mine.length, pitches: [...new Set(mine.map((n) => n.pitch))].sort((x, y) => x - y).map(midiName), chord: spelled && spelled.confidence >= 0.6 ? spelled.name : null };
    }
    bars.push({ bar, fromBeat: a, toBeat: b, channels });
  }
  const patterns = region.blocks.map((blk) => ({ lane: blk.lane, pattern: blk.pattern ?? "", start: blk.start, length: blk.length }));
  return { schema: "listen.region/v1", song: songId, fromBar, toBar, fromBeat, toBeat, measured, intended: { ...region, bars, patterns } };
}

/** The region for a small model: the measured text, then one line per bar of what was written. */
export function regionToText(r: ListenRegion, opts: { columns?: string[] } = {}): string {
  const written = r.intended.bars.map((b) => `bar ${b.bar}: ${Object.entries(b.channels).map(([id, c]) => `${id} ${c.notes} notes${c.pitches.length ? ` (${c.pitches.slice(0, 6).join(" ")}${c.pitches.length > 6 ? " ..." : ""})` : ""}${c.chord ? ` spells ${c.chord}` : ""}`).join("; ") || "nothing written"}`);
  return [toText(r.measured, opts), `intended (written in beats ${r.fromBeat}-${r.toBeat}; patterns: ${r.intended.patterns.map((p) => p.pattern).join(", ") || "none"}):`, ...written].join("\n");
}
