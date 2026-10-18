// Song → engine program. Each channel becomes: instrument (or audio source) → insert chain →
// strip (fader, pan, mute, duck) into its bus; sends are extra strips into return buses; buses
// run their inserts and feed their parent; the master runs its inserts and its strip feeds the
// output. Paths are latency-compensated, and channels run in an order that puts sidechain and
// duck sources first.
import { PATCH_IN, PATCH_OUT, type Patch, type PatchNode } from "../schema/patch.ts";
import { upgradeSong } from "../schema/upgrade.ts";
import { instrumentRoot } from "../schema/address.ts";
import { busNode, chNode, MASTER, routeEdges, songRouteOrder } from "./deps.ts";
import { planGraph, type GraphNode, type PlannedInput } from "./graph.ts";
import { moduleSpec, type ModuleSpec, type PortSpec } from "../schema/spec.ts";
import type { Channel, Song } from "../schema/song.ts";
import { canvasMacroRows, nodeTargetId, specOfTarget, type BayPlan, type BayRowPlan, type BaySource, type BayTargetPlan, type ShapePlan } from "./bay.ts";
import { ChainCanvasData } from "../schema/chaincanvas.ts";
import { canvasValues } from "../canvas/faust.ts";
import { FEEDBACK_MAX_GAIN } from "./ringdelay.ts";
import { CANVAS_BLEND, canvasBlendInfo } from "../canvas/blend.ts";
import { expandCanvasPatch, CANVAS_PASS, CANVAS_STRIP } from "../canvas/hybrid.ts";
import { canvasTarget } from "../canvas/target.ts";
import type { Converter, ParamFacts } from "./convert.ts";
import { capConverter, isNodeSource, isReturnOrMaster, nodeOrder, nodeValues, sourceKey, targetKey } from "./nodes.ts";
import { BLOCK, type Program, type Unit } from "./core.ts";
import { modulatorNodes, modulationOwner, modulationOrder } from "./modulation.ts";
import { isModType, seedOf, type ModPlan } from "./modulators.ts";
import { wavetableData, wavetableWarmModes } from "./wavetable.ts";
import { parsePsyfxSeq, SEQ_RATES, type PsyfxSeqPlan } from "./psyfxseq.ts";
import { synthData } from "./samplesynth.ts";
import { OUTPUT_CEILING_DB, OUTPUT_LIMITER_KEY } from "./output.ts";
import { freezeStatus, frozenState } from "../freeze.ts";

/** What the compiler needs to know about a module type (from its descriptor and Faust metadata). */
export type ModuleInfo = {
  type: string; instrument: boolean; voices: number; inputs: number; outputs: number; latencySamples: number;
  /** A module the engine core runs natively instead of as WASM: "sampler" is the Drum Kit (sampler.ts), "samplesynth" the Sample Synth (samplesynth.ts). */
  native?: "sampler" | "samplesynth" | "wavetable" | "modulator" | "chaincanvas" | "oracle";
  /** The module's controllable parameters (no bargraphs) with their ranges: what a patch-bay cable needs to convert into the parameter's units. */
  params?: ModuleParam[];
  /** The normalized spec (schema/spec.ts): named ports, category, parameter capabilities. Both loaders fill it from the same descriptor. */
  spec?: ModuleSpec;
};
/** A module parameter as the patch bay needs it: name as the engine knows it (`cutoff`, `pad1/tune`), range, unit, taper, step, default. */
export type ModuleParam = ParamFacts & { name: string; default?: number };

