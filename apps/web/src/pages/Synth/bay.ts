// The patch bay on the page: the song owns ONE table of cables (`song.connections`), and the Macros tab, the knobs'
// rings and the cable editor are views of it. This module is the page's side of it, pure (no DOM, no React):
//
//   migration     a macro's old targets (in the patch, with extras in the node's data) and a track's colour (in the node's
//                 data) move to the table and to `Channel.colour`, once, in ONE envelope
//   evaluation    every row whose source the PAGE owns (a surface control, an instrument macro) is applied through the one
//                 converter (packages/synth engine/convert.ts, the one library); rows whose source the engine owns (note, meter, modulator, song) are shown but not
//                 evaluated here. The song stores values and cables, never the values the cables make (see params.ts paramValue)
//   catalog       the targets a cable can go to, by scope, with the suggested ones first per kind of source
//   commands      add, change, remove a cable (ONE command each, more where a macro must be written into the patch first),
//                 refused with the validator's own sentence; the crossfade recipe; deleting a control takes its cables along
//
// UNIT SPACE, add and set, invert, depth and summing are as in convert.ts.
import { MACRO_SPEC, cableNode, modulationOrder, modulatorNodes, modulationOwner, cycleProblem, applyCommands, instrumentRoot, evaluateNodes, fromUnit, resolve, sortConnections, specOf, toUnit, type ConnSpec, type Converter, type Command, type Connection, type ConnectionSource, type ConnectionTarget, type Song, type SurfaceControl } from "@creation-studio/synth";
import { clamp01 } from "./controls/logic.ts";
import { COMP_MAIN_ITEMS, DELAY_ITEMS, EQ_GAIN_ITEMS, LIMITER_ITEMS, REVERB_ITEMS, REVERB_LAYOUTS } from "./fxlayouts.ts";
import { HOST_WRITTEN, LAYOUTS, NOTE_DRIVEN, VOWEL_LAYOUT, humanize, type Item } from "./layouts.ts";
import { ensureMacrosCommand, macrosOf } from "./macros.ts";
import { moduleFacts, paramDefault, useModules, type ModuleParam } from "./modules.ts";
import type { ParamTarget } from "./params.ts";

// ---------- keys and names ----------

/** One string per source: what the evaluation and the rows compare. An XY pad's y axis is its own source. */
export const sourceKey = (s: ConnectionSource): string => {
  switch (s.kind) {
    case "control":
      return `control:${s.ref}${s.axis === "y" ? "/y" : ""}`;
    case "macro":
      return `macro:${s.channel}/${s.ref}`;
    case "song":
      return `song:${s.ref}`;
    case "shape":
      return `shape:${s.ref}/${s.layer}/${s.axis}`;
    case "midi":
      return `midi:${s.ref}`;
    default:
      return `${s.kind}:${s.channel}/${s.ref}`;
  }
};

/** One string per target. */
export const targetKey = (t: ConnectionTarget): string => {
  switch (t.kind) {
    case "instrument":
      return `instrument:${t.channel}/${t.param}`;
    case "insert":
      return `insert:${t.owner}/${t.node}/${t.param}`;
    case "strip":
      return `strip:${t.owner}/${t.param}${t.bus === undefined ? "" : `/${t.bus}`}`;
    case "macro":
      return `macro:${t.channel}/${t.ref}`;
    case "control":
      return `control:${t.ref}`;
  }
};

export const sameSource = (a: ConnectionSource, b: ConnectionSource) => sourceKey(a) === sourceKey(b);
export const sameTarget = (a: ConnectionTarget, b: ConnectionTarget) => targetKey(a) === targetKey(b);

/** The page evaluates cables from its own sources; the engine owns the rest (Worker A's runtime). */
export const isPageSource = (s: ConnectionSource): boolean => s.kind === "control" || s.kind === "macro";

const nameOfOwner = (song: Song, owner: string): string => (owner === "master" ? "Master" : (song.channels.find((c) => c.id === owner)?.name ?? song.buses.find((b) => b.id === owner)?.name ?? owner));
const controlOf = (song: Song, id: string): SurfaceControl | undefined => song.surface.controls.find((c) => c.id === id);
const controlName = (c: SurfaceControl | undefined, id: string) => (c === undefined ? id : c.name.trim() === "" ? defaultControlName(c) : c.name);

/** "Slider 2": the name a control has until it is renamed (its type and its number among those of its type). */
export const TYPE_LABEL: Record<SurfaceControl["type"], string> = { slider: "Slider", knob: "Knob", xy: "XY pad", pad: "Pad", toggle: "Toggle", shape: "Shape" };
export function defaultControlName(c: SurfaceControl, controls?: readonly SurfaceControl[]): string {
  return `${TYPE_LABEL[c.type]} ${controls === undefined ? "" : (controls.filter((x) => x.type === c.type).findIndex((x) => x.id === c.id) + 1 || "")}`.trim();
}

const MOD_NAMES: Record<string, string> = { lfo: "LFO", envfollow: "Follower", random: "Random" };

