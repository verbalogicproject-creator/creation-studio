// Song → engine program. Each channel becomes: instrument (or audio source) → insert chain →
// strip (fader, pan, mute, duck) into its bus; sends are extra strips into return buses; buses
// run their inserts and feed their parent; the master runs its inserts and its strip feeds the
// output. Paths are latency-compensated, and channels run in an order that puts sidechain and
// duck sources first.
import { executionOrder } from "../schema/patch.ts";
import type { Channel, Song } from "../schema/song.ts";
import type { Program, Unit } from "./core.ts";

/** What the compiler needs to know about a module type (from its descriptor and Faust metadata). */
export type ModuleInfo = { type: string; instrument: boolean; voices: number; inputs: number; outputs: number; latencySamples: number };

export type Compiled = {
  program: Omit<Program, "modules">;
  types: string[];
  /** Unit keys for the transport: where to send a channel's notes and its strip parameters. */
  channels: Record<string, { instrument?: string; strip: string; latency: number }>;
  buses: Record<string, { strip: string }>;
  master: string;
  /** Ducks the transport must drive from note times: strip key ← source channel. */
  ducks: { strip: string; from: string; depthDb: number; attackMs: number; releaseMs: number }[];
  /** Total latency added to every path so they line up, in samples. */
  latency: number;
};

export class CompileError extends Error {}

type Chain = { units: Unit[]; latency: number; out: number };

export function compileSong(song: Song, modules: Map<string, ModuleInfo>, opts: { quality?: "eco" | "hq" } = {}): Compiled {
  void opts;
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
    let latency = 0;
    let at = src;
    if (c.kind === "instrument" && c.instrument?.nodes.length) {
      const nodes = executionOrder(c.instrument).map((id) => c.instrument!.nodes.find((n) => n.id === id)!);
      const head = nodes[0]!, m = info(head.module.id);
      if (!m.instrument) throw new CompileError(`Channel ${c.id}: ${head.module.id} is not an instrument.`);
      instrumentKey = `${c.id}/${head.id}`;
      units.push({ kind: "instrument", key: instrumentKey, type: m.type, voices: m.voices, out: src });
      params[instrumentKey] = { ...head.state.params };
      const rest = chain(c.id, { ...c.instrument, nodes: nodes.slice(1) }, src);
      units.push(...rest.units);
      latency += rest.latency;
      at = rest.out;
    } else {
      // Audio channels (and empty instrument channels) start silent; the audio player fills them (M8).
      units.push({ kind: "clear", buf: src });
    }
    return { c, units, instrumentKey, latency, at, preFader: at };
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
      units.push({ kind: "strip", key: `${c.id}/send/${s.bus}`, in: b.at, out: bus, gainDb: s.levelDb + (s.pre ? 0 : c.volDb), mute: c.mute || (soloed && !c.solo) });
    }
    if (c.duckFrom) ducks.push({ strip, from: c.duckFrom.channel, depthDb: c.duckFrom.depthDb, attackMs: c.duckFrom.attackMs, releaseMs: c.duckFrom.releaseMs });
    channels[c.id] = { instrument: b.instrumentKey, strip, latency: b.latency };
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

  return {
    program: { buffers, units, output, params },
    types: [...types],
    channels, buses, master: "master/strip", ducks, latency: maxLatency,
  };
}