/** The controllable parameters of a module descriptor (`parameters`, as descriptor.json lists them): bargraphs are readouts, not targets. */
export function moduleParams(desc: { parameters?: { address?: string; name?: string; type?: string; min: number; max: number; default?: number; step?: number; unit?: string; curve?: string }[] }): ModuleParam[] {
  return (desc.parameters ?? []).filter((p) => p.type !== "hbargraph" && p.type !== "vbargraph").map((p) => ({
    name: (p.address ?? p.name ?? "").replace(/^\/[^/]+\//, "") || (p.name ?? ""), min: p.min, max: p.max,
    ...(p.unit === undefined ? {} : { unit: p.unit }), ...(p.curve === "lin" || p.curve === "log" ? { curve: p.curve } : {}),
    ...(p.step === undefined ? {} : { step: p.step }), ...(p.default === undefined ? {} : { default: p.default }),
  }));
}

/**
 * What the compiler needs about a module, from its descriptor.json and (for Faust) its DSP metadata. The one builder both loaders use
 * (browser `transport.ts`, Node `faust.ts`), so they cannot drift; it also carries the normalized spec (DK1a).
 */
export function moduleInfoOf(type: string, desc: Record<string, any>, meta?: { inputs: number; outputs: number }): ModuleInfo {
  const spec = moduleSpec(type, desc, meta);
  if (type.startsWith("canvas:")) {
    const internal = new Set<string>(desc.canvasInternalParams ?? []);
    const params = moduleParams(desc).filter((p) => !internal.has(p.name));
    return { type, instrument: false, voices: 0, inputs: meta?.inputs ?? 2, outputs: meta?.outputs ?? 4, latencySamples: desc.latency ?? 0, params,
      spec: { ...spec, params: spec.params.filter((p) => !internal.has(p.name)) } };
  }
  if (desc.native) return { type, instrument: !!desc.isInstrument, voices: desc.faustMeta?.voices ?? 0, inputs: desc.hasAudioInput ? 2 : 0, outputs: 2, latencySamples: desc.latency ?? 0, native: desc.native, params: moduleParams(desc), spec };
  return { type, instrument: !!desc.isInstrument, voices: desc.faustMeta?.voices ?? 0, inputs: meta?.inputs ?? 0, outputs: meta?.outputs ?? 0, latencySamples: desc.latency ?? desc.latencySamples?.eco ?? 0, params: moduleParams(desc), spec };
}

/**
 * The sample asset ids of a Drum Kit node's 8 pads, from `state.data.pads` (a list of `{ asset: AssetRef, name? }`
 * or null): the song refers to samples by reference; the decoded data is loaded by the host and never stored in the song.
 */
export function padAssets(state: { data?: Record<string, unknown> } | undefined): (string | null)[] {
  const pads = Array.isArray(state?.data?.pads) ? (state!.data!.pads as unknown[]) : [];
  return Array.from({ length: 8 }, (_, i) => {
    const asset = (pads[i] as { asset?: { id?: unknown } } | null | undefined)?.asset;
    return typeof asset?.id === "string" ? asset.id : null;
  });
}

/** Every sample asset id a song's Drum Kits refer to. */
export function sampleAssets(song: Song): string[] {
  const ids = new Set<string>();
  for (const c of song.channels) { const f = frozenState(c); if (f) ids.add(f.asset.id); }
  for (const p of song.patterns) if (p.kind === "audio") ids.add(p.asset.id);
  for (const grid of song.oracle ?? []) for (const cell of grid.cells) { // ?? []: the library reads raw song files (older ones have no grid)
    if (cell.asset) ids.add(cell.asset.id);
    for (const asset of Object.values(cell.stems ?? {})) ids.add(asset.id);
  }
  for (const c of song.channels) for (const n of c.instrument?.nodes ?? []) {
    if (n.module.id === "drumkit") { for (const id of padAssets(n.state)) if (id) ids.add(id); }
    else if (n.module.id === "wavetable") { const data = wavetableData(n.state); for (const ref of [data.osc1Table, data.osc2Table]) if (ref.kind === "asset") ids.add(ref.id); }
    else if (n.module.id === "samplesynth") { const id = synthData(n.state).sample; if (id) ids.add(id); }
  }
  return [...ids];
}

/** A modulator node (LFO, envelope follower, random): no audio, a source of the patch bay (modulators.ts). */
const isModulator = (modules: Map<string, ModuleInfo>, moduleId: string) => modules.get(moduleId)?.native === "modulator" && isModType(moduleId);

export type Compiled = {
  program: Omit<Program, "modules">;
  types: string[];
  /** Unit keys for the transport: where to send a channel's notes and its strip parameters. */
  channels: Record<string, { instrument?: string; /** The audio player of an audio channel: where the transport sends its `audio` events. */ audio?: string; strip: string; latency: number }>;
  buses: Record<string, { strip: string }>;
  /** Actual latency at each named strip tap; export/freeze skip this, not a shared bus maximum. */
  stripLatencies?: Record<string, number>;
  master: string;
  /** Ducks the transport must drive from note times: strip key ← source channel. */
  ducks: { strip: string; from: string; depthDb: number; attackMs: number; releaseMs: number }[];
  /** Total latency added to every path so they line up, in samples. */
  latency: number;
  /** Latency added after the master input, including the final output limiter. Strip taps have their own `stripLatencies`. */
  masterLatency: number;
  /** A fresh freeze replaces the source; stale freezes run live and are announced by the page. */
  frozen?: Record<string, import("../freeze.ts").FrozenState>;
};

/** Modules whose hidden `reduction` bargraph is a patch-bay meter source (1 - gain). The Pro Gate and Pro Multiband join with the FX wave. */
const COMP_TYPES = new Set(["comp", "limiter", "progate", "promb"]);

/**
 * The song's patch-bay rows that the engine owns (sources: note, meter, song), resolved against the compiled graph. A row
 * whose source or target isn't in the graph (a bypassed insert, a module without that parameter, a send that is off) is
 * left out. Controls and macros follow the page/engine handover; native modulators run in every patch.
 */
function bayPlan(song: Song, units: Unit[], params: Record<string, Record<string, number>>, channels: Compiled["channels"], modules: Map<string, ModuleInfo>): BayPlan | undefined {
  const rows: BayRowPlan[] = [];
  const modulators: ModPlan[] = [];
  const targets = new Map<string, BayTargetPlan>();
  /** Channel faders that a cable moves (target id → channel): their post-fader sends follow. */
  const faders = new Map<string, Channel>();
  const unitByKey = new Map<string, Unit>();
  for (const u of units) if ("key" in u) unitByKey.set(u.key, u);
  const typeOf = (u: Unit | undefined) => (u && "type" in u ? u.type : undefined);
  const channelOf = (id: string) => song.channels.find((c) => c.id === id);
  // Native control nodes run independently of audio reachability, in every patch.
  for (const { address, node: n } of modulatorNodes(song)) {
    const owner = modulationOwner(address), key = `${owner}/${n.id}`;
    if (n.bypass || !isModulator(modules, n.module.id)) continue;
    // A frozen channel plays its rendered audio; its instrument and inserts, modulators included, do not run.
    if (channels[owner]?.audio === `${owner}/freeze`) continue;
    const peers = [...(song.channels.find((c) => c.id === owner)?.instrument?.nodes ?? []),
      ...(owner === "master" ? song.master.inserts.nodes : song.channels.find((c) => c.id === owner)?.inserts.nodes ?? song.buses.find((b) => b.id === owner)?.inserts.nodes ?? [])];
    if (peers.filter((p) => p.id === n.id).length !== 1) throw new CompileError(`Modulator ${key} has an ambiguous node id across patches.`);
    const type = n.module.id as ModPlan["type"];
    const from = typeof n.state.data?.source_channel === "string" ? n.state.data.source_channel : owner;
    const strip = units.find((u) => "key" in u && u.key === `${from}/strip`);
    params[key] = { ...n.state.params };
    modulators.push({ key, type, seed: seedOf(`${song.seed}:${key}`), params: { ...n.state.params },
      ...(channels[owner]?.instrument ? { instrument: channels[owner]!.instrument } : {}),
      ...(type === "envfollow" ? { strip: strip ? `${from}/strip` : `${owner}/strip` } : {}),
    });
  }
  const canvasMacros = canvasMacroRows(song, units, modules, params);
  for (const t of canvasMacros.targets) targets.set(t.id, t);
  const modByKey = new Map(modulators.map((m) => [m.key, m]));
  const dependency = modulationOrder(song);
  if (dependency.cycle?.some((key) => key.startsWith("modulator:"))) throw new CompileError(`Cables loop: ${dependency.cycle.join(" → ")}. A source can't end up driving itself.`);
  const modKeys = new Set(modulators.map((m) => m.key));
  // The painted shapes: every painted axis of every layer (cabled or not: the page reads its value). A note clock needs its channel's instrument.
  const shapePlans = new Map<string, ShapePlan>();
  // Modulation blocks: the blocks of automation patterns that name a shape, lane by lane (muted ones are not played).
  const patternById = new Map(song.patterns.map((p) => [p.id, p]));
  const placementsOf = (shapeId: string) => song.lanes.filter((l) => !l.muted).flatMap((l) => l.blocks).flatMap((b) => {
    const p = patternById.get(b.pattern);
    return p && p.kind === "automation" && p.shape === shapeId && !b.muted ? [{ start: b.start, length: b.length, offset: b.offset, patternLength: p.lengthBeats }] : [];
  });
  for (const sh of song.shapes) {
    const unit = sh.clock.kind === "note" ? channels[sh.clock.channel]?.instrument : undefined;
    if (sh.clock.kind === "note" && !unit) continue;
    for (const l of sh.layers) for (const axis of ["y", "z"] as const) {
      const pts = axis === "y" ? l.points : l.z;
      if (!pts || (axis === "z" && pts.length === 0)) continue;
      const key = `shape:${sh.id}/${l.id}/${axis}`;
      shapePlans.set(key, {
        key, axis, points: pts.map((p) => ({ beat: p.beat, value: p.value, curve: p.curve, tension: p.tension })), lengthBeats: sh.lengthBeats, clock: { ...sh.clock },
        ...(sh.clock.kind === "blocks" ? { placements: placementsOf(sh.id) } : {}),
        ...(unit ? { unit, voices: unitByKey.get(unit)?.kind === "instrument" } : {}),
      });
    }
  }
  // The control and macro nodes (nodes.ts): their resting values and the order that puts a node before the nodes it drives. A cable between nodes that loops
  // is paused (as the page does; the validator refuses to save such a song).
  const nodeVals = nodeValues(song);
  for (const control of song.midi.controls) nodeVals.set(`midi:${control.id}`, control.value);
  const ordered = nodeOrder(song);
  const nodeKeysUsed = new Set<string>();
  for (const c of song.connections) {
    // Source.
    const s = c.source;
    let source: BaySource | undefined, muted = false;
    if (s.kind === "control" || s.kind === "macro") { const key = sourceKey(s); if (nodeVals.has(key)) source = { kind: "node", key }; }
    else if (s.kind === "midi") { const key = `midi:${s.ref}`; if (nodeVals.has(key)) source = { kind: "node", key }; }
    else if (s.kind === "note") { const unit = channels[s.channel]?.instrument; if (unit) source = { kind: "note", unit, ref: s.ref }; }
    else if (s.kind === "meter") {
      if (s.ref === "level") { if (channels[s.channel]) source = { kind: "level", strip: channels[s.channel]!.strip }; }
      else {
        const node = channelOf(s.channel)?.inserts.nodes.find((n) => !n.bypass && COMP_TYPES.has(n.module.id) && unitByKey.has(`${s.channel}/${n.id}`));
        if (node) source = { kind: "reduction", unit: `${s.channel}/${node.id}` };
      }
    } else if (s.kind === "song") source = { kind: "song", ref: s.ref, ...(s.every === undefined ? {} : { every: s.every }) };
    else if (s.kind === "modulator") { if (modKeys.has(`${s.channel}/${s.ref}`)) source = { kind: "modulator", key: `${s.channel}/${s.ref}` }; }
    else if (s.kind === "shape") {
      const key = `shape:${s.ref}/${s.layer}/${s.axis}`;
      if (shapePlans.has(key)) { source = { kind: "shape", key }; muted = !!song.shapes.find((x) => x.id === s.ref)?.layers.find((l) => l.id === s.layer)?.muted; }
    }
    if (!source) continue;
    // Target.
    const t = c.target;
    let target: BayTargetPlan | undefined;
    if (t.kind === "control" || t.kind === "macro") {
      const key = targetKey(t);
      if (nodeVals.has(key) && !(ordered.cycle !== undefined && source.kind === "node")) target = { id: nodeTargetId(key), key: "node", param: key, spec: { kind: "node" }, offset: 0, initial: nodeVals.get(key)! };
    } else if (t.kind === "instrument" || t.kind === "insert") {
      const resolved = t.kind === "insert" ? canvasTarget(t.owner, t.node, t.param, song, (type) => modules.has(type)) : undefined;
      const key = t.kind === "instrument" ? channels[t.channel]?.instrument : resolved!.key;
      const param = resolved?.param ?? t.param;
      const u = key ? unitByKey.get(key) : undefined;
      const type = typeOf(u) ?? (key ? modByKey.get(key)?.type : undefined);
      const fact = type ? modules.get(type)?.params?.find((p) => p.name === param) : undefined;
      if (key) target = targets.get(`${key}\0${param}`);
      if (key && (u || modByKey.has(key)) && fact) target = { id: `${key}\0${param}`, key, param, spec: { kind: "param", facts: fact }, offset: 0, initial: params[key]?.[param] ?? fact.default ?? fact.min, ...(u?.kind === "instrument" ? { voices: true } : {}) };
    } else if (t.kind === "strip") {
      const chan = channelOf(t.owner);
      if (t.param === "sendLevel") {
        const send = chan?.sends.find((x) => x.bus === t.bus);
        const key = `${t.owner}/send/${t.bus}`;
        if (chan && send && send.on !== false && unitByKey.has(key)) { const offset = send.pre ? 0 : chan.volDb; target = { id: `${key}\0gainDb`, key, param: "gainDb", spec: { kind: "strip", param: "sendLevel" }, offset, initial: send.levelDb }; }
      } else {
        const key = `${t.owner}/strip`, u = unitByKey.get(key);
        if (u && u.kind === "strip" && t.param === "volDb" && chan) faders.set(`${key}\0gainDb`, chan);
        if (u && u.kind === "strip") target = { id: `${key}\0${t.param === "volDb" ? "gainDb" : "pan"}`, key, param: t.param === "volDb" ? "gainDb" : "pan", spec: { kind: "strip", param: t.param }, offset: 0, initial: (t.param === "volDb" ? u.gainDb : u.pan) ?? 0 };
      }
    }
    if (!target) continue;
    if (!targets.has(target.id)) targets.set(target.id, target);
    let conv: Converter = { min: c.min, max: c.max, curve: c.curve, mode: c.mode, depth: c.depth, invert: c.invert };
    // A control or a macro on a return or the master is capped (a slider cannot blow up the whole mix): the page's rule, ±6 dB or 20 % of the range.
    if (isNodeSource(s) && isReturnOrMaster(song, t)) conv = capConverter(specOfTarget(target.spec), conv);
    if (source.kind === "node") nodeKeysUsed.add(source.key);
    if (target.spec.kind === "node") nodeKeysUsed.add(target.param);
    rows.push({ id: c.id, source, target: target.id, c: conv, smoothMs: c.smoothMs, on: c.on && !muted });
  }
  // A cable on a channel's fader carries into its post-fader sends (their gain is `level + fader`): each such send, unless it is
  // off, follows the fader's modulation. Pre-fader sends ignore the fader and are left alone.
  for (const [fader, chan] of faders) {
    for (const send of chan.sends) {
      const key = `${chan.id}/send/${send.bus}`, id = `${key}\0gainDb`;
      if (send.pre || send.on === false || !unitByKey.has(key)) continue;
      const own = targets.get(id) ?? { id, key, param: "gainDb", spec: { kind: "strip" as const, param: "sendLevel" as const }, offset: chan.volDb, initial: send.levelDb };
      targets.set(id, { ...own, follow: fader });
    }
  }
  rows.push(...canvasMacros.rows);
  for (const t of canvasMacros.targets) if (!targets.has(t.id)) targets.set(t.id, t);
  if (targets.size === 0 && rows.length === 0 && modulators.length === 0 && shapePlans.size === 0) return undefined;
  // The nodes some row reads or drives get a target of their own (the engine keeps their value); a node nothing is cabled to costs nothing.
  const nodes = [...ordered.order, ...song.midi.controls.map((c) => `midi:${c.id}`)].filter((k) => nodeKeysUsed.has(k)).map((key) => ({ key, value: nodeVals.get(key)! }));
  for (const n of nodes) if (!targets.has(nodeTargetId(n.key))) targets.set(nodeTargetId(n.key), { id: nodeTargetId(n.key), key: "node", param: n.key, spec: { kind: "node" }, offset: 0, initial: n.value });
  return { targets: [...targets.values()], rows, ...(nodes.length ? { nodes } : {}),...(modulators.length ? { modulators } : {}), ...(shapePlans.size ? { shapes: [...shapePlans.values()] } : {}), song: { tempo: song.tempo, loop: song.loop, sections: song.sections.map((x) => ({ start: x.start, length: x.length })), meter: song.meter } };
}

export class CompileError extends Error {}

/**
 * Module ids that were removed and are played by another module, so a saved song that names them still loads. `psybass-moog` (the
 * Moog-ladder bass, removed for its filter's licence) plays as `psybass`: same parameter names and addresses; the filter sounds
 * different (the TPT cascade, not the ladder), so a song's levels and resonance may want a touch-up.
 */
export const MODULE_ALIASES: Record<string, string> = { "psybass-moog": "psybass" };
export const canonicalModuleId = (id: string): string => MODULE_ALIASES[id] ?? id;

type PatchOf = { nodes: { module: { id: string } }[] };
const withModules = <P extends PatchOf | undefined>(p: P): P => (p && p.nodes.some((n) => n.module.id in MODULE_ALIASES) ? ({ ...p, nodes: p.nodes.map((n) => (n.module.id in MODULE_ALIASES ? { ...n, module: { ...n.module, id: canonicalModuleId(n.module.id) } } : n)) } as P) : p);

/** The song with every removed module id replaced by its stand-in (the same object when none is named). */
export function canonicalModules(song: Song): Song {
  const used = [...song.channels.flatMap((c) => [...(c.instrument?.nodes ?? []), ...c.inserts.nodes]), ...song.buses.flatMap((b) => b.inserts.nodes), ...song.master.inserts.nodes];
  if (!used.some((n) => n.module.id in MODULE_ALIASES)) return song;
  return { ...song, channels: song.channels.map((c) => ({ ...c, instrument: withModules(c.instrument), inserts: withModules(c.inserts) })), buses: song.buses.map((b) => ({ ...b, inserts: withModules(b.inserts) })), master: { ...song.master, inserts: withModules(song.master.inserts) } };
}

type Chain = { units: Unit[]; latency: number; out: number };

/** A node that passes audio through (a modulator on the audio path): one main input, one main output. */
const PASS_PORTS: readonly PortSpec[] = [
  { name: "in", kind: "audio", direction: "in", channels: 2, role: "main", optional: false },
  { name: "out", kind: "audio", direction: "out", channels: 2, role: "main", optional: false },
];

/** A module's audio ports: its spec's (schema/spec.ts), or the same rule applied to its channel counts. */
function audioPortsOf(m: ModuleInfo): PortSpec[] {
  if (m.spec) return m.spec.ports.filter((p) => p.kind === "audio");
  const side = (direction: "in" | "out", count: number): PortSpec[] => {
    const out: PortSpec[] = [];
    for (let i = 0; i < count; i += 2) {
      const channels = Math.min(2, count - i);
      out.push(i === 0
        ? { name: direction, kind: "audio", direction, channels, role: "main", optional: false }
        : direction === "in" ? { name: i === 2 ? "key" : `key${i / 2}`, kind: "audio", direction, channels, role: "key", optional: true } : { name: `out${i / 2 + 1}`, kind: "audio", direction, channels, role: "main", optional: false });
    }
    return out;
  };
  return [...side("in", m.inputs), ...side("out", m.outputs)];
}

export function compileSong(input: Song, modules: Map<string, ModuleInfo>, opts: { quality?: "eco" | "hq"; outputGuard?: boolean } = {}): Compiled {
  // A v1 song object that never went through Song.parse (a template, a test literal) is upgraded here too.
  const upgraded = upgradeSong(input), song = canonicalModules(upgraded);
  const frozen = Object.fromEntries(upgraded.channels.flatMap((c) => freezeStatus(upgraded, c.id) === "frozen" ? [[c.id, frozenState(c)!]] : []));
  let buffers = 0;
  const buf = () => buffers++;
  const types = new Set<string>();
  const params: Record<string, Record<string, number>> = {};
  const info = (type: string) => {
    const m = type === CANVAS_BLEND ? canvasBlendInfo() : modules.get(type);
    if (!m) throw new CompileError(`Module ${type} isn't installed.`);
    types.add(type);
    return m;
  };
  const nodeInfo = (n: PatchNode): ModuleInfo => n.module.id === CANVAS_PASS || n.module.id === CANVAS_STRIP
    ? { type: n.module.id, instrument: false, voices: 0, inputs: 2, outputs: 2, latencySamples: 0 }
    : info(n.module.id);

  const gainDb = (g: number) => (g <= 0 ? -96 : 20 * Math.log10(g));

  /**
   * A patch graph's units (DK2 C, `engine/graph.ts` plans it): from `input` (the patch's `in`; for an instrument patch, the
   * root's output) along its audio edges to `out`. Each input PORT sums its edges (strips keyed `<owner>/edge/<edge id>`,
   * so an edge's level is a value, not a rebuild); merging branches are lined up by delaying the earlier ones; a feedback
   * edge goes through a ring (`ringread` before the node it feeds, `ringwrite` after the node it leaves). A single plain
   * edge passes its buffer on with no unit at all, so a straight chain compiles exactly as before. Nodes that are not on a
   * path from `in` to `out` don't run; a patch where no path reaches `out` is silent; a patch with no audio edges and no
   * effect nodes passes through. `keyOf` gives a node's external sidechain key buffer (`PatchNode.key`).
   */
  const graph = (owner: string, patch: Patch | undefined, input: number, keyOf: (n: PatchNode) => number | undefined = () => undefined, root?: string, timing: { inputLatency?: number; keyLatency?: (n: PatchNode) => number | undefined; planOnly?: boolean } = {}): Chain => {
    const { inputLatency = 0, keyLatency = () => undefined, planOnly = false } = timing;
    const units: Unit[] = [];
    if (!patch) return { units, latency: 0, out: input };
    const expansion = expandCanvasPatch(patch, (type) => modules.has(type), (type) => audioPortsOf(info(type)).filter((p) => p.direction === "out").map((p) => p.name));
    patch = expansion.patch;
    for (const [id, data] of expansion.meta) if (data.canvas && !data.loop) {
      const key = `${owner}/${id}`;
      params[key] = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`macro${i + 1}`, data.canvas!.state.params[`macro${i + 1}`] ?? 0]));
    }
    const byId = new Map(patch.nodes.map((n) => [n.id, n]));
    const effects = patch.nodes.filter((n) => !isModulator(modules, n.module.id) && n.id !== root);
    const audio = patch.edges.filter((e) => e.kind === "audio" && !("param" in e.to)).map((e) => {
      if (e.from.node !== root) return e as typeof e & { to: { node: string; port: string } };
      if (e.from.port !== "out") throw new CompileError(`${owner}: the instrument's output "${e.from.port}" needs pad outputs, which aren't here yet.`);
      return { ...e, from: { node: PATCH_IN, port: "out" } } as typeof e & { to: { node: string; port: string } };
    });
    if (audio.length === 0 && effects.length === 0) return { units, latency: 0, out: input };
    for (const e of audio) for (const id of [e.from.node, e.to.node]) if (id !== PATCH_IN && id !== PATCH_OUT && !byId.has(id)) throw new CompileError(`${owner}: an edge names ${id}, which isn't in the patch.`);

    // Only nodes on a path from `in` to `out` run (over every edge, feedback included).
    const walk = (from: string, fwd: boolean) => {
      const seen = new Set([from]);
      for (let grew = true; grew;) {
        grew = false;
        for (const e of audio) {
          const [a, b] = fwd ? [e.from.node, e.to.node] : [e.to.node, e.from.node];
          if (seen.has(a) && !seen.has(b)) { seen.add(b); grew = true; }
        }
      }
      return seen;
    };
    const ahead = walk(PATCH_IN, true);
    if (!ahead.has(PATCH_OUT)) {
      if (planOnly) return { units, latency: 0, out: input };
      const silent = buf();
      units.push({ kind: "clear", buf: silent });
      return { units, latency: 0, out: silent };
    }
    const behind = walk(PATCH_OUT, false);
    const useful = (id: string) => ahead.has(id) && behind.has(id);
    const edges = audio.filter((e) => useful(e.from.node) && useful(e.to.node));
    // A modulator on the audio path passes its input through, as the old chain did.
    // Canvas expansion already selected installed effects or a ready loop.
    // Its transparent input/sum nodes pass the selected buffer onward.
    const passes = (n: PatchNode) => n.bypass || isModulator(modules, n.module.id) || n.module.id === CANVAS_PASS;
    const nodes: GraphNode[] = [];
    for (const n of patch.nodes) {
      if (n.id === root || !useful(n.id)) continue;
      if (isModulator(modules, n.module.id)) { nodes.push({ id: n.id, ports: [...PASS_PORTS], latency: 0 }); continue; }
      const m = nodeInfo(n);
      if (m.instrument) throw new CompileError(`${owner}: ${n.module.id} is an instrument, not an effect.`);
      nodes.push({ id: n.id, ports: audioPortsOf(m), latency: n.bypass ? 0 : m.latencySamples });
    }
    const plan = planGraph(nodes, edges.map((e) => ({ id: e.id, from: e.from, to: e.to, delaySamples: e.delaySamples, ...(e.gain === undefined ? {} : { gain: e.gain }) })), { minFeedback: BLOCK, inputLatency, externalInputs: Object.fromEntries(nodes.flatMap((n) => {
      const node = byId.get(n.id)!, latency = passes(node) ? undefined : keyLatency(node);
      return latency === undefined || !n.ports.some((p) => p.direction === "in" && p.name === "key") ? [] : [[n.id, latency]];
    })) });
    if (plan.problems.length) throw new CompileError(`${owner}: ${plan.problems[0]}`);
    if (planOnly) return { units, latency: plan.latency - inputLatency, out: input };

    const dryInputs = new Map<string, number>();
    const outs = new Map<string, number>([[`${PATCH_IN}.out`, input]]);
    const outOf = (from: { node: string; port: string }) => {
      const b = outs.get(`${from.node}.${from.port}`);
      if (b === undefined) throw new CompileError(`${owner}: ${from.node} has no output "${from.port}" to read.`);
      return b;
    };
    const ring = (edge: string) => `${owner}/ring/${edge}`;
    /** The buffer an input port reads: one plain edge passes its buffer on; anything else is summed into a new buffer. `extra` is an external key. */
    const inputOf = (inputs: PlannedInput[] | undefined, extra?: number): number | undefined => {
      const list = inputs ?? [];
      if (list.length === 0) return extra;
      const one = list[0]!;
      if (list.length === 1 && !expansion.forced.has(one.edge) && extra === undefined && !one.feedback && one.gain === 1 && one.align + one.delay === 0 && one.convert !== "stereo-to-mono") return outOf(one.from);
      const sum = buf();
      units.push({ kind: "clear", buf: sum });
      for (const p of list) {
        const key = `${owner}/edge/${p.edge}`, mono = p.convert === "stereo-to-mono" ? { mono: true } : {}, routing = expansion.routing.has(p.edge) ? { canvasRouting: true } : {};
        if (p.feedback) {
          const t = buf();
          units.push({ kind: "ringread", key: `${key}/ring`, ring: ring(p.edge), buf: t, samples: p.delay, gain: expansion.forced.has(p.edge) ? FEEDBACK_MAX_GAIN : p.gain }, { kind: "strip", key, in: t, out: sum, gainDb: expansion.forced.has(p.edge) ? gainDb(p.gain / FEEDBACK_MAX_GAIN) : 0, mute: p.gain === 0, ...mono, ...routing });
        } else if (p.align + p.delay > 0) {
          const t = buf();
          units.push({ kind: "clear", buf: t }, { kind: "strip", key, in: outOf(p.from), out: t, gainDb: gainDb(p.gain), mute: p.gain === 0, ...mono, ...routing },
            { kind: "delay", key: `${key}/delay`, buf: t, samples: p.align + p.delay }, { kind: "strip", key: `${key}/sum`, in: t, out: sum, gainDb: 0, ...routing });
        } else units.push({ kind: "strip", key, in: outOf(p.from), out: sum, gainDb: gainDb(p.gain), mute: p.gain === 0, ...mono, ...routing });
      }
      if (extra !== undefined) units.push({ kind: "strip", key: `${owner}/key`, in: extra, out: sum, gainDb: 0 });
      return sum;
    };
    const feedbackFrom = new Map<string, { edge: string; port: string }[]>();
    for (const [node, ports] of Object.entries(plan.inputs)) {
      void node;
      for (const list of Object.values(ports)) for (const p of list) if (p.feedback) feedbackFrom.set(p.from.node, [...(feedbackFrom.get(p.from.node) ?? []), { edge: p.edge, port: p.from.port }]);
    }

    for (const id of plan.order) {
      const node = byId.get(id)!, ins = plan.inputs[id] ?? {};
      let external = node.key ? keyOf(node) : undefined;
      const externalLatency = keyLatency(node);
      if (external !== undefined && externalLatency !== undefined && !passes(node)) {
        const at = plan.latencyOut[id]! - info(node.module.id).latencySamples;
        if (at > externalLatency) {
          const aligned = buf(), key = `${owner}/${id}/key-pdc`;
          units.push({ kind: "clear", buf: aligned }, { kind: "strip", key: `${key}/copy`, in: external, out: aligned, gainDb: 0 },
            { kind: "delay", key, buf: aligned, samples: at - externalLatency });
          external = aligned;
        }
      }
      const wrapped = expansion.meta.get(id)?.wrapped;
      let main = wrapped ? dryInputs.get(wrapped) : inputOf(ins.in);
      if (wrapped && main !== undefined) {
        const samples = nodeInfo(byId.get(wrapped)!).latencySamples;
        if (samples > 0) {
          const aligned = buf(), key = `${owner}/${id}/dry-delay`;
          units.push({ kind: "clear", buf: aligned }, { kind: "strip", key: `${key}/copy`, in: main, out: aligned, gainDb: 0, canvasRouting: true }, { kind: "delay", key, buf: aligned, samples }); main = aligned;
        }
      }
      if (main === undefined) { main = buf(); units.push({ kind: "clear", buf: main }); }
      dryInputs.set(id, main);
      if (node.module.id === CANVAS_STRIP) {
        const out = buf(), key = `${owner}/${expansion.meta.get(id)?.stripKey ?? id}`;
        units.push({ kind: "clear", buf: out }, { kind: "strip", key, in: main, out, canvasRouting: true, gainDb: node.state.params.gainDb ?? 0, mute: !!node.state.params.mute });
        outs.set(`${id}.out`, out);
      } else if (passes(node)) {
        // Bypassed (or a modulator): every output is the main input. A bypassed node reads its main input only.
        for (const p of (isModulator(modules, node.module.id) ? PASS_PORTS : audioPortsOf(nodeInfo(node))).filter((x) => x.direction === "out")) outs.set(`${id}.${p.name}`, main);
      } else {
        const m = nodeInfo(node), ports = audioPortsOf(m);
        // Every input port in the module's order (the main first, then a key, or Blend's B and Mix's further inputs); the
        // external key (`PatchNode.key`) joins the port named "key". Trailing silent ports are left off (the engine feeds
        // silence); one in the middle gets a cleared buffer.
        const inPorts = ports.filter((x) => x.direction === "in").slice(1);
        const rest = inPorts.map((x) => inputOf(ins[x.name], x.name === "key" ? external : undefined));
        while (rest.length && rest[rest.length - 1] === undefined) rest.pop();
        let inBufs = [main, ...rest.map((b) => { if (b !== undefined) return b; const z = buf(); units.push({ kind: "clear", buf: z }); return z; })];
        if (m.type === CANVAS_BLEND) {
          const cc = expansion.meta.get(id)?.canvas;
          const raw = cc ? outs.get(`${cc.id}:in.out`)! : main;
          // Graph planning aligns A/B. Faust also receives the raw canvas dry
          // buffer, selected only at the exact zero endpoint.
          inBufs = [raw, main, rest[0] ?? main];
        }
        const keyed = inPorts.some((x, i) => x.name === "key" && rest[i] !== undefined);
        const key = `${owner}/${id}`, out = buf();
        const more = ports.filter((x) => x.direction === "out" && x.name !== "out").map((x) => { const b = buf(); outs.set(`${id}.${x.name}`, b); return b; });
        units.push({ kind: "effect", key, type: m.type, in: inBufs, out, ...(more.length ? { outs: more } : {}) });
        const composite = expansion.meta.get(id);
        if (composite?.loop && composite.canvas) {
          const data = { ...composite.loop.data, solo: composite.loop.nodes.includes(String(composite.canvas.state.data.solo)) ? composite.canvas.state.data.solo : undefined };
          const parent = { mix: 1, out_gain: 0, tap: 0 };
          const tapIndex = composite.canvas.state.params.tap ?? 0;
          const stored = composite.canvas.state.data.graph as { edges: { id: string }[] };
          const hovered = stored.edges[tapIndex - 1]?.id;
          parent.tap = composite.loop.data.graph.edges.findIndex((e) => e.id === hovered) + 1;
          params[key] = canvasValues(data, parent, (m.params ?? []).map((p) => ({ ...p, default: p.default ?? p.min })));
          for (const p of Object.keys(params[key]!)) if (p.endsWith("/bpm")) params[key]![p] = song.tempo[0]!.bpm;
          const tap = outs.get(`${id}.tap`);
          if (tap !== undefined) { info("utility"); units.push({ kind: "effect", key: `${key}/tap`, type: "utility", in: [tap], out: buf() }); }
        } else params[key] = { ...params[key], ...node.state.params };
        // A module that listens to its key only when told (comp 2.0's hidden `key_on`) is told by the wiring.
        if (keyed && m.params?.some((p) => p.name === "key_on")) params[key]!.key_on = 1;
        outs.set(`${id}.out`, out);
      }
      for (const f of feedbackFrom.get(id) ?? []) units.push({ kind: "ringwrite", key: `${owner}/edge/${f.edge}/ring-in`, ring: ring(f.edge), buf: outOf({ node: id, port: f.port }) });
    }
    const out = inputOf(plan.inputs[PATCH_OUT]?.in);
    if (out === undefined) {
      const silent = buf();
      units.push({ kind: "clear", buf: silent });
      return { units, latency: 0, out: silent };
    }
    return { units, latency: plan.latency - inputLatency, out };
  };

  // ---------- owners: channels, buses, the master ----------

  const byId = new Map(song.channels.map((c) => [c.id, c]));
  const busById = new Map(song.buses.map((b) => [b.id, b]));
  const ownerOf = (k: { kind: "channel" | "bus"; id: string }) => (k.kind === "channel" ? chNode(k.id) : busNode(k.id));

  // Run order: every owner after what it reads (outputs, sends, keys: engine/deps.ts) and after its duck source; depth first
  // over the channels then the buses, in song order, so a song with no keys runs exactly as before.
  // Inner effects retain their ordinary external keys. Expose their owner
  // dependencies to the same routing order before any owner graph is built.
  const canvasKeys = [
    ...song.channels.map((c) => ({ owner: chNode(c.id), patches: [c.instrument, c.inserts] })),
    ...song.buses.map((b) => ({ owner: busNode(b.id), patches: [b.inserts] })),
    { owner: MASTER, patches: [song.master.inserts] },
  ].flatMap(({ owner, patches }) => patches.flatMap((p) => (p?.nodes ?? []).filter((n) => n.module.id === "chaincanvas").flatMap((n) => ChainCanvasData.parse(n.state.data).graph.nodes.flatMap((inner) => inner.key ? [{ kind: "key" as const, from: inner.key.from.kind === "channel" ? chNode(inner.key.from.id) : busNode(inner.key.from.id), to: owner }] : []))));
  const route = songRouteOrder(song, canvasKeys);
  if (route.problems.length) throw new CompileError(route.problems[0]!);
  const deps = new Map<string, string[]>();
  for (const e of routeEdges(song, canvasKeys)) deps.set(e.to, [...(deps.get(e.to) ?? []), e.from]);
  for (const c of song.channels) if (c.duckFrom && byId.has(c.duckFrom.channel)) deps.set(chNode(c.id), [...(deps.get(chNode(c.id)) ?? []), chNode(c.duckFrom.channel)]);
  const runOrder: string[] = [];
  const visiting = new Set<string>();
  const visit = (n: string) => {
    if (runOrder.includes(n) || n === MASTER) return;
    if (visiting.has(n)) throw new CompileError(`Sidechain loop through ${n.replace(/^ch:/, "channel ").replace(/^bus:/, "bus ")}.`);
    visiting.add(n);
    for (const d of deps.get(n) ?? []) visit(d);
    visiting.delete(n);
    runOrder.push(n);
  };
  for (const c of song.channels) visit(chNode(c.id));
  for (const b of song.buses) visit(busNode(b.id));

  const soloed = song.channels.some((c) => c.solo);
  const busBuf = new Map(song.buses.map((b) => [b.id, buf()]));
  const masterIn = buf();
  let output = buf();

  // Key taps: a buffer per (owner, tap) some node keys from, filled when that owner runs (always before its readers).
  const taps = new Map<string, number>();
  const tapOf = (k: NonNullable<PatchNode["key"]>) => {
    const id = `${ownerOf(k.from)}/${k.tap}`;
    if (!taps.has(id)) taps.set(id, buf());
    return taps.get(id)!;
  };
  const keyOf = (n: PatchNode) => (n.key ? tapOf(n.key) : undefined);

  // Pad outputs: a buffer per routed pad, which the kit's sampler fills instead of its main output.
  const padBuf = new Map<string, number>();
  for (const id of runOrder) {
    const c = id.startsWith("ch:") ? byId.get(id.slice(3))! : undefined;
    if (c?.source && byId.has(c.source.channel)) padBuf.set(`${c.source.channel}/${c.source.pad}`, buf());
  }

  // Build each channel's source and insert graph first, to know every path's latency.
  const built = runOrder.filter((n) => n.startsWith("ch:")).map((n) => byId.get(n.slice(3))!).map((c) => {
    const src = buf();
    const units: Unit[] = [];
    let instrumentKey: string | undefined;
    let audioKey: string | undefined;
    let latency = 0;
    let at = src;
    if (frozen[c.id]) {
      audioKey = `${c.id}/freeze`;
      units.push({ kind: "audio", key: audioKey, out: src, stretch: "rate" });
    } else if (c.source) {
      // A pad output: the kit's track (which runs first) fills this buffer; this track adds its own inserts and strip.
      const b = padBuf.get(`${c.source.channel}/${c.source.pad}`);
      if (b === undefined) throw new CompileError(`Channel ${c.id} plays a pad of ${c.source.channel}, which doesn't exist.`);
      at = b;
    } else if (c.kind === "instrument" && c.instrument?.nodes.some((n) => !isModulator(modules, n.module.id))) {
      // The root: the first node that is not a modulator (address.ts `instrumentRoot`, the rule the page uses too).
      const head = instrumentRoot(c.instrument)!, m = info(head.module.id);
      if (!m.instrument) throw new CompileError(`Channel ${c.id}: ${head.module.id} is not an instrument.`);
      instrumentKey = `${c.id}/${head.id}`;
      if (m.native === "sampler") {
        const padOuts = Array.from({ length: 8 }, (_, i) => padBuf.get(`${c.id}/${i + 1}`) ?? null);
        units.push({ kind: "sampler", key: instrumentKey, type: m.type, out: src, pads: padAssets(head.state), ...(padOuts.some((b) => b !== null) ? { padOuts } : {}) });
      }
      else if (m.native === "wavetable") units.push({ kind: "wavetable", key: instrumentKey, type: m.type, out: src, data: wavetableData(head.state, wavetableWarmModes(song, c.id, head.id, head.state.params)) });
      else if (m.native === "oracle") units.push({ kind: "clear", buf: src }, { kind: "oracle", key: instrumentKey, type: m.type, out: src });
      else if (m.native === "samplesynth") { const d = synthData(head.state); units.push({ kind: "samplesynth", key: instrumentKey, type: m.type, out: src, sample: d.sample, root: d.root, loop: d.loop }); }
      else units.push({ kind: "instrument", key: instrumentKey, type: m.type, voices: m.voices, out: src,
        ...(m.type === "psyfx" ? { seq: { pattern: parsePsyfxSeq(head.state.data?.seq), seed: seedOf(`${song.seed}:${instrumentKey}`) } } : {}) });
      const seq = m.type === "psyfx" ? parsePsyfxSeq(head.state.data?.seq) : undefined;
      params[instrumentKey] = { ...(seq ? { seq_on: 0, seq_steps: seq.steps, seq_rate: SEQ_RATES.indexOf(seq.rate), seq_swing: seq.swing } : {}), ...head.state.params, ...(m.native === "wavetable" ? { bpm: song.tempo[0]?.bpm ?? 145 } : {}) };
      const rest = graph(c.id, c.instrument, src, undefined, head.id);
      units.push(...rest.units);
      latency += rest.latency;
      at = rest.out;
    } else if (c.kind === "audio") {
      // An audio channel runs the audio player (audioplayer.ts): it plays the `audio` events `songEvents` sends for its regions.
      audioKey = `${c.id}/audio`;
      units.push({ kind: "audio", key: audioKey, out: src, stretch: "rate" });
    } else {
      // An empty instrument channel starts silent.
      units.push({ kind: "clear", buf: src });
    }
    return { c, units, instrumentKey, audioKey, latency, at };
  });
  const builtCh = new Map(built.map((b) => [b.c.id, b]));
  const latOut = new Map<string, number>();
  const latIn = new Map<string, number>();
  const sourceLatency = new Map(built.map((b) => [b.c.id, b.latency]));
  const keyLatency = (n: PatchNode) => n.key ? latOut.get(ownerOf(n.key.from)) : undefined;
  const feeds = (n: string): string[] => {
    if (n.startsWith("ch:")) { const c = byId.get(n.slice(3))!; return [c.output === undefined ? MASTER : busNode(c.output), ...c.sends.map((x) => busNode(x.bus))]; }
    const b = busById.get(n.slice(4))!;
    return [b.output === undefined ? MASTER : busNode(b.output), ...b.sends.map((x) => busNode(x.bus))];
  };
  // Plan absolute arrivals before allocating insert units. Keys and audio use the same routing
  // order, so a late key can delay the main input without a circular global channel maximum.
  const plannedTypes = [...types];
  for (const n of runOrder) {
    const ch = n.startsWith("ch:") ? builtCh.get(n.slice(3)) : undefined;
    const at = ch ? ch.latency : latIn.get(n) ?? 0;
    const inserts = ch ? ch.c.inserts : busById.get(n.slice(4))!.inserts;
    const added = ch && frozen[ch.c.id] ? 0 : graph(n, inserts, 0, undefined, undefined, { inputLatency: at, keyLatency, planOnly: true }).latency;
    const out = at + added;
    latOut.set(n, out);
    for (const t of feeds(n)) latIn.set(t, Math.max(latIn.get(t) ?? 0, out));
  }
  types.clear();
  for (const type of plannedTypes) types.add(type);
  for (const b of built) {
    if (frozen[b.c.id]) continue;
    const ins = graph(b.c.id, b.c.inserts, b.at, keyOf, undefined, { inputLatency: sourceLatency.get(b.c.id), keyLatency });
    b.units.push(...ins.units);
    b.latency += ins.latency;
    b.at = ins.out;
  }
  const builtBus = new Map(runOrder.filter((n) => n.startsWith("bus:")).map((n) => busById.get(n.slice(4))!).map((bus) => [bus.id, graph(bus.id, bus.inserts, busBuf.get(bus.id)!, keyOf, undefined, { inputLatency: latIn.get(busNode(bus.id)) ?? 0, keyLatency })]));

  const units: Unit[] = [...[...busBuf.values(), masterIn].map((b): Unit => ({ kind: "clear", buf: b }))];
  /** A strip (or send) from an owner into `to`, delayed by `wait` samples when that path arrives early. */
  const feed = (strip: Extract<Unit, { kind: "strip" }>, wait: number) => {
    if (wait <= 0) return units.push(strip);
    const t = buf();
    units.push({ kind: "clear", buf: t }, { ...strip, out: t }, { kind: "delay", key: `${strip.key}/pdc`, buf: t, samples: wait }, { kind: "strip", key: `${strip.key}/pdc-sum`, in: t, out: strip.out, gainDb: 0 });
  };
  const targetLat = (target: string) => latIn.get(target) ?? 0;
  /** Fill the owner's key taps: pre-fader from `at`, post-fader through a copy of its strip. */
  const fillTaps = (n: string, at: number, strip: { gainDb: number; pan?: number; mute?: boolean }) => {
    for (const tap of ["pre", "post"] as const) {
      const b = taps.get(`${n}/${tap}`);
      if (b === undefined) continue;
      units.push({ kind: "clear", buf: b }, tap === "pre" ? { kind: "strip", key: `${n}/tap/pre`, in: at, out: b, gainDb: 0 } : { kind: "strip", key: `${n}/tap/post`, in: at, out: b, ...strip });
    }
  };

  const stripLatencies: Record<string, number> = {};
  const channels: Compiled["channels"] = {};
  const ducks: Compiled["ducks"] = [];
  const buses: Compiled["buses"] = {};
  for (const n of runOrder) {
    if (n.startsWith("ch:")) {
      const b = builtCh.get(n.slice(3))!, { c } = b;
      units.push(...b.units);
      // Routing strips delay each early path at its actual destination; keys read the raw tap.
      stripLatencies[`${c.id}/strip`] = b.latency;
      const strip = `${c.id}/strip`;
      const target = c.output ? busBuf.get(c.output) : masterIn;
      if (target === undefined) throw new CompileError(`Channel ${c.id} outputs to ${c.output}, which isn't a bus.`);
      const mute = c.mute || (soloed && !c.solo);
      feed({ kind: "strip", key: strip, in: b.at, out: target, gainDb: c.volDb, pan: c.pan, mute }, targetLat(c.output ? busNode(c.output) : MASTER) - b.latency);
      for (const s of c.sends) {
        const bus = busBuf.get(s.bus);
        if (bus === undefined) throw new CompileError(`Channel ${c.id} sends to ${s.bus}, which doesn't exist.`);
        // Post-fader sends follow the fader's level as set in the song; pre-fader sends ignore it.
        // A send switched off (`on: false`) keeps its level in the song
        // and compiles to silence (-96 dB is a gain of 0), so switching it on again restores the level.
        const off = s.on === false;
        feed({ kind: "strip", key: `${c.id}/send/${s.bus}`, in: b.at, out: bus, gainDb: off ? -96 : s.levelDb + (s.pre ? 0 : c.volDb), mute }, targetLat(busNode(s.bus)) - b.latency);
      }
      fillTaps(n, b.at, { gainDb: c.volDb, pan: c.pan, mute });
      if (c.duckFrom && c.duckFrom.on !== false) ducks.push({ strip, from: c.duckFrom.channel, depthDb: c.duckFrom.depthDb, attackMs: c.duckFrom.attackMs, releaseMs: c.duckFrom.releaseMs });
      channels[c.id] = { ...(b.instrumentKey ? { instrument: b.instrumentKey } : {}), ...(b.audioKey ? { audio: b.audioKey } : {}), strip, latency: b.latency };
    } else {
      const bus = busById.get(n.slice(4))!, ins = builtBus.get(bus.id)!, lat = latOut.get(n)!;
      stripLatencies[`${bus.id}/strip`] = lat;
      // Inputs that arrived early were delayed on their way in (`feed`), so the bus's input sits at latIn.
      units.push(...ins.units);
      const strip = `${bus.id}/strip`;
      feed({ kind: "strip", key: strip, in: ins.out, out: bus.output ? busBuf.get(bus.output)! : masterIn, gainDb: bus.volDb, pan: bus.pan, mute: bus.mute }, targetLat(bus.output ? busNode(bus.output) : MASTER) - lat);
      for (const s of bus.sends) {
        const to = busBuf.get(s.bus);
        if (to === undefined) throw new CompileError(`Bus ${bus.id} sends to ${s.bus}, which doesn't exist.`);
        feed({ kind: "strip", key: `${bus.id}/send/${s.bus}`, in: ins.out, out: to, gainDb: s.on === false ? -96 : s.levelDb + (s.pre ? 0 : bus.volDb), mute: bus.mute }, targetLat(busNode(s.bus)) - lat);
      }
      fillTaps(n, ins.out, { gainDb: bus.volDb, pan: bus.pan, mute: bus.mute });
      buses[bus.id] = { strip };
    }
  }

  const masterInputLatency = latIn.get(MASTER) ?? 0;
  const master = graph("master", song.master.inserts, masterIn, keyOf, undefined, { inputLatency: masterInputLatency, keyLatency });
  units.push(...master.units, { kind: "clear", buf: output }, { kind: "strip", key: "master/strip", in: master.out, out: output, gainDb: song.master.volDb, ...(song.master.pan ? { pan: song.master.pan } : {}), ...(song.master.mute ? { mute: true } : {}) });
  // An insert limiter cannot protect EQ, graph sums or the fader after it. Preserve the musical
  // graph and add an output guard for songs that ask for master limiting (bypass still works).
  // Offline render opts in even without a limiter insert, because its final destination has no
  // browser OutputLimiter after it.
  let outputLatency = 0;
  // One guard per path: playback's is the browser's OutputLimiter after the engine, so the graph adds its own only when the
  // caller has none after it (an export, `outputGuard: true`). A master limiter insert no longer adds a second one live (Grok,
  // pre-G06 review: limiter songs were guarded twice in playback, once in export).
  const protectOutput = opts.outputGuard === true;
  if (protectOutput) {
    const limited = buf();
    units.push({ kind: "effect", key: OUTPUT_LIMITER_KEY, type: "limiter", in: [output], out: limited });
    params[OUTPUT_LIMITER_KEY] = { ceiling: OUTPUT_CEILING_DB, true_peak: 1 };
    output = limited;
    outputLatency = info("limiter").latencySamples;
  }

  const latency = masterInputLatency + master.latency + outputLatency;
  stripLatencies["master/strip"] = latency;
  const bay = bayPlan(song, units, params, channels, modules);
  const oraclePlans = Object.fromEntries(units.flatMap((u) => {
    if (u.kind !== "oracle") return [];
    const grid = (song.oracle ?? []).find((g) => channels[g.id]?.instrument === u.key);
    return grid ? [[u.key, { grid, tempo: song.tempo, loop: song.loop }]] : [];
  }));
  return {
    // `oraclePlans` only when the song has an Oracle, so every other program stays byte-identical (the latency fixtures pin them).
    program: { buffers, units, output, params, ...(Object.keys(oraclePlans).length ? { oraclePlans } : {}), ...(protectOutput ? { outputStrip: "master/strip" } : {}), ...(bay ? { bay } : {}),
      ...(units.some((u) => u.kind === "instrument" && u.seq) ? { seqClock: { tempo: song.tempo, loop: song.loop } } : {}) },
    types: [...types],
    // The master's own inserts (a look-ahead limiter) delay every path equally; they are counted so that
    // export can start the file at the beat.
    channels, buses, master: "master/strip", ducks, latency, masterLatency: master.latency + outputLatency,
    ...(latency > 0 ? { stripLatencies } : {}),
    ...(Object.keys(frozen).length ? { frozen } : {}),
  };
}

