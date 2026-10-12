// Song → engine program. Each channel becomes: instrument (or audio source) → insert chain →
// strip (fader, pan, mute, duck) into its bus; sends are extra strips into return buses; buses
// run their inserts and feed their parent; the master runs its inserts and its strip feeds the
// output. Paths are latency-compensated, and channels run in an order that puts sidechain and
// duck sources first.
import { executionOrder } from "../schema/patch.ts";
import { moduleSpec, type ModuleSpec } from "../schema/spec.ts";
import type { Channel, Song } from "../schema/song.ts";
import { nodeTargetId, specOfTarget, type BayPlan, type BayRowPlan, type BaySource, type BayTargetPlan, type ShapePlan } from "./bay.ts";
import type { Converter, ParamFacts } from "./convert.ts";
import { capConverter, isNodeSource, isReturnOrMaster, nodeOrder, nodeValues, sourceKey, targetKey } from "./nodes.ts";
import type { Program, Unit } from "./core.ts";
import { isModType, seedOf, type ModPlan } from "./modulators.ts";
import { synthData } from "./samplesynth.ts";

/** What the compiler needs to know about a module type (from its descriptor and Faust metadata). */
export type ModuleInfo = {
  type: string; instrument: boolean; voices: number; inputs: number; outputs: number; latencySamples: number;
  /** A module the engine core runs natively instead of as WASM: "sampler" is the Drum Kit (sampler.ts), "samplesynth" the Sample Synth (samplesynth.ts). */
  native?: "sampler" | "samplesynth" | "modulator";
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
  if (desc.native) return { type, instrument: !!desc.isInstrument, voices: desc.faustMeta?.voices ?? 0, inputs: 0, outputs: 2, latencySamples: desc.latency ?? 0, native: desc.native, params: moduleParams(desc), spec };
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
  for (const p of song.patterns) if (p.kind === "audio") ids.add(p.asset.id);
  for (const c of song.channels) for (const n of c.instrument?.nodes ?? []) {
    if (n.module.id === "drumkit") { for (const id of padAssets(n.state)) if (id) ids.add(id); }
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
  master: string;
  /** Ducks the transport must drive from note times: strip key ← source channel. */
  ducks: { strip: string; from: string; depthDb: number; attackMs: number; releaseMs: number }[];
  /** Total latency added to every path so they line up, in samples. */
  latency: number;
  /** The part of `latency` that the master's own inserts add (a look-ahead limiter): channel and bus strips are earlier than the output by this much (stems skip `latency - masterLatency`). */
  masterLatency: number;
};

const COMP_TYPES = new Set(["comp", "limiter"]);

/**
 * The song's patch-bay rows that the engine owns (sources: note, meter, song), resolved against the compiled graph. A row
 * whose source or target isn't in the graph (a bypassed insert, a module without that parameter, a send that is off) is
 * left out. The page owns control and macro sources; modulators arrive later.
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
  // The modulator nodes of the instrument patches (a bypassed one is as good as absent). Their parameters are engine parameters
  // of the unit `${channel}/${node}`: value changes like any other, no rebuild.
  for (const ch of song.channels) {
    for (const n of ch.instrument?.nodes ?? []) {
      if (n.bypass || !isModulator(modules, n.module.id) || !channels[ch.id]) continue;
      const key = `${ch.id}/${n.id}`, type = n.module.id as ModPlan["type"];
      const from = typeof n.state.data?.source_channel === "string" ? (n.state.data.source_channel as string) : ch.id;
      params[key] = { ...n.state.params };
      modulators.push({
        key, type, seed: seedOf(`${song.seed}:${key}`), params: { ...n.state.params },
        ...(channels[ch.id]!.instrument ? { instrument: channels[ch.id]!.instrument } : {}),
        ...(type === "envfollow" ? { strip: (channels[from] ?? channels[ch.id]!).strip } : {}),
      });
    }
  }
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
  const ordered = nodeOrder(song);
  const nodeKeysUsed = new Set<string>();
  for (const c of song.connections) {
    // Source.
    const s = c.source;
    let source: BaySource | undefined, muted = false;
    if (s.kind === "control" || s.kind === "macro") { const key = sourceKey(s); if (nodeVals.has(key)) source = { kind: "node", key }; }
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
      const key = t.kind === "instrument" ? channels[t.channel]?.instrument : `${t.owner}/${t.node}`;
      const u = key ? unitByKey.get(key) : undefined;
      const fact = typeOf(u) ? modules.get(typeOf(u)!)?.params?.find((p) => p.name === t.param) : undefined;
      if (key && u && fact) target = { id: `${key}\0${t.param}`, key, param: t.param, spec: { kind: "param", facts: fact }, offset: 0, initial: params[key]?.[t.param] ?? fact.default ?? fact.min, ...(u.kind === "instrument" ? { voices: true } : {}) };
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
  if (rows.length === 0 && modulators.length === 0 && shapePlans.size === 0) return undefined;
  // The nodes some row reads or drives get a target of their own (the engine keeps their value); a node nothing is cabled to costs nothing.
  const nodes = ordered.order.filter((k) => nodeKeysUsed.has(k)).map((key) => ({ key, value: nodeVals.get(key)! }));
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

export function compileSong(input: Song, modules: Map<string, ModuleInfo>, opts: { quality?: "eco" | "hq" } = {}): Compiled {
  void opts;
  const song = canonicalModules(input);
  let buffers = 0;
  const buf = () => buffers++;
  const types = new Set<string>();
  const params: Record<string, Record<string, number>> = {};
  const info = (type: string) => {
    const m = modules.get(type);
    if (!m) throw new CompileError(`Module ${type} isn't installed.`);
    types.add(type);
    return m;
  };

  /** An insert chain (nodes in execution order) from `input`; returns its units and output buffer. */
  const chain = (owner: string, patch: Channel["inserts"] | undefined, input: number, sidechain?: number): Chain => {
    const units: Unit[] = [];
    let at = input, latency = 0;
    if (!patch?.nodes.length) return { units, latency, out: at };
    const byId = new Map(patch.nodes.map((n) => [n.id, n]));
    for (const id of executionOrder(patch)) {
      const node = byId.get(id)!;
      if (isModulator(modules, node.module.id)) continue;
      const m = info(node.module.id);
      if (m.instrument) throw new CompileError(`${owner}: ${node.module.id} is an instrument, not an effect.`);
      if (node.bypass) continue;
      const key = `${owner}/${node.id}`;
      const out = buf();
      units.push({ kind: "effect", key, type: m.type, in: m.inputs > 2 && sidechain !== undefined ? [at, sidechain] : [at], out });
      params[key] = { ...node.state.params };
      latency += m.latencySamples;
      at = out;
    }
    return { units, latency, out: at };
  };

  // Order channels so a channel that is a sidechain or duck source runs before its listeners.
  const order: Channel[] = [];
  const visiting = new Set<string>();
  const byId = new Map(song.channels.map((c) => [c.id, c]));
  const visit = (c: Channel) => {
    if (order.includes(c)) return;
    if (visiting.has(c.id)) throw new CompileError(`Sidechain loop through channel ${c.id}.`);
    visiting.add(c.id);
    for (const dep of [c.sidechainFrom, c.duckFrom?.channel]) if (dep && byId.has(dep)) visit(byId.get(dep)!);
    visiting.delete(c.id);
    order.push(c);
  };
  song.channels.forEach(visit);

  const soloed = song.channels.some((c) => c.solo);
  const busBuf = new Map(song.buses.map((b) => [b.id, buf()]));
  const masterIn = buf();
  const output = buf();

  // Build each channel's source and insert chain first, to know every path's latency.
  const built = order.map((c) => {
    const src = buf();
    const units: Unit[] = [];
    let instrumentKey: string | undefined;
    let audioKey: string | undefined;
    let latency = 0;
    let at = src;
    if (c.kind === "instrument" && c.instrument?.nodes.some((n) => !isModulator(modules, n.module.id))) {
      const nodes = executionOrder(c.instrument).map((id) => c.instrument!.nodes.find((n) => n.id === id)!).filter((n) => !isModulator(modules, n.module.id));
      const head = nodes[0]!, m = info(head.module.id);
      if (!m.instrument) throw new CompileError(`Channel ${c.id}: ${head.module.id} is not an instrument.`);
      instrumentKey = `${c.id}/${head.id}`;
      if (m.native === "sampler") units.push({ kind: "sampler", key: instrumentKey, type: m.type, out: src, pads: padAssets(head.state) });
      else if (m.native === "samplesynth") { const d = synthData(head.state); units.push({ kind: "samplesynth", key: instrumentKey, type: m.type, out: src, sample: d.sample, root: d.root, loop: d.loop }); }
      else units.push({ kind: "instrument", key: instrumentKey, type: m.type, voices: m.voices, out: src });
      params[instrumentKey] = { ...head.state.params };
      const rest = chain(c.id, { ...c.instrument, nodes: nodes.slice(1) }, src);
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
    return { c, units, instrumentKey, audioKey, latency, at, preFader: at };
  });

  // Sidechain inserts need their source's pre-fader output, so resolve inserts in order.
  const preFader = new Map<string, number>();
  for (const b of built) {
    const key = b.c.sidechainFrom ? preFader.get(b.c.sidechainFrom) : undefined;
    const ins = chain(b.c.id, b.c.inserts, b.at, key);
    b.units.push(...ins.units);
    b.latency += ins.latency;
    b.at = ins.out;
    preFader.set(b.c.id, b.at);
  }

  const maxLatency = Math.max(0, ...built.map((b) => b.latency));
  const units: Unit[] = [...[...busBuf.values(), masterIn].map((b): Unit => ({ kind: "clear", buf: b }))];
  const channels: Compiled["channels"] = {};
  const ducks: Compiled["ducks"] = [];
  for (const b of built) {
    const { c } = b;
    units.push(...b.units);
    // Line every channel up with the slowest one.
    if (maxLatency > b.latency) units.push({ kind: "delay", key: `${c.id}/latency`, buf: b.at, samples: maxLatency - b.latency });
    const strip = `${c.id}/strip`;
    const target = c.output ? busBuf.get(c.output) : masterIn;
    if (target === undefined) throw new CompileError(`Channel ${c.id} outputs to ${c.output}, which isn't a bus.`);
    units.push({ kind: "strip", key: strip, in: b.at, out: target, gainDb: c.volDb, pan: c.pan, mute: c.mute || (soloed && !c.solo) });
    for (const s of c.sends) {
      const bus = busBuf.get(s.bus);
      if (bus === undefined) throw new CompileError(`Channel ${c.id} sends to ${s.bus}, which doesn't exist.`);
      // Post-fader sends follow the fader's level as set in the song; pre-fader sends ignore it.
      // A send switched off (`on: false`) keeps its level in the song
      // and compiles to silence (-96 dB is a gain of 0), so switching it on again restores the level.
      const off = s.on === false;
      units.push({ kind: "strip", key: `${c.id}/send/${s.bus}`, in: b.at, out: bus, gainDb: off ? -96 : s.levelDb + (s.pre ? 0 : c.volDb), mute: c.mute || (soloed && !c.solo) });
    }
    if (c.duckFrom && c.duckFrom.on !== false) ducks.push({ strip, from: c.duckFrom.channel, depthDb: c.duckFrom.depthDb, attackMs: c.duckFrom.attackMs, releaseMs: c.duckFrom.releaseMs });
    channels[c.id] = { ...(b.instrumentKey ? { instrument: b.instrumentKey } : {}), ...(b.audioKey ? { audio: b.audioKey } : {}), strip, latency: b.latency };
  }

  // Buses: children before parents, so a group's sum is complete before it is passed on.
  const buses: Compiled["buses"] = {};
  const done = new Set<string>();
  const emitBus = (id: string, depth = 0) => {
    if (done.has(id)) return;
    if (depth > song.buses.length) throw new CompileError(`Bus routing loops at ${id}.`);
    for (const child of song.buses.filter((b) => b.output === id)) emitBus(child.id, depth + 1);
    const bus = song.buses.find((b) => b.id === id)!;
    const ins = chain(bus.id, bus.inserts, busBuf.get(bus.id)!);
    units.push(...ins.units);
    const strip = `${bus.id}/strip`;
    units.push({ kind: "strip", key: strip, in: ins.out, out: bus.output ? busBuf.get(bus.output)! : masterIn, gainDb: bus.volDb, pan: bus.pan, mute: bus.mute });
    buses[bus.id] = { strip };
    done.add(id);
  };
  // Parents are emitted after all of their children; roots last.
  for (const b of song.buses) if (!b.output) emitBus(b.id);
  for (const b of song.buses) emitBus(b.id);

  const master = chain("master", song.master.inserts, masterIn);
  units.push(...master.units, { kind: "clear", buf: output }, { kind: "strip", key: "master/strip", in: master.out, out: output, gainDb: song.master.volDb });

  const bay = bayPlan(song, units, params, channels, modules);
  return {
    program: { buffers, units, output, params, ...(bay ? { bay } : {}) },
    types: [...types],
    // The master's own inserts (a look-ahead limiter) delay every path equally; they are counted so that
    // export can start the file at the beat.
    channels, buses, master: "master/strip", ducks, latency: maxLatency + master.latency, masterLatency: master.latency,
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
    units: c.program.units.map((u) => (u.kind === "strip" ? { kind: u.kind, key: u.key, in: u.in, out: u.out } : u)),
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
