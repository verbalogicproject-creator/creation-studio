// Hits and kits in the page: the hits a chopped file made (grouped by their guessed or corrected type), the plan that fills the Drum Kit's pads from
// them, and whole kits (save the pads as a kit, load a kit onto the pads). Every change to the pads is ONE command (the instrument patch copied with
// its pads and settings replaced). No DOM. The type names mirror packages/edit/src/chop.ts (a test compares them).
import type { Command, Song } from "@creation-studio/synth";
import { PAD_COUNT, PAD_PARAM_NAMES, padParam, padsOf, type PadSample } from "./drumkit.ts";
import type { LibraryAsset } from "./picker.ts";
import { sampleUrl } from "./samples.ts";

export type HitType = "kick" | "snare" | "clap" | "hat-closed" | "hat-open" | "cymbal" | "perc" | "other";
/** The order hits are grouped in, and the order of the type menu. */
export const HIT_TYPES: readonly HitType[] = ["kick", "snare", "clap", "hat-closed", "hat-open", "cymbal", "perc", "other"];
export const HIT_TYPE_NAMES: Record<HitType, string> = { kick: "Kick", snare: "Snare", clap: "Clap", "hat-closed": "Closed hat", "hat-open": "Open hat", cymbal: "Cymbal", perc: "Perc", other: "Other" };
const isType = (x: unknown): x is HitType => typeof x === "string" && (HIT_TYPES as readonly string[]).includes(x);

export type HitRow = {
  /** The library asset id. */
  id: string;
  /** Place in the file, from 0. */
  index: number;
  title: string;
  seconds: number | undefined;
  /** The type shown: the user's correction if there is one, else the guess. */
  type: HitType;
  guessed: HitType;
  confidence: number;
  /** The user chose this type (the "?" goes). */
  corrected: boolean;
  licence: string | undefined;
  parent: string | undefined;
  url: string;
};

/** Hit rows of the assets a chop made (or the library holds), in the order of the file. */
export function hitRows(assets: readonly LibraryAsset[]): HitRow[] {
  return assets
    .filter((a) => a.model === "chop" && typeof (a.meta.chop as { index?: unknown } | undefined)?.index === "number")
    .map((a): HitRow => {
      const chop = a.meta.chop as { index: number; guess?: unknown; confidence?: number };
      const guessed = isType(chop.guess) ? chop.guess : "other";
      const chosen = isType(a.meta.hitType) ? a.meta.hitType : undefined;
      return { id: a.id, index: chop.index, title: a.title, seconds: a.duration ?? undefined, type: chosen ?? guessed, guessed, confidence: chosen === undefined ? chop.confidence ?? 0 : 1, corrected: chosen !== undefined, licence: typeof a.meta.licence === "string" ? a.meta.licence : undefined, parent: a.parentId ?? undefined, url: sampleUrl(a.id) };
    })
    .sort((a, b) => a.index - b.index);
}

/** "snare?" for a guess, "snare" once the user chose it. */
export const typeLabel = (r: Pick<HitRow, "type" | "corrected">): string => `${HIT_TYPE_NAMES[r.type]}${r.corrected ? "" : "?"}`;

/** The rows grouped by type, in `HIT_TYPES` order, empty groups left out. */
export const groupHits = (rows: readonly HitRow[]): { type: HitType; rows: HitRow[] }[] =>
  HIT_TYPES.map((type) => ({ type, rows: rows.filter((r) => r.type === type) })).filter((g) => g.rows.length > 0);

/** The title after the user's correction: the trailing "(kick?)" becomes "(snare)". */
export const retitle = (title: string, type: HitType): string => (/\s\([a-z-]+\??\)$/.test(title) ? title.replace(/\s\([a-z-]+\??\)$/, ` (${type})`) : `${title} (${type})`);

// ---------- fill the kit ----------

/** Which pad takes which type. Cymbals fill pad 5 then pad 6 (the second one, a ride or another crash); kicks are not here: the kick is its own synth track. */
export const FILL_SLOTS: readonly { pad: number; type: HitType; nth: number; name: string }[] = [
  { pad: 1, type: "snare", nth: 0, name: "Snare" },
  { pad: 2, type: "clap", nth: 0, name: "Clap" },
  { pad: 3, type: "hat-closed", nth: 0, name: "Closed hat" },
  { pad: 4, type: "hat-open", nth: 0, name: "Open hat" },
  { pad: 5, type: "cymbal", nth: 0, name: "Crash" },
  { pad: 6, type: "cymbal", nth: 1, name: "Ride" },
  { pad: 7, type: "perc", nth: 0, name: "Perc" },
  { pad: 8, type: "other", nth: 0, name: "Other" },
];
/** Closed and open hats are one choke group, as in the starter kit. */
const HAT_PADS = [3, 4];

export type FillItem = { pad: number; slot: string; hit: HitRow | undefined };

/** The hits of a type, the surest first (a type the user chose counts as sure), the earlier one first among equals. */
const best = (rows: readonly HitRow[], type: HitType): HitRow[] => rows.filter((r) => r.type === type).sort((a, b) => b.confidence - a.confidence || a.index - b.index);

