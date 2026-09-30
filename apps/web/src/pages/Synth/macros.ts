// Macros: four knobs per instrument channel, each connected to any number of targets: the instrument's parameters,
// and the other macros. A connection is converted to the target's own units by connections.ts (pure, unit space).
//
// STORAGE. The instrument patch's `macros` (schema `Patch.macros`: id, name, value 0..1, targets { target: { node, param },
// min, max, curve }). A target that is another macro is addressed { node: "macro", param: "<macro id>" }. The schema's target
// has no fields for the rest of a connection (mode, depth, invert), and its parser drops keys it does not know, so
// those three ride in the instrument node's `state.data.connectionExtras` ("<macro id>/<param>": { mode, depth, invert }),
// written in the SAME command as the macros, so they travel with the patch (and with a Sound). A missing entry means the
// defaults (mode "add", depth 1, invert false). If the schema gains the fields, only `macrosOf` and `writeMacros` change.
//
// WHERE DERIVED VALUES LIVE. The song stores the macro's VALUE and the connections, never the parameter values they make.
// `paramValue` (params.ts) asks `connectedValue` for a target's value: the parameter's own stored value (the knob) is the base,
// and the connections move it (they sum in unit space). So undo, redo, a reload and an agent's edit need nothing special, audio.ts
// keeps an engine slot for every connected parameter (the engine reads only the stored value) and sends what paramValue says, and while
// a macro knob is dragged every target gets a live value (`liveValues`). Live touch on the target's own knob beats the connection.
//
// No DOM here.
import type { Command, Song } from "@creation-studio/synth";
import { clamp01 } from "./controls/logic.ts";
import { DEFAULT_CONNECTION, MACRO_SPEC, cycleMessage, reach, resolve, sortConnections, specOf, wouldCycle, type ConnSpec, type Connection, type Curve } from "./connections.ts";
import type { ControlModel, PanelModel } from "./layouts.ts";
import { moduleFacts, paramDefault, type ModuleParam } from "./modules.ts";

export const MACRO_COUNT = 4;
export type MacroCurve = Curve;
export { CURVES as MACRO_CURVES } from "./connections.ts";

/** The node id a macro-to-macro connection uses as its target's node. */
export const MACRO_NODE = "macro";

export type MacroTarget = { target: { node: string; param: string } } & Connection;
export type MacroModel = { id: string; name: string; value: number; targets: MacroTarget[] };

export const macroId = (n: number) => `m${n}`;
export const defaultMacroName = (n: number) => `Macro ${n}`;

const headOf = (song: Song, channelId: string) => song.channels.find((c) => c.id === channelId)?.instrument?.nodes[0];
const extraKey = (macro: string, param: string) => `${macro}/${param}`;
const asCurve = (c: string): Curve => (c === "exponential" || c === "logarithmic" ? c : "linear");

type Extras = Record<string, { mode?: "set" | "add"; depth?: number; invert?: boolean }>;

/** The four macros of a channel, made up (value 0, no targets) where the song has none yet. */
export function macrosOf(song: Song, channelId: string): MacroModel[] {
  const inst = song.channels.find((c) => c.id === channelId)?.instrument;
  const have = inst?.macros ?? [];
  const extras = ((inst?.nodes[0]?.state.data.connectionExtras as Extras | undefined) ?? {});
  return Array.from({ length: MACRO_COUNT }, (_, i) => {
    const m = have.find((x) => x.id === macroId(i + 1)) ?? have[i];
    if (m === undefined) return { id: macroId(i + 1), name: defaultMacroName(i + 1), value: 0, targets: [] };
    return {
      id: m.id,
      name: m.name,
      value: m.value,
      targets: m.targets.map((t): MacroTarget => {
        const x = extras[extraKey(m.id, t.target.param)] ?? {};
        return { target: { ...t.target }, min: t.min, max: t.max, curve: asCurve(t.curve), mode: x.mode ?? DEFAULT_CONNECTION.mode, depth: x.depth ?? DEFAULT_CONNECTION.depth, invert: x.invert ?? DEFAULT_CONNECTION.invert };
      }),
    };
  });
}