/** What a source is called to a person. */
export function sourceName(song: Song, s: ConnectionSource): string {
  switch (s.kind) {
    case "control": {
      const c = controlOf(song, s.ref);
      const base = c === undefined ? s.ref : c.name.trim() === "" ? defaultControlName(c, song.surface.controls) : c.name;
      return c?.type === "xy" ? `${base} ${s.axis === "y" ? "Y" : "X"}` : base;
    }
    case "macro":
      return `${nameOfOwner(song, s.channel)} ${macrosOf(song, s.channel).find((m) => m.id === s.ref)?.name ?? s.ref}`;
    case "shape": {
      const shape = song.shapes.find((x) => x.id === s.ref), layer = shape?.layers.find((l) => l.id === s.layer);
      return `${shape?.name || "Shape"} · ${layer?.name || layer?.colour || s.layer}${s.axis === "z" ? " (z)" : ""}`;
    }
    case "midi": {
      const c = song.midi.controls.find((x) => x.id === s.ref);
      return c === undefined ? `MIDI ${s.ref}` : c.name.trim() || `${c.device === "*" ? "MIDI" : c.device} ${c.kind === "cc" ? `CC ${c.cc}` : c.kind === "bend" ? "pitch bend" : "pressure"}`;
    }
    case "note":
      return `${nameOfOwner(song, s.channel)} note ${s.ref === "accent_build" ? "accent build-up" : s.ref}`;
    case "meter":
      return `${nameOfOwner(song, s.channel)} ${s.ref === "level" ? "level" : "gain reduction"}`;
    case "modulator": {
      const mine = modulatorNodes(song).filter((m) => modulationOwner(m.address) === s.channel).map((m) => m.node);
      const node = mine.find((n) => n.id === s.ref);
      if (node === undefined) return `${nameOfOwner(song, s.channel)} modulator ${s.ref}`;
      const same = mine.filter((n) => n.module.id === node.module.id);
      return `${nameOfOwner(song, s.channel)} ${MOD_NAMES[node.module.id]}${same.length > 1 ? ` ${same.indexOf(node) + 1}` : ""}`;
    }
    case "song":
      return `Song ${s.ref}`;
  }
}

// ---------- the facts of a target ----------

const DB_FACTS = (name: string, min: number, max: number, def: number): ModuleParam => ({ name, address: name, type: "slider", min, max, default: def, step: 0.5, unit: "dB", curve: "lin" });
export const STRIP_FACTS: Record<"volDb" | "sendLevel" | "pan", ModuleParam> = {
  volDb: DB_FACTS("volDb", -96, 6, 0),
  sendLevel: DB_FACTS("sendLevel", -96, 6, -12),
  pan: { name: "pan", address: "pan", type: "slider", min: -1, max: 1, default: 0, step: 0.01, unit: undefined, curve: "lin" },
};
export const MACRO_FACTS: ModuleParam = { name: "value", address: "value", type: "slider", min: 0, max: 1, default: 0, step: undefined, unit: undefined, curve: "lin" };

// The channel's instrument is its root node, not `nodes[0]`: a modulator may sit first in the patch.
const headOf = (song: Song, channelId: string) => instrumentRoot(song.channels.find((c) => c.id === channelId)?.instrument);
export const insertNodesOf = (song: Song, owner: string) => (owner === "master" ? song.master.inserts.nodes : (song.channels.find((c) => c.id === owner)?.inserts.nodes ?? song.buses.find((b) => b.id === owner)?.inserts.nodes ?? []));

/** The descriptor's facts about the parameter a target names, once its module's descriptor has loaded. */
export function targetParam(song: Song, t: ConnectionTarget): ModuleParam | undefined {
  switch (t.kind) {
    case "instrument": {
      const head = headOf(song, t.channel);
      return head === undefined ? undefined : moduleFacts(head.module.id)?.parameters.find((p) => p.name === t.param);
    }
    case "insert": {
      const node = cableNode(song, t.owner, t.node);
      return node === undefined ? undefined : moduleFacts(node.module.id)?.parameters.find((p) => p.name === t.param);
    }
    case "strip":
      return STRIP_FACTS[t.param];
    default:
      return MACRO_FACTS;
  }
}

/** The converter spec of a cable's target; from the row's own range when the descriptor is not loaded (yet). */
export function specForRow(song: Song, c: Pick<Connection, "target" | "min" | "max">): ConnSpec {
  if (c.target.kind === "macro" || c.target.kind === "control") return MACRO_SPEC;
  const p = targetParam(song, c.target);
  return specOf(p ?? { min: Math.min(c.min, c.max), max: Math.max(c.min, c.max) });
}