/**
 * The STRUCTURE of a compiled graph as a string: units, module types, voices, buffer routing,
 * sidechain inputs, duck wiring and delay lengths. Values are left out on purpose (Faust parameter
 * values, strip gain, pan and mute), so two songs with equal keys can share one running engine:
 * a value edit is sent to it as parameter events (`valueChanges`), not by rebuilding it.
 */
export function structureKey(c: Compiled): string {
  return JSON.stringify({
    buffers: c.program.buffers,
    output: c.program.output,
    units: c.program.units.map((u) => (u.kind === "strip" ? { kind: u.kind, key: u.key, in: u.in, out: u.out } : u.kind === "instrument" ? { ...u, seq: undefined } : u)),
    channels: c.channels,
    buses: c.buses,
    master: c.master,
    ducks: c.ducks.map((d) => [d.strip, d.from]),
    latency: c.latency,
    // The patch bay's wiring: which rows exist, from where to where. Their converters are values (`bayChanged`).
    bay: c.program.bay?.rows.map((r) => [r.id, r.source, r.target]),
    bayTargets: c.program.bay?.targets.map((t) => [t.id, t.spec, t.follow, t.voices]),
    // The modulators: which nodes, of what type, wired to which instrument and strip, with which seed (their parameters are values).
    bayMods: c.program.bay?.modulators?.map((m) => [m.key, m.type, m.instrument, m.strip, m.seed]),
    // The shapes: which layer axes exist, on which instrument (their points, length, mode and start are values).
    bayShapes: c.program.bay?.shapes?.map((x) => [x.key, x.unit, x.voices]),
    // The control and macro nodes some row reads or drives (their resting values are values).
    bayNodes: c.program.bay?.nodes?.map((n) => n.key),
  });
}