// ---------- evaluating ----------

/** The converter spec of a target: from the module's facts when they are loaded, else from the connection's own range. */
function specFor(song: Song, channelId: string, t: MacroTarget): ConnSpec {
  if (t.target.node === MACRO_NODE) return MACRO_SPEC;
  const id = headOf(song, channelId)?.module.id;
  const p = id === undefined ? undefined : moduleFacts(id)?.parameters.find((x) => x.name === t.target.param);
  return specOf(p ?? { min: Math.min(t.min, t.max), max: Math.max(t.min, t.max) });
}

/** The knob's own value of a parameter: what the song stores, else the module's default. */
function baseOf(song: Song, channelId: string, nodeId: string, param: string): number {
  const node = headOf(song, channelId);
  return (node?.id === nodeId ? node.state.params[param] : undefined) ?? (node === undefined ? undefined : paramDefault(node.module.id, param)) ?? 0;
}

export type Evaluation = {
  /** Each macro's effective value (its knob plus what other macros add), by id. */
  macros: Map<string, number>;
  /** The value of every connected parameter, by `node/param`, and the connections that make it. */
  params: Map<string, { value: number; base: number; from: { macro: string; target: MacroTarget }[] }>;
  /** Set when the macro-to-macro connections go round in a circle: those connections are ignored until it is fixed. */
  cycle?: string[];
};

/** Evaluate all of a channel's connections. `override` sets one macro's knob value (a drag in progress). */
export function evaluateChannel(song: Song, channelId: string, override?: { macro: string; value: number }): Evaluation {
  const macros = macrosOf(song, channelId).map((m) => (override?.macro === m.id ? { ...m, value: clamp01(override.value) } : m));
  const out: Evaluation = { macros: new Map(), params: new Map() };
  const ids = macros.map((m) => m.id);
  const chain = macros.flatMap((m) => m.targets.filter((t) => t.target.node === MACRO_NODE && ids.includes(t.target.param)).map((t) => ({ from: m.id, to: t.target.param })));
  const sorted = sortConnections(ids, chain);
  if ("cycle" in sorted) out.cycle = sorted.cycle;
  const order = "order" in sorted ? sorted.order : ids;
  for (const id of order) {
    const m = macros.find((x) => x.id === id)!;
    const inputs = "cycle" in sorted ? [] : macros.flatMap((o) => o.targets.filter((t) => t.target.node === MACRO_NODE && t.target.param === id).map((t) => ({ c: t, source: out.macros.get(o.id) ?? o.value })));
    out.macros.set(id, resolve(MACRO_SPEC, m.value, inputs));
  }
  const groups = new Map<string, { node: string; param: string; list: { macro: string; target: MacroTarget }[] }>();
  for (const m of macros) for (const t of m.targets) {
    if (t.target.node === MACRO_NODE) continue;
    const key = `${t.target.node}/${t.target.param}`;
    const g = groups.get(key) ?? { node: t.target.node, param: t.target.param, list: [] };
    g.list.push({ macro: m.id, target: t });
    groups.set(key, g);
  }
  for (const [key, g] of groups) {
    const base = baseOf(song, channelId, g.node, g.param);
    const spec = specFor(song, channelId, g.list[0]!.target);
    out.params.set(key, { value: resolve(spec, base, g.list.map((x) => ({ c: x.target, source: out.macros.get(x.macro) ?? 0 }))), base, from: g.list });
  }
  return out;
}

/** A parameter's value with the connections on it applied to `base` (the knob's own value). No connection: `base`. */
export function connectedValue(song: Song, channelId: string, nodeId: string, param: string, base: number): number {
  const inst = song.channels.find((c) => c.id === channelId)?.instrument;
  if (inst === undefined || !inst.macros.some((m) => m.targets.some((t) => t.target.param === param && t.target.node === nodeId))) return base;
  return evaluateChannel(song, channelId).params.get(`${nodeId}/${param}`)?.value ?? base;
}