/** The value a target has without any cable: its own knob (what the song stores), else the module's default. */
export function targetBase(song: Song, t: ConnectionTarget): number | undefined {
  switch (t.kind) {
    case "instrument": {
      const head = headOf(song, t.channel);
      return head === undefined ? undefined : (head.state.params[t.param] ?? paramDefault(head.module.id, t.param) ?? 0);
    }
    case "insert": {
      const node = cableNode(song, t.owner, t.node);
      return node === undefined ? undefined : (node.state.params[t.param] ?? paramDefault(node.module.id, t.param) ?? 0);
    }
    case "strip": {
      const channel = song.channels.find((c) => c.id === t.owner);
      const bus = song.buses.find((b) => b.id === t.owner);
      if (t.param === "sendLevel") return channel?.sends.find((s) => s.bus === t.bus)?.levelDb;
      if (t.param === "volDb") return t.owner === "master" ? song.master.volDb : (channel?.volDb ?? bus?.volDb);
      return channel?.pan ?? bus?.pan;
    }
    case "macro":
      return macrosOf(song, t.channel).find((m) => m.id === t.ref)?.value;
    case "control":
      return controlOf(song, t.ref)?.value;
  }
}

// ---------- evaluation ----------

export const conv = (c: Connection): Converter => ({ min: c.min, max: c.max, curve: c.curve, mode: c.mode, depth: c.depth, invert: c.invert });

/** Returns and the master are capped so a slider cannot blow up the whole mix: ±6 dB on levels, 20 % of the range otherwise (in unit space). */
export function isReturnOrMaster(song: Song, t: ConnectionTarget): boolean {
  if (t.kind !== "insert" && t.kind !== "strip") return false;
  return t.owner === "master" || song.buses.some((b) => b.id === t.owner);
}
export const MASTER_CAP_DB = 6;
export const MASTER_CAP_SHARE = 0.2;

/** The widest reach, in unit space, a cable on this target may have, or undefined when it is not capped. */
export function reachCap(song: Song, t: ConnectionTarget): number | undefined {
  if (!isReturnOrMaster(song, t)) return undefined;
  const p = targetParam(song, t);
  if (p !== undefined && p.unit === "dB" && p.max > p.min) return MASTER_CAP_DB / (p.max - p.min);
  return MASTER_CAP_SHARE;
}

/** The row with its reach clamped to the cap (the max end moves; the min stays). */
export function capRow<T extends Pick<Connection, "target" | "min" | "max">>(song: Song, c: T): T {
  const cap = reachCap(song, c.target);
  if (cap === undefined) return c;
  const spec = specForRow(song, c);
  const a = toUnit(spec, c.min), b = toUnit(spec, c.max);
  if (Math.abs(b - a) <= cap + 1e-9) return c;
  return { ...c, max: fromUnit(spec, a + Math.sign(b - a) * cap) };
}

export type Driven = { value: number; base: number; from: Connection[] };
export type BayEval = {
  /** The effective value (0..1) of every control, macro (and XY y axis), by source key. */
  nodes: Map<string, number>;
  /** The value of every driven parameter, by target key, with the cables that make it. */
  driven: Map<string, Driven>;
  /** Set when controls and macros drive each other in a circle: those cables are paused until it is fixed (the validator refuses to save such a song). */
  cycle?: string[];
};
export type Override = { source: ConnectionSource; value: number };

const EMPTY: BayEval = { nodes: new Map(), driven: new Map() };
const isNodeTarget = (t: ConnectionTarget) => t.kind === "control" || t.kind === "macro";

/** The resting value of every control and macro: what the song stores. */
function nodeValues(song: Song): Map<string, number> {
  const nodes = new Map<string, number>();
  for (const c of song.surface.controls) {
    nodes.set(`control:${c.id}`, c.value);
    if (c.type === "xy") nodes.set(`control:${c.id}/y`, c.value2 ?? 0);
  }
  for (const ch of song.channels) if (ch.instrument !== undefined) for (const m of macrosOf(song, ch.id)) nodes.set(`macro:${ch.id}/${m.id}`, m.value);
  return nodes;
}