/** Psy FX lane data is a value edit, like a shape: replace it without stealing held notes. */
export const sequencerPlans = (program: Pick<Program, "units">): PsyfxSeqPlan[] => program.units.flatMap((u) =>
  u.kind === "instrument" && u.seq ? [{ key: u.key, ...u.seq }] : []);

/**
 * True when the patch-bay rows' VALUES differ between two compiled graphs of the same structure: a converter (min, max,
 * curve, mode, depth, invert), smoothing, `on`, a target's offset, or the song's sections, meter and loop that the `song`
 * sources read. The engine takes them with `EngineCore.updateBay`, without a rebuild.
 */
export function bayChanged(previous: Compiled, next: Compiled): boolean {
  const a = previous.program.bay, b = next.program.bay;
  if (!a || !b) return false;
  return JSON.stringify([a.rows.map((r) => [r.c, r.smoothMs, r.on]), a.targets.map((t) => t.offset), a.song, a.shapes, a.nodes]) !== JSON.stringify([b.rows.map((r) => [r.c, r.smoothMs, r.on]), b.targets.map((t) => t.offset), b.song, b.shapes, b.nodes]);
}

/** One value the running engine must be told: a Faust parameter (unit key + name) or a strip's `gainDb`, `pan`, `mute` (1 = muted). */
export type ValueChange = { key: string; param: string; value: number };