/** The connections on one parameter, and where they reach (for the ring), or undefined when it has none. */
export function connectionsOn(song: Song, channelId: string, nodeId: string, param: string): { macro: MacroModel; target: MacroTarget; reach: [number, number] }[] {
  const base = baseOf(song, channelId, nodeId, param);
  const out: { macro: MacroModel; target: MacroTarget; reach: [number, number] }[] = [];
  for (const m of macrosOf(song, channelId)) for (const t of m.targets) if (t.target.node === nodeId && t.target.param === param) out.push({ macro: m, target: t, reach: reach(specFor(song, channelId, t), base, t) });
  return out;
}

/** Every instrument parameter some macro targets, by channel: the engine slots audio.ts keeps bound. */
export function macroTargetList(song: Song): { channel: string; node: string; param: string }[] {
  const out: { channel: string; node: string; param: string }[] = [];
  for (const c of song.channels) for (const m of c.instrument?.macros ?? []) for (const t of m.targets) {
    if (t.target.node === MACRO_NODE) continue;
    if (!out.some((o) => o.channel === c.id && o.param === t.target.param && o.node === t.target.node)) out.push({ channel: c.id, node: t.target.node, param: t.target.param });
  }
  return out;
}

/** The live values to send while macro `id` is dragged to `value`: every parameter a macro reaches (directly or through another macro), as it would be. */
export function liveValues(song: Song, channelId: string, id: string, value: number): { param: string; value: number }[] {
  const ev = evaluateChannel(song, channelId, { macro: id, value });
  return [...ev.params.values()].flatMap((p) => p.from.map((f) => ({ param: f.target.target.param, value: p.value }))).filter((v, i, all) => all.findIndex((x) => x.param === v.param) === i);
}

// ---------- commands ----------

/** Rewrite the channel's macros (all four, made up where missing) as ONE command: the instrument patch copied with `macros` and the extras replaced. */
function writeMacros(song: Song, channelId: string, change: (macros: MacroModel[]) => MacroModel[]): Command | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  if (channel?.instrument === undefined || channel.instrument.nodes[0] === undefined) return undefined;
  const instrument = structuredClone(channel.instrument);
  const next = change(macrosOf(song, channelId));
  instrument.macros = next.map((m) => ({ id: m.id, name: m.name, value: m.value, targets: m.targets.map((t) => ({ target: { ...t.target }, min: t.min, max: t.max, curve: t.curve, mode: t.mode, depth: t.depth, invert: t.invert })) }));
  const extras: Extras = {};
  for (const m of next) for (const t of m.targets) if (t.mode !== DEFAULT_CONNECTION.mode || t.depth !== DEFAULT_CONNECTION.depth || t.invert !== DEFAULT_CONNECTION.invert) extras[extraKey(m.id, t.target.param)] = { mode: t.mode, depth: t.depth, invert: t.invert };
  const data = { ...instrument.nodes[0]!.state.data };
  if (Object.keys(extras).length > 0) data.connectionExtras = extras;
  else delete data.connectionExtras;
  instrument.nodes[0]!.state = { ...instrument.nodes[0]!.state, data };
  return { op: "update", coll: "channels", id: channelId, patch: { instrument } };
}

const edit = (song: Song, channelId: string, id: string, f: (m: MacroModel) => MacroModel) => writeMacros(song, channelId, (all) => all.map((m) => (m.id === id ? f(m) : m)));

/** The macro's value (0..1): what a released macro knob commits. */
export const macroValueCommand = (song: Song, channelId: string, id: string, value: number) => edit(song, channelId, id, (m) => ({ ...m, value: clamp01(value) }));
export const renameMacroCommand = (song: Song, channelId: string, id: string, name: string) => edit(song, channelId, id, (m) => ({ ...m, name: name.trim() === "" ? m.name : name.trim().slice(0, 40) }));

export type NewTarget = { param: string; min: number; max: number; curve?: Curve; mode?: "set" | "add"; depth?: number; invert?: boolean; /** "macro" to drive another macro; default the instrument's node. */ node?: string };