/** What Fill the kit would do: for each pad, the hit that goes there or none (a pad with no hit of its type stays as it is). */
export function fillPlan(rows: readonly HitRow[]): FillItem[] {
  return FILL_SLOTS.map((s) => ({ pad: s.pad, slot: s.name, hit: best(rows, s.type)[s.nth] }));
}

/** The pad sample a hit becomes: the asset with its provider, licence and file, named for its type and place. */
export function padSampleOfHit(h: HitRow): PadSample {
  const asset: PadSample["asset"] = { id: h.id, provider: "chop" };
  if (h.licence !== undefined) asset.licence = h.licence;
  if (h.parent !== undefined) asset.parentAsset = h.parent;
  return { asset, name: `${HIT_TYPE_NAMES[h.type]} (hit ${h.index + 1})` };
}

/**
 * Put several samples on pads and set some of their settings, as ONE command. `changes` are the pads to change (a pad not in the list is left alone);
 * `params` are set on top of the pads' stored values. undefined when the channel has no instrument or nothing changes.
 */
export function setPadsCommand(song: Song, channelId: string, changes: { pad: number; sample: PadSample | null }[], params: Record<string, number> = {}): Command | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  const head = channel?.instrument?.nodes[0];
  if (channel?.instrument === undefined || head === undefined || changes.length === 0) return undefined;
  const instrument = structuredClone(channel.instrument);
  const node = instrument.nodes[0]!;
  const pads = padsOf(song, channelId).map((p) => (p === null ? null : structuredClone(p)));
  for (const c of changes) if (c.pad >= 1 && c.pad <= PAD_COUNT) pads[c.pad - 1] = c.sample === null ? null : structuredClone(c.sample);
  node.state = { ...node.state, params: { ...node.state.params, ...params }, data: { ...node.state.data, pads } };
  return { op: "update", coll: "channels", id: channelId, patch: { instrument } };
}

/** Fill the kit from a chop: one command that puts each planned hit on its pad (hats in choke group 1). undefined when the plan is empty. */
export function fillKitCommand(song: Song, channelId: string, plan: readonly FillItem[]): Command | undefined {
  const used = plan.filter((p): p is FillItem & { hit: HitRow } => p.hit !== undefined);
  const params: Record<string, number> = {};
  for (const u of used) if (HAT_PADS.includes(u.pad)) params[padParam(u.pad, "choke")] = 1;
  return setPadsCommand(song, channelId, used.map((u) => ({ pad: u.pad, sample: padSampleOfHit(u.hit) })), params);
}

// ---------- whole kits ----------

/** A kit as the server stores it (`GET /api/kits`). */
export type KitPadFile = { pad: number; name: string; asset: PadSample["asset"]; recipe?: PadSample["recipe"]; params?: Record<string, number> };
export type KitFile = { id: string; name: string; builtIn: boolean; licence: string; pads: KitPadFile[] };

/** The body of `POST /api/kits` for the pads a channel has now: each pad's sample, name and the settings the song has stored for it. undefined when no pad has a sample. */
export function kitBodyFor(song: Song, channelId: string, name: string): { name: string; pads: KitPadFile[] } | undefined {
  const node = song.channels.find((c) => c.id === channelId)?.instrument?.nodes[0];
  const pads: KitPadFile[] = [];
  padsOf(song, channelId).forEach((p, i) => {
    if (p === null) return;
    const params: Record<string, number> = {};
    for (const n of PAD_PARAM_NAMES) {
      const v = node?.state.params[padParam(i + 1, n)];
      if (typeof v === "number") params[n] = v;
    }
    pads.push({ pad: i + 1, name: p.name ?? `Pad ${i + 1}`, asset: { ...p.asset }, ...(p.recipe === undefined ? {} : { recipe: structuredClone(p.recipe) }), ...(Object.keys(params).length === 0 ? {} : { params }) });
  });
  return pads.length === 0 ? undefined : { name: name.trim(), pads };
}

/**
 * Load a whole kit onto a channel's pads as ONE command: every pad gets the kit's sample (a pad the kit does not have goes empty) and the kit's settings
 * (a setting the kit does not name goes back to its default, so the kit sounds as it was saved).
 */
export function loadKitCommand(song: Song, channelId: string, kit: Pick<KitFile, "pads">): Command | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  if (channel?.instrument?.nodes[0] === undefined) return undefined;
  const instrument = structuredClone(channel.instrument);
  const node = instrument.nodes[0]!;
  const params = { ...node.state.params };
  const pads: (PadSample | null)[] = Array.from({ length: PAD_COUNT }, () => null);
  for (const p of kit.pads) {
    if (p.pad < 1 || p.pad > PAD_COUNT) continue;
    pads[p.pad - 1] = { asset: { ...p.asset }, name: p.name, ...(p.recipe === undefined ? {} : { recipe: structuredClone(p.recipe) }) };
  }
  for (let pad = 1; pad <= PAD_COUNT; pad++) {
    const own = kit.pads.find((k) => k.pad === pad)?.params ?? {};
    for (const n of PAD_PARAM_NAMES) {
      if (own[n] === undefined) delete params[padParam(pad, n)];
      else params[padParam(pad, n)] = own[n]!;
    }
  }
  node.state = { ...node.state, params, data: { ...node.state.data, pads } };
  return { op: "update", coll: "channels", id: channelId, patch: { instrument } };
}
