// The Wavetable track in the page: which table an oscillator plays, and the one command that changes it. No DOM.
// A table is a reference `{ kind, id }` in the node's data (`osc1Table` / `osc2Table`): a generated table is `factory`,
// a shipped (`wt:<pack>/<name>`) or imported one is `asset`.
import { WT_FACTORY_IDS, wavetableData, type Command, type Song } from "@creation-studio/synth";
import { headNode } from "./params.ts";

export type TableRef = { kind: "factory" | "asset"; id: string };
export type Osc = 1 | 2;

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