/** Why a target cannot be added to macro `id`: it is there already, or it would make the macros drive each other in a circle. A sentence, or undefined. */
export function addTargetProblem(song: Song, channelId: string, id: string, t: Pick<NewTarget, "param" | "node">): string | undefined {
  const macros = macrosOf(song, channelId);
  const m = macros.find((x) => x.id === id);
  if (m === undefined) return "That macro does not exist.";
  const node = t.node ?? headOf(song, channelId)?.id ?? "";
  if (m.targets.some((x) => x.target.param === t.param && x.target.node === node)) return `${m.name} already drives that.`;
  if (node === MACRO_NODE) {
    const edges = macros.flatMap((o) => o.targets.filter((x) => x.target.node === MACRO_NODE).map((x) => ({ from: o.id, to: x.target.param })));
    const cycle = wouldCycle(macros.map((x) => x.id), edges, { from: id, to: t.param });
    if (cycle !== undefined) return cycleMessage(cycle.map((c) => macros.find((x) => x.id === c)?.name ?? c));
  }
  return undefined;
}

/** Add a connection: a parameter of the channel's instrument (its full range by default), or another macro. undefined when it is refused (see addTargetProblem). */
export function addTargetCommand(song: Song, channelId: string, id: string, t: NewTarget): Command | undefined {
  if (addTargetProblem(song, channelId, id, t) !== undefined) return undefined;
  const node = t.node ?? headOf(song, channelId)?.id;
  if (node === undefined) return undefined;
  return edit(song, channelId, id, (m) => ({ ...m, targets: [...m.targets, { target: { node, param: t.param }, min: t.min, max: t.max, curve: t.curve ?? "linear", mode: t.mode ?? DEFAULT_CONNECTION.mode, depth: t.depth ?? DEFAULT_CONNECTION.depth, invert: t.invert ?? DEFAULT_CONNECTION.invert }] }));
}
export const removeTargetCommand = (song: Song, channelId: string, id: string, index: number) => edit(song, channelId, id, (m) => ({ ...m, targets: m.targets.filter((_, i) => i !== index) }));

export type TargetPatch = { node?: string; param?: string; min?: number; max?: number; curve?: Curve; mode?: "set" | "add"; depth?: number; invert?: boolean };
export const setTargetCommand = (song: Song, channelId: string, id: string, index: number, patch: TargetPatch) =>
  edit(song, channelId, id, (m) => ({ ...m, targets: m.targets.map((t, i) => (i === index ? { ...t, ...(patch.param === undefined ? {} : { target: { node: patch.node ?? t.target.node, param: patch.param } }), ...(patch.min === undefined ? {} : { min: patch.min }), ...(patch.max === undefined ? {} : { max: patch.max }), ...(patch.curve === undefined ? {} : { curve: patch.curve }), ...(patch.mode === undefined ? {} : { mode: patch.mode }), ...(patch.depth === undefined ? {} : { depth: clamp01(patch.depth) }), ...(patch.invert === undefined ? {} : { invert: patch.invert }) } : t)) }));

/** The parameters a connections panel can offer for a panel model: every control on the plates and the envelope stages, once each, without switches. */
export function paramChoices(panel: PanelModel): ControlModel[] {
  const out: ControlModel[] = [];
  const add = (c: ControlModel) => {
    if (c.control !== "switch" && !out.some((o) => o.param === c.param)) out.push(c);
  };
  for (const p of panel.plates) {
    if (p.envelope !== undefined) {
      for (const c of Object.values(p.envelope.params)) add(c);
      if (p.envelope.sync !== undefined) {
        add(p.envelope.sync.decay);
        add(p.envelope.sync.release);
      }
    }
    for (const c of p.controls) add(c);
  }
  return out;
}

/** The converter spec of a panel control (for the rows of the connections panel). */
export const specOfControl = (c: ControlModel): ConnSpec => specOf(c.native as ModuleParam);
