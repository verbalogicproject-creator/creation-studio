// Latency-only processors: compile fake module descriptors, then implement their effect units
// with the core's pure delays/copies. No DSP binary, envelope or measured level can hide timing.
import { EngineCore, type Unit } from "../src/engine/core.ts";
import { compileSong, type ModuleInfo } from "../src/engine/compile.ts";
import { chainEdges } from "../src/engine/graph.ts";
import { Song } from "../src/schema/song.ts";

export const infos = new Map<string, ModuleInfo>([
  ["late", { type: "late", instrument: false, voices: 0, inputs: 2, outputs: 2, latencySamples: 37 }],
  ["keyed", { type: "keyed", instrument: false, voices: 0, inputs: 4, outputs: 2, latencySamples: 0 }],
]);
export const node = (id: string, module = "late", key?: unknown) => ({ id, module: { id: module, version: "0.1.0" }, ...(key ? { key } : {}) });
export const patch = (...nodes: ReturnType<typeof node>[]) => ({ nodes, edges: chainEdges(nodes.map((n) => n.id)).map((e) => ({ ...e, kind: "audio" })) });
export const channel = (id: string, more = {}) => ({ id, name: id, kind: "audio", inserts: patch(), ...more });
export const bus = (id: string, more = {}) => ({ id, name: id, kind: "return", inserts: patch(), ...more });
export const song = (more = {}) => Song.parse({ schemaVersion: 2, id: "timing", title: "Timing", created: "x", updated: "x", channels: [channel("dry"), channel("wet")], master: { inserts: patch() }, ...more });
const key = (kind: "channel" | "bus", id: string, tap = "pre") => ({ from: { kind, id }, tap });
export const fixtures = [
  { name: "channel insert", song: song({ channels: [channel("dry"), channel("wet", { inserts: patch(node("la")) })] }) },
  ...[true, false].map((pre) => ({ name: `return ${pre ? "pre" : "post"} send`, song: song({ channels: [channel("dry", { sends: [{ bus: "r", pre, levelDb: 0 }] })], buses: [bus("r", { inserts: patch(node("la")) })] }) })),
  { name: "group", song: song({ channels: [channel("dry"), channel("wet", { output: "g" })], buses: [bus("g", { kind: "group", inserts: patch(node("la")) })] }) },
  { name: "master", song: song({ master: { inserts: patch(node("la")) } }) },
  { name: "groups of groups", song: song({ channels: [channel("dry"), channel("wet", { output: "g" })], buses: [bus("g", { kind: "group", output: "h", inserts: patch(node("la")) }), bus("h", { kind: "group", inserts: patch(node("la")) })] }) },
  { name: "return to return", song: song({ channels: [channel("dry", { sends: [{ bus: "r", pre: true, levelDb: 0 }] })], buses: [bus("r", { sends: [{ bus: "s", levelDb: 0 }], inserts: patch(node("la")) }), bus("s", { inserts: patch(node("la")) })] }) },
  { name: "latent channel key", song: song({ channels: [channel("dry", { inserts: patch(node("la")) }), channel("wet", { inserts: patch(node("sc", "keyed", key("channel", "dry"))) })] }) },
  { name: "key after latent insert", song: song({ channels: [channel("dry"), channel("wet", { inserts: patch(node("la"), node("sc", "keyed", key("channel", "dry", "post"))) })] }) },
  { name: "latent bus key", song: song({ channels: [channel("dry", { output: "r" }), channel("wet", { inserts: patch(node("sc", "keyed", key("bus", "r"))) })], buses: [bus("r", { inserts: patch(node("la")) })] }) },
  { name: "master key", song: song({ channels: [channel("dry"), channel("wet", { inserts: patch(node("la")) })], master: { inserts: patch(node("sc", "keyed", key("channel", "dry"))) } }) },
];
export function measure(s: Song, chunk = 128, routeKeys?: readonly string[]) {
  const c = compileSong(s, infos);
  let buffers = c.program.buffers;
  const units: Unit[] = [], probes: string[] = [];
  for (const u of c.program.units) {
    if (u.kind !== "effect") {
      const routeStrip = u.kind === "strip" && (s.channels.some((c) => u.key === `${c.id}/strip` || c.sends.some((x) => u.key === `${c.id}/send/${x.bus}`)) || s.buses.some((b) => u.key === `${b.id}/strip` || b.sends.some((x) => u.key === `${b.id}/send/${x.bus}`)));
      units.push(u.kind === "strip" && routeStrip && routeKeys && !routeKeys.includes(u.key) ? { ...u, gainDb: -96 } : u);
      continue;
    }
    for (let i = 0; i < u.in.length; i++) {
      const probe = `${u.key}/probe${i}`, out = buffers++;
      probes.push(probe);
      units.push({ kind: "clear", buf: out }, { kind: "strip", key: probe, in: u.in[i]!, out, gainDb: 0 });
    }
    units.push({ kind: "clear", buf: u.out }, { kind: "strip", key: `${u.key}/copy`, in: u.in[0]!, out: u.out, gainDb: 0 });
    if (u.type === "late") units.push({ kind: "delay", key: `${u.key}/fake`, buf: u.out, samples: infos.get("late")!.latencySamples });
  }
  const core = new EngineCore({ ...c.program, buffers, units, modules: {}, samples: { impulse: { rate: 48000, channels: [Float32Array.from({ length: 512 }, (_, i) => i === 16 ? 0.25 : 0)] } } }, 48000);
  const taps: Record<string, number[]> = {};
  core.tapStrips([...Object.values(c.channels).map((x) => x.strip), ...Object.values(c.buses).map((x) => x.strip), c.master, ...probes], (key, l, _r, at) => {
    for (let i = 0; i < l.length; i++) if (Math.abs(l[i]!) > 1e-6) (taps[key] ??= []).push(at + i);
  });
  for (const x of Object.values(c.channels)) if (x.audio) core.push([{ frame: 0, key: x.audio, audio: { id: x.audio, asset: "impulse", startFrame: 0, endFrame: 512, src0: 0, rate: 1, srcIn: 0, loop: false, fadeIn: false, fadeOut: false } }]);
  const master: number[] = [];
  for (let at = 0; at < 512; at += chunk) {
    const n = Math.min(chunk, 512 - at), out = [new Float32Array(n), new Float32Array(n)];
    core.render(at, n, out);
    for (let i = 0; i < n; i++) if (Math.abs(out[0]![i]!) > 1e-6) master.push(at + i);
  }
  const pairs = Object.keys(taps).filter((x) => x.endsWith("/probe1")).map((x) => [taps[x.replace(/1$/, "0")]?.[0], taps[x]?.[0]]);
  return { c, master, taps, keyError: pairs.length ? Math.max(...pairs.map(([main, key]) => Math.abs(main! - key!))) : 0 };
}