/**
 * The values that differ between two compiled graphs with the same structure (`structureKey`),
 * in a stable order: strips first (gainDb, pan, mute), then Faust parameters. A parameter that is
 * new in `next` counts as changed; one that disappeared cannot be sent (its default is unknown),
 * see `paramsDropped`.
 */
export function valueChanges(previous: Compiled, next: Compiled): ValueChange[] {
  const out: ValueChange[] = [];
  const before = new Map<string, Extract<Unit, { kind: "strip" }>>();
  for (const u of previous.program.units) if (u.kind === "strip") before.set(u.key, u);
  for (const u of next.program.units) {
    if (u.kind !== "strip") continue;
    const p = before.get(u.key);
    if (!p) continue;
    if ((u.gainDb ?? 0) !== (p.gainDb ?? 0)) out.push({ key: u.key, param: "gainDb", value: u.gainDb ?? 0 });
    if ((u.pan ?? 0) !== (p.pan ?? 0)) out.push({ key: u.key, param: "pan", value: u.pan ?? 0 });
    if (!!u.mute !== !!p.mute) out.push({ key: u.key, param: "mute", value: u.mute ? 1 : 0 });
  }
  for (const [key, params] of Object.entries(next.program.params ?? {})) {
    const old = previous.program.params?.[key];
    for (const [name, value] of Object.entries(params)) if (old?.[name] !== value) out.push({ key, param: name, value });
  }
  return out;
}

/** True when `next` lacks a Faust parameter that `previous` had set: it is back at its default, which only a rebuild can restore. */
export function paramsDropped(previous: Compiled, next: Compiled): boolean {
  for (const [key, params] of Object.entries(previous.program.params ?? {})) {
    const now = next.program.params?.[key];
    for (const name of Object.keys(params)) if (!now || !(name in now)) return true;
  }
  return false;
}