/** Evaluate the page's cables. `overrides` replace a control's or a macro's own value (a drag in progress). */
export function evaluateBay(song: Song, overrides: readonly Override[] = []): BayEval {
  const rows = song.connections.filter((c) => c.on && isPageSource(c.source));
  if (rows.length === 0) return EMPTY;
  // Controls and macros first (a cable into one changes the value it gives on): the shared evaluation of nodes.ts, the same code the engine runs.
  const ne = evaluateNodes(song, overrides);
  const out: BayEval = { nodes: ne.nodes, driven: new Map(), ...(ne.cycle === undefined ? {} : { cycle: ne.cycle }) };
  // Then the parameters: each target sums its cables in unit space around its own knob.
  const groups = new Map<string, Connection[]>();
  for (const c of rows) {
    if (isNodeTarget(c.target)) continue;
    const key = targetKey(c.target);
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  for (const [key, list] of groups) {
    const t = list[0]!.target;
    const base = targetBase(song, t);
    if (base === undefined) continue;
    const spec = specForRow(song, list[0]!);
    const value = resolve(spec, base, list.map((c) => ({ c: conv(capRow(song, c)), source: out.nodes.get(sourceKey(c.source)) ?? 0 })));
    out.driven.set(key, { value, base, from: list });
  }
  return out;
}

let cached: { song: Song; facts: unknown; ev: BayEval } | undefined;
/** The evaluation of a song as it is (no drag): kept for the last song, since every bound parameter asks for it on each push. */
export function bayOf(song: Song): BayEval {
  const facts = useModules.getState().facts;
  if (cached?.song === song && cached.facts === facts) return cached.ev;
  const ev = evaluateBay(song);
  cached = { song, facts, ev };
  return ev;
}

/** A target's value with its cables applied to `base` (its own knob's value); `base` when nothing drives it. */
export const bayApplied = (song: Song, t: ConnectionTarget, base: number, ev: BayEval = bayOf(song)): number => ev.driven.get(targetKey(t))?.value ?? base;

// ---------- the engine's parameters ----------

/** The engine parameters a cable target moves (a volume also moves the sends that follow the fader). Masters, returns and strips by their engine kind. */
export function paramTargetsOf(song: Song, t: ConnectionTarget): ParamTarget[] {
  switch (t.kind) {
    case "instrument":
      return [{ kind: "instrument", channel: t.channel, param: t.param }];
    case "insert":
      return [{ kind: "insert", owner: t.owner, node: t.node, param: t.param }];
    case "strip": {
      const channel = song.channels.find((c) => c.id === t.owner);
      if (t.param === "sendLevel") return channel === undefined || t.bus === undefined ? [] : [{ kind: "send", channel: t.owner, bus: t.bus, param: "gainDb" }];
      if (t.param === "pan") return channel !== undefined ? [{ kind: "strip", channel: t.owner, param: "pan" }] : song.buses.some((b) => b.id === t.owner) ? [{ kind: "bus", bus: t.owner, param: "pan" }] : [];
      if (t.owner === "master") return [{ kind: "master", param: "gainDb" }];
      if (channel !== undefined) return [{ kind: "strip", channel: t.owner, param: "gainDb" }, ...channel.sends.map((s): ParamTarget => ({ kind: "send", channel: t.owner, bus: s.bus, param: "gainDb" }))];
      return song.buses.some((b) => b.id === t.owner) ? [{ kind: "bus", bus: t.owner, param: "gainDb" }] : [];
    }
    default:
      return [];
  }
}

/** Every engine parameter the page's cables drive: audio.ts keeps a slot bound for each (the engine reads only the stored value). */
export function bayParamTargets(song: Song): ParamTarget[] {
  const out: ParamTarget[] = [];
  for (const c of song.connections) {
    if (!c.on || !isPageSource(c.source)) continue;
    for (const p of paramTargetsOf(song, c.target)) if (!out.some((o) => JSON.stringify(o) === JSON.stringify(p))) out.push(p);
  }
  return out;
}

/** The targets that move when these controls or macros move (through chains too): what a drag sends live. */
export function affectedTargets(song: Song, moved: readonly ConnectionSource[]): ConnectionTarget[] {
  const reach = new Set(moved.map(sourceKey));
  const rows = song.connections.filter((c) => c.on && isPageSource(c.source));
  for (let grown = true; grown; ) {
    grown = false;
    for (const c of rows) if (isNodeTarget(c.target) && reach.has(sourceKey(c.source)) && !reach.has(targetKey(c.target))) {
      reach.add(targetKey(c.target));
      grown = true;
    }
  }
  const out: ConnectionTarget[] = [];
  for (const c of rows) if (!isNodeTarget(c.target) && reach.has(sourceKey(c.source)) && !out.some((t) => sameTarget(t, c.target))) out.push(c.target);
  return out;
}

// ---------- reading the table ----------

export const connectionsFrom = (song: Song, source: ConnectionSource): Connection[] => song.connections.filter((c) => sameSource(c.source, source));
export const connectionsTo = (song: Song, target: ConnectionTarget): Connection[] => song.connections.filter((c) => sameTarget(c.target, target));

export type OnTarget = { conn: Connection; /** What the source is called. */ name: string; /** The engine owns this source: shown, not evaluated on the page. */ engine: boolean; reach: [number, number] };

/** The cables on one target, each with where it reaches (for the ring), in the target's own units. */
export function cablesOn(song: Song, target: ConnectionTarget): OnTarget[] {
  const base = targetBase(song, target) ?? 0;
  return connectionsTo(song, target).map((conn) => {
    const spec = specForRow(song, conn);
    const at = (source: number) => resolve(spec, base, [{ c: conv(capRow(song, conn)), source }]);
    const lo = at(0), hi = at(1);
    return { conn, name: sourceName(song, conn.source), engine: !isPageSource(conn.source), reach: lo <= hi ? [lo, hi] : [hi, lo] };
  });
}

/** The cables on an instrument parameter (the knob's ring and "What moves this?"). */
export const connectionsOn = (song: Song, channelId: string, param: string): OnTarget[] => cablesOn(song, { kind: "instrument", channel: channelId, param });

// ---------- migration ----------

type Extras = Record<string, { mode?: "set" | "add"; depth?: number; invert?: boolean }>;
const safeId = (s: string) => s.replace(/[^A-Za-z0-9._:-]/g, "_");

/** Does the song hold macro targets in patches, or a colour in a node's data? */
export function needsMigration(song: Song): boolean {
  return song.channels.some((ch) => {
    const head = ch.instrument?.nodes[0];
    return ch.instrument !== undefined && (ch.instrument.macros.some((m) => m.targets.length > 0) || head?.state.data.connectionExtras !== undefined || head?.state.data.colour !== undefined);
  });
}

/**
 * The commands that move every macro target onto the table and `data.colour` onto `Channel.colour`, as ONE envelope.
 * A target whose node or macro is gone is dropped (it could not be a valid cable). Empty when there is nothing to move.
 */
export function migrationCommands(song: Song): Command[] {
  const updates: Command[] = [];
  const rows: Command[] = [];
  const taken = new Set(song.connections.map((c) => c.id));
  const fresh = (base: string) => {
    let id = base, n = 1;
    while (taken.has(id)) id = `${base}-${++n}`;
    taken.add(id);
    return id;
  };
  for (const ch of song.channels) {
    const inst = ch.instrument;
    const head = inst?.nodes[0];
    if (inst === undefined || head === undefined) continue;
    const extras = head.state.data.connectionExtras as Extras | undefined;
    const colour = head.state.data.colour;
    if (!(inst.macros.some((m) => m.targets.length > 0) || extras !== undefined || colour !== undefined)) continue;
    const instrument = structuredClone(inst);
    for (const m of instrument.macros) {
      for (const t of m.targets) {
        const x = extras?.[`${m.id}/${t.target.param}`];
        const target: ConnectionTarget | undefined = t.target.node === "macro" ? (instrument.macros.some((o) => o.id === t.target.param) ? { kind: "macro", channel: ch.id, ref: t.target.param } : undefined) : t.target.node === head.id ? { kind: "instrument", channel: ch.id, param: t.target.param } : undefined;
        if (target === undefined) continue;
        const item = { id: fresh(safeId(`cab-${ch.id}-${m.id}-${t.target.param}`)), source: { kind: "macro", channel: ch.id, ref: m.id }, target, min: t.min, max: t.max, curve: t.curve, mode: x?.mode ?? t.mode, depth: x?.depth ?? t.depth, invert: x?.invert ?? t.invert, smoothMs: 0, on: true };
        rows.push({ op: "add", coll: "connections", item });
      }
      m.targets = [];
    }
    const { connectionExtras: _e, colour: _c, ...data } = instrument.nodes[0]!.state.data;
    instrument.nodes[0]!.state = { ...instrument.nodes[0]!.state, data };
    const patch: Record<string, unknown> = { instrument };
    if (typeof colour === "string" && colour.length <= 24 && ch.colour === undefined) patch.colour = colour;
    updates.push({ op: "update", coll: "channels", id: ch.id, patch });
  }
  return [...updates, ...rows];
}

export const MIGRATION_NOTICE = "This song's macro connections now live in the song's own table of connections, and track colours on the tracks. Nothing sounds different.";

// ---------- the catalog: where a cable can go ----------

export type Scope = "this" | "tracks" | "returns" | "master" | "controls";
export const SCOPE_LABEL: Record<Scope, string> = { this: "This track", tracks: "Other tracks", returns: "Returns", master: "Master", controls: "Controls & macros" };
export const SCOPES: readonly Scope[] = ["this", "tracks", "returns", "master", "controls"];

/** Why a target may be suggested: a Quick knob of an instrument, a send level, a main knob of an effect. */
export type Role = "quick" | "send" | "fx" | "other";

export type TargetEntry = {
  /** Stable id (the target's key). */
  id: string;
  scope: Scope;
  /** The owner's name: "Bass", "Reverb", "Master". */
  group: string;
  label: string;
  target: ConnectionTarget;
  param: ModuleParam;
  /** The layout's item for the parameter (label, percent, note), when it has one. */
  item?: Item;
  role: Role;
  /** Returns and the master: the reach is capped and a warning chip is shown. */
  capped: boolean;
};

/** The main knobs of each effect module (the same lists the effect sheets show). */
const FX_MAIN: Record<string, Item[]> = { profilter: [{ param: "cutoff", label: "Cutoff" }, { param: "reso", label: "Resonance" }, { param: "drive", label: "Drive" }, { param: "spread", label: "Spread" }, { param: "mix", label: "Mix" }], proeq: Array.from({ length: 8 }, (_, i) => ["freq", "gain", "q"].map(param => ({ param: `b${i + 1}_${param}`, label: `Band ${i + 1} · ${param === "freq" ? "Freq" : param === "q" ? "Q" : "Gain"}` }))).flat(), eq3: EQ_GAIN_ITEMS, comp: COMP_MAIN_ITEMS, zita: REVERB_ITEMS, room: REVERB_LAYOUTS.room.main, space: REVERB_LAYOUTS.space.main, delay: DELAY_ITEMS.filter((i) => i.control !== "switch"), limiter: LIMITER_ITEMS, vowel: VOWEL_LAYOUT.plates.flatMap((p) => p.items ?? []) };

/** Which roles are suggested first for each kind of source. */
export const SUGGESTED_ROLES: Record<ConnectionSource["kind"], readonly Role[]> = {
  control: ["quick", "send", "fx"],
  shape: ["quick", "send", "fx"],
  macro: ["quick", "send", "fx"],
  note: ["quick"],
  meter: ["fx", "send"],
  modulator: ["quick"],
  song: ["quick", "fx"],
  midi: ["quick", "send", "fx"],
};

// A cable target is what the module spec calls cablable (schema/spec.ts): a slider the user owns. A descriptor's `hidden` tag marks a parameter the host writes (the kick's `accent_on`).
const sliderLike = (p: ModuleParam) => p.type === "slider" && p.hidden !== true && !NOTE_DRIVEN.includes(p.name) && !HOST_WRITTEN.includes(p.name);
const padLabel = (name: string) => {
  const m = /^pad(\d+)\//.exec(name);
  return m === null ? undefined : `Pad ${m[1]}`;
};

/** Every parameter a cable can drive in the song, with its scope relative to `home` (the source's own track, when it has one). */
export function targetCatalog(song: Song, home?: string): TargetEntry[] {
  const out: TargetEntry[] = [];
  const push = (e: Omit<TargetEntry, "id">) => out.push({ ...e, id: targetKey(e.target) });
  const inserts = (owner: string, scope: Scope, group: string, capped: boolean) => {
    for (const n of [...insertNodesOf(song, owner), ...(song.channels.find((c) => c.id === owner)?.instrument?.nodes.filter((n) => MOD_NAMES[n.module.id] !== undefined) ?? [])]) {
      const facts = moduleFacts(n.module.id);
      if (facts === undefined) continue;
      const main = FX_MAIN[n.module.id] ?? [];
      for (const p of facts.parameters.filter(sliderLike)) {
        const item = main.find((i) => i.param === p.name && (n.module.id !== "proeq" || (n.state.params[`b${p.name.match(/^b(\d+)_/)?.[1]}_on`] ?? 0) >= .5));
        push({ scope, group, label: `${facts.name} · ${item?.label ?? p.label ?? humanize(p.name)}`, target: { kind: "insert", owner, node: n.id, param: p.name }, param: p, ...(item === undefined ? {} : { item }), role: item === undefined ? "other" : "fx", capped });
      }
    }
  };
  for (const ch of song.channels) {
    const scope: Scope = ch.id === home ? "this" : "tracks";
    const head = instrumentRoot(ch.instrument);
    const facts = head === undefined ? undefined : moduleFacts(head.module.id);
    if (head !== undefined && facts !== undefined) {
      const quick = LAYOUTS[facts.id]?.quick ?? [];
      for (const p of facts.parameters.filter(sliderLike)) {
        const item = quick.find((i) => i.param === p.name);
        const pad = padLabel(p.name);
        push({ scope, group: ch.name, label: `${pad === undefined ? "" : `${pad} · `}${item?.label ?? p.label ?? humanize(p.name)}`, target: { kind: "instrument", channel: ch.id, param: p.name }, param: p, ...(item === undefined ? {} : { item }), role: item === undefined ? "other" : "quick", capped: false });
      }
    }
    push({ scope, group: ch.name, label: "Volume", target: { kind: "strip", owner: ch.id, param: "volDb" }, param: STRIP_FACTS.volDb, role: "other", capped: false });
    push({ scope, group: ch.name, label: "Pan", target: { kind: "strip", owner: ch.id, param: "pan" }, param: STRIP_FACTS.pan, role: "other", capped: false });
    for (const s of ch.sends) {
      const bus = song.buses.find((b) => b.id === s.bus);
      if (bus !== undefined) push({ scope, group: ch.name, label: `Send to ${bus.name}`, target: { kind: "strip", owner: ch.id, param: "sendLevel", bus: bus.id }, param: STRIP_FACTS.sendLevel, role: "send", capped: false });
    }
    inserts(ch.id, scope, ch.name, false);
  }
  for (const b of song.buses) {
    push({ scope: "returns", group: b.name, label: "Level", target: { kind: "strip", owner: b.id, param: "volDb" }, param: STRIP_FACTS.volDb, role: "other", capped: true });
    push({ scope: "returns", group: b.name, label: "Pan", target: { kind: "strip", owner: b.id, param: "pan" }, param: STRIP_FACTS.pan, role: "other", capped: true });
    inserts(b.id, "returns", b.name, true);
  }
  push({ scope: "master", group: "Master", label: "Level", target: { kind: "strip", owner: "master", param: "volDb" }, param: STRIP_FACTS.volDb, role: "other", capped: true });
  inserts("master", "master", "Master", true);
  for (const c of song.surface.controls) push({ scope: "controls", group: "Controls", label: sourceName(song, { kind: "control", ref: c.id }), target: { kind: "control", ref: c.id }, param: MACRO_FACTS, role: "other", capped: false });
  for (const ch of song.channels) {
    if (ch.instrument === undefined) continue;
    for (const m of macrosOf(song, ch.id)) push({ scope: "controls", group: "Macros", label: `${ch.name} · ${m.name}`, target: { kind: "macro", channel: ch.id, ref: m.id }, param: MACRO_FACTS, role: "other", capped: false });
  }
  return out;
}

/** The entries suggested first for a kind of source, in the order of its roles; for a source with a track, that track's knobs first. */
export function suggestedEntries(entries: readonly TargetEntry[], kind: ConnectionSource["kind"], home?: string): TargetEntry[] {
  const roles = SUGGESTED_ROLES[kind];
  const pool = entries.filter((e) => roles.includes(e.role) && e.scope !== "controls");
  const scoped = home === undefined || kind === "control" ? pool : pool.filter((e) => e.scope === "this");
  return [...scoped].sort((a, b) => roles.indexOf(a.role) - roles.indexOf(b.role) || Number(b.scope === "this") - Number(a.scope === "this"));
}

/** The entry a target names, or undefined. */
export const entryFor = (entries: readonly TargetEntry[], t: ConnectionTarget): TargetEntry | undefined => entries.find((e) => e.id === targetKey(t));

// ---------- commands ----------

const nextId = (song: Song, taken: Set<string>, prefix: string) => {
  let n = song.connections.length + taken.size + 1;
  while (song.connections.some((c) => c.id === `${prefix}${n}`) || taken.has(`${prefix}${n}`)) n++;
  taken.add(`${prefix}${n}`);
  return `${prefix}${n}`;
};

export type Draft = Partial<Pick<Connection, "min" | "max" | "curve" | "mode" | "depth" | "invert" | "smoothMs" | "name" | "on">>;

/** What a fresh cable reaches: the target's full range, except levels, which start gentler. */
export function defaultReach(e: Pick<TargetEntry, "target" | "param">): { min: number; max: number } {
  const t = e.target;
  if (t.kind === "strip" && t.param === "volDb") return { min: -24, max: 0 };
  if (t.kind === "strip" && t.param === "sendLevel") return { min: -36, max: -6 };
  return { min: e.param.min, max: e.param.max };
}

/** The macros a cable names must be in the patch first: commands that write them (none when they are there). */
function prerequisites(song: Song, ends: readonly (ConnectionSource | ConnectionTarget)[]): Command[] {
  const out: Command[] = [];
  const done = new Set<string>();
  for (const e of ends) {
    if (e.kind !== "macro" || done.has(e.channel)) continue;
    done.add(e.channel);
    const c = ensureMacrosCommand(song, e.channel);
    if (c !== undefined) out.push(c);
  }
  return out;
}

/** The validator's words for a problem, with ids turned into names. */
export function humanMessage(song: Song, message: string): string {
  return message.replace(/(control|macro):[A-Za-z0-9._:-]+(\/[A-Za-z0-9._:-]+)?/g, (k) => {
    if (k.startsWith("control:")) {
      const [id, axis] = k.slice(8).split("/");
      return sourceName(song, { kind: "control", ref: id!, ...(axis === "y" ? { axis: "y" as const } : {}) });
    }
    const [channel, ref] = k.slice(6).split("/");
    return sourceName(song, { kind: "macro", channel: channel!, ref: ref! });
  });
}

/** Would these commands make a valid song? The validator's own sentence when not (a loop, a cable into itself, a thing that is not there), else undefined. */
export function commandsProblem(song: Song, commands: readonly Command[]): string | undefined {
  try {
    applyCommands(song, [...commands]);
    return undefined;
  } catch (e) {
    const problems = (e as { problems?: { severity: string; path: string; message: string }[] }).problems;
    const first = problems?.find((p) => p.severity === "error" && (p.path.startsWith("connections") || p.path.startsWith("surface")));
    return humanMessage(song, first?.message ?? (e instanceof Error ? e.message : String(e)));
  }
}

export type CableResult = { commands: Command[]; problem?: undefined } | { commands?: undefined; problem: string };

/** A new cable from a source to a target: its reach from the target's range, capped where it must be. The macros it names are written first. */
export function addCable(song: Song, source: ConnectionSource, entry: Pick<TargetEntry, "target" | "param">, draft: Draft = {}, taken: Set<string> = new Set()): CableResult {
  if (connectionsFrom(song, source).some((c) => sameTarget(c.target, entry.target))) return { problem: `${sourceName(song, source)} already drives that.` };
  const cycle = modulationOrder({ ...song, connections: [...song.connections, { source, target: entry.target } as Connection] }).cycle;
  if (cycle?.some((key) => key.startsWith("modulator:"))) return { problem: humanMessage(song, cycleProblem(cycle)) };
  const reach = defaultReach(entry);
  const row = capRow(song, { id: nextId(song, taken, "cable"), source, target: entry.target, min: reach.min, max: reach.max, curve: "linear" as const, mode: "add" as const, depth: 1, invert: false, smoothMs: 0, on: true, ...draft });
  const commands: Command[] = [...prerequisites(song, [source, entry.target]), { op: "add", coll: "connections", item: row }];
  const problem = commandsProblem(song, commands);
  return problem === undefined ? { commands } : { problem };
}

/** Change a cable: ONE command. A new target goes through the validator (a loop is refused) and through the cap. */
export function setCable(song: Song, id: string, patch: Partial<Pick<Connection, "target" | "min" | "max" | "curve" | "mode" | "depth" | "invert" | "smoothMs" | "on" | "name">>): CableResult {
  const row = song.connections.find((c) => c.id === id);
  if (row === undefined) return { problem: "That cable is not in the song." };
  const next = capRow(song, { ...row, ...patch, ...(patch.depth === undefined ? {} : { depth: clamp01(patch.depth) }) });
  const cycle = modulationOrder({ ...song, connections: song.connections.map((c) => c.id === id ? next : c) }).cycle;
  if (cycle?.some((key) => key.startsWith("modulator:"))) return { problem: humanMessage(song, cycleProblem(cycle)) };
  const commands: Command[] = [...prerequisites(song, [next.target]), { op: "update", coll: "connections", id, patch: { target: next.target, min: next.min, max: next.max, curve: next.curve, mode: next.mode, depth: next.depth, invert: next.invert, smoothMs: next.smoothMs, on: next.on, ...(next.name === undefined ? {} : { name: next.name }) } }];
  const problem = patch.target === undefined ? undefined : commandsProblem(song, commands);
  return problem === undefined ? { commands } : { problem };
}

export const removeCable = (id: string): Command => ({ op: "remove", coll: "connections", id });

/** A source that is no more: its cables go with it (the validator refuses a cable that starts or ends at nothing). */
export const cablesOfControl = (song: Song, controlId: string): Connection[] => song.connections.filter((c) => (c.source.kind === "control" && c.source.ref === controlId) || (c.target.kind === "control" && c.target.ref === controlId));

/**
 * "Crossfade two tracks": a slider moving A's volume from its top to its floor and B's the other way. Both rows SET the volume
 * (so the fader's own value does not matter), both use the exponential curve on a 12 dB reach (B runs the slider backwards), so the two meet
 * 3 dB down in the middle, which is equal power (two signals at -3 dB sum to the level of one). The far ends stop at -12 dB, not silence: the
 * converter works in dB, where a gain curve to silence needs a curve the schema does not have (see the report).
 */
export const CROSSFADE_FLOOR_DB = -12;
export function crossfadeCommands(song: Song, source: ConnectionSource, a: string, b: string): CableResult {
  if (a === b) return { problem: "Pick two different tracks to crossfade." };
  const nameA = nameOfOwner(song, a), nameB = nameOfOwner(song, b);
  const taken = new Set<string>();
  const row = (owner: string, invert: boolean, name: string) => ({ id: nextId(song, taken, "cable"), source, target: { kind: "strip" as const, owner, param: "volDb" as const }, min: 0, max: CROSSFADE_FLOOR_DB, curve: "exponential" as const, mode: "set" as const, depth: 1, invert, smoothMs: 0, on: true, name });
  const rows = [row(a, false, `Crossfade ${nameA}→${nameB}`), row(b, true, `Crossfade ${nameA}→${nameB}`)];
  for (const r of rows) if (connectionsFrom(song, source).some((c) => sameTarget(c.target, r.target))) return { problem: `${sourceName(song, source)} already drives the volume of ${nameOfOwner(song, r.target.owner)}.` };
  const commands: Command[] = [...prerequisites(song, [source]), ...rows.map((item): Command => ({ op: "add", coll: "connections", item }))];
  const problem = commandsProblem(song, commands);
  return problem === undefined ? { commands } : { problem };
}

// ---------- the picker's groups ----------

export type OptionGroup = { id: string; label: string; entries: TargetEntry[] };

/** The target picker's groups: "Marked" (when there are marks), then "Suggested" (per kind of source), then one group per scope with what is left. Empty groups are left out. */
export function optionGroups(entries: readonly TargetEntry[], kind: ConnectionSource["kind"], home?: string, marked: readonly TargetEntry[] = []): OptionGroup[] {
  const suggested = suggestedEntries(entries, kind, home);
  const ids = new Set(suggested.map((e) => e.id));
  // "Marked" (the parameters the user marked in wiring mode, wire.ts) comes in front of Suggested; the same parameters stay in their own scopes too.
  const groups: OptionGroup[] = [{ id: "marked", label: "Marked", entries: [...marked] }, { id: "suggested", label: "Suggested", entries: suggested }];
  for (const scope of SCOPES) groups.push({ id: scope, label: scope === "tracks" && home === undefined ? "Tracks" : SCOPE_LABEL[scope], entries: entries.filter((e) => e.scope === scope && !ids.has(e.id)) });
  return groups.filter((g) => g.entries.length > 0);
}

/** Does this source offer "Crossfade two tracks"? A slider or a knob on the surface, or a macro, with two tracks to fade. */
export function offersCrossfade(song: Song, source: ConnectionSource): boolean {
  if (song.channels.length < 2) return false;
  if (source.kind === "macro") return true;
  if (source.kind !== "control") return false;
  const c = controlOf(song, source.ref);
  return c?.type === "slider" || c?.type === "knob";
}
