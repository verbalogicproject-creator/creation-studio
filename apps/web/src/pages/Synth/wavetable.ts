// The Wavetable track in the page: which table an oscillator plays, and the one command that changes it. No DOM.
// A table is a reference `{ kind, id }` in the node's data (`osc1Table` / `osc2Table`): a generated table is `factory`,
// a shipped (`wt:<pack>/<name>`) or imported one is `asset`.
import { WT_FACTORY_IDS, wavetableData, type Command, type ShapePoint, type Song } from "@creation-studio/synth";
import { headNode } from "./params.ts";

export type TableRef = { kind: "factory" | "asset"; id: string };
export type Osc = 1 | 2;
export type LfoNumber = 1 | 2 | 3 | 4;
export type LfoShapeData = { points: ShapePoint[] };

/** The channels whose instrument is a Wavetable. */
export const wavetableChannels = (song: Song) => song.channels.filter((c) => headNode(c)?.module.id === "wavetable");

/** A reference the page or the bridge was given, checked: a known generated table, or an asset id. undefined when it is neither. */
export function parseTableRef(value: unknown): TableRef | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { kind, id } = value as { kind?: unknown; id?: unknown };
  if (typeof id !== "string" || id === "" || id.length > 200) return undefined;
  if (kind === "factory") return WT_FACTORY_IDS.includes(id) ? { kind, id } : undefined;
  if (kind === "asset") return { kind, id };
  return undefined;
}

/** The table oscillator `osc` of a channel plays (the default analog table when the node names none). */
export function tableOf(song: Song, channelId: string, osc: Osc): TableRef | undefined {
  const node = song.channels.find((c) => c.id === channelId)?.instrument?.nodes[0];
  if (node?.module.id !== "wavetable") return undefined;
  const data = wavetableData(node.state);
  return osc === 1 ? data.osc1Table : data.osc2Table;
}

/**
 * Choose the table oscillator `osc` plays: the instrument patch copied with `state.data.osc<osc>Table` replaced, as ONE command
 * (the command set has no path into a node). undefined when the channel is not a Wavetable or the reference is not valid.
 */
export function setTableCommand(song: Song, channelId: string, osc: Osc, ref: TableRef): Command | undefined {
  const checked = parseTableRef(ref);
  const channel = song.channels.find((c) => c.id === channelId);
  const head = channel?.instrument?.nodes[0];
  if (checked === undefined || channel?.instrument === undefined || head?.module.id !== "wavetable") return undefined;
  const instrument = structuredClone(channel.instrument);
  const node = instrument.nodes[0]!;
  node.state = { ...node.state, data: { ...node.state.data, [osc === 1 ? "osc1Table" : "osc2Table"]: { kind: checked.kind, id: checked.id } } };
  return { op: "update", coll: "channels", id: channelId, patch: { instrument } };
}

/** A single saved LFO cycle.  It deliberately uses the same point model as a painted Shape. */
export function parseLfoShape(value: unknown): LfoShapeData | undefined {
  if (typeof value !== "object" || value === null || !Array.isArray((value as { points?: unknown }).points)) return undefined;
  const points = (value as { points: unknown[] }).points;
  if (points.length > 256) return undefined;
  const valid = points.every((point) => {
    if (typeof point !== "object" || point === null) return false;
    const p = point as Partial<ShapePoint>;
    return typeof p.beat === "number" && Number.isFinite(p.beat) && p.beat >= 0 && p.beat <= 1
      && typeof p.value === "number" && Number.isFinite(p.value) && p.value >= 0 && p.value <= 1
      && (p.curve === undefined || ["linear", "exponential", "logarithmic", "equal-power", "hold"].includes(p.curve))
      && (p.tension === undefined || typeof p.tension === "number" && Number.isFinite(p.tension) && p.tension >= -1 && p.tension <= 1);
  });
  return valid ? { points: points.map((point) => ({ ...(point as ShapePoint), curve: (point as ShapePoint).curve ?? "linear", tension: (point as ShapePoint).tension ?? 0 })) } : undefined;
}

/** Save and select a drawn curve in one `update`, so even the first stroke has one undo step. */
export function setLfoShapeCommand(song: Song, channelId: string, lfo: LfoNumber, shape: LfoShapeData): Command | undefined {
  const checked = parseLfoShape(shape);
  const channel = song.channels.find((c) => c.id === channelId);
  const head = channel?.instrument?.nodes[0];
  if (!checked || !channel?.instrument || head?.module.id !== "wavetable") return undefined;
  const instrument = structuredClone(channel.instrument), node = instrument.nodes[0]!;
  node.state = { ...node.state, params: { ...node.state.params, [`lfo${lfo}_shape`]: 5 }, data: { ...node.state.data, [`lfo${lfo}Shape`]: checked } };
  return { op: "update", coll: "channels", id: channelId, patch: { instrument } };
}

/** W4 clock stand-in for the coordinator's host write. Beats are quarter notes;
 * a meter event starts a new bar origin (6/8 is three quarter-note beats).
 * Send these values beside bpm at a window/seek and every tempo/meter point.
 */
export function wavetableClockAt(song: Song, beat: number): { beat: number; beats_per_bar: number; bar_origin: number } {
  let beatsPerBar = 4, origin = 0;
  for (const point of [...song.meter].sort((a, b) => a.beat - b.beat)) {
    if (point.beat > beat) break;
    beatsPerBar = point.numerator * 4 / point.denominator; origin = point.beat;
  }
  return { beat, beats_per_bar: beatsPerBar, bar_origin: origin };
}
