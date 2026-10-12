// Receipted context packing from Track SG's doctrine (kg-rag-cookbook; glassbox/NOTICE).
import { findingExcerpt } from "./findings.ts";
import { verifiedExcerpt } from "./evidence.ts";
import { compare, type Graph, type Node } from "@creation-studio/glassbox";
import type { Song } from "../../schema/song.ts";
import type { Patch } from "../../schema/patch.ts";
import { commandSchema } from "../agent.ts";
import { overlay, type PresetRef } from "./overlay.ts";
import type { Hit } from "./retrieve.ts";

export type Parts = { rules: number; song: number; modules: number; findings: number; ops: number; request: number };
export type Packed = { text: string; packedIds: string[]; parts: Parts; dropped: string[] };
// Budget includes explicit immutable context: Hit stays the small public receipt shape.
export type PackBudget = { tokens: number; graph: Graph; request: string; rules: string; song?: Song; presets?: readonly PresetRef[] };
type Part = keyof Parts;
type Unit = { part: Part; ids: string[]; text: string; rank: number };
export const tokenEstimate = (text: string) => text.length / 3;
const patch = (p: Patch | undefined, byId: ReadonlyMap<string, Node>) => p ? {
  nodes: p.nodes.map((n) => ({ id: n.id, module: n.module.id, bypass: n.bypass, params: Object.fromEntries(Object.entries(n.state.params).filter(([name]) => {
    const param = byId.get(`param::${n.module.id}#${name}`);
    return param && editable(param);
  })), ...(n.key ? { key: n.key } : {}) })),
  edges: p.edges.filter((e) => e.kind === "audio").map(({ id, from, to }) => ({ id, from, to })),
  macros: p.macros.map(({ id, name }) => ({ id, name })),
} : undefined;

/** Compact JSON-schema shapes, still derived from the runtime command authority. */
function shape(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(shape);
  if (!schema || typeof schema !== "object") return schema;
  return Object.fromEntries(Object.entries(schema).filter(([key, value]) => !["$schema", "title", "description", "default", "data"].includes(key) && (key !== "additionalProperties" || typeof value === "object")).map(([key, value]) => [key, shape(value)]));
}
const editable = (n: Node) => (n.extra.caps as { editable?: boolean })?.editable === true;

/** Priority: mandatory rules/request, song, module facts, claims, operation shapes.
 * Within each part remove the lowest RRF score first (reverse id for equal scores).
 * Mandatory text may exceed an impossible budget; propose's size guard then withholds it.
 */
export function pack(hits: readonly Hit[], budget: PackBudget): Packed {
  if (!Number.isFinite(budget.tokens) || budget.tokens < 0) throw new Error("Packing budget must be finite and nonnegative.");
  const graph = budget.song ? overlay(budget.graph, budget.song, budget.presets) : budget.graph;
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const selected = hits.filter((h) => h.admitted && byId.get(h.id)?.admission === "admitted").sort((a, b) => b.rank - a.rank || compare(a.id, b.id));
  const units: Unit[] = [];
  const fixed: Partial<Record<Part, string>> = { rules: `${budget.rules}\n`, request: `Request: ${JSON.stringify(budget.request)}\n` };
  if (budget.song) {
    const song = budget.song;
    const tracks = [...song.channels.map((c) => ({ key: `channel:${c.id}`, value: { id: c.id, name: c.name, kind: c.kind, instrument: patch(c.instrument, byId), inserts: patch(c.inserts, byId), output: c.output ?? null, sends: c.sends, ...(c.source ? { source: c.source } : {}) } })),
      ...song.buses.map((b) => ({ key: `bus:${b.id}`, value: { id: b.id, name: b.name, kind: b.kind, inserts: patch(b.inserts, byId), output: b.output ?? null, sends: b.sends } })),
      { key: "master", value: { id: "master", name: "Master", kind: "master", inserts: patch(song.master.inserts, byId) } }];
    const touched = new Map<string, number>();
    for (const h of selected) {
      const n = byId.get(h.id)!;
      // Text about a shared module does not name every track using it.
      if (!h.signals.exact) continue;
      const owner = n.type === "track" ? n.qualname : typeof n.extra.track === "string" ? n.extra.track.slice("track::".length) : undefined;
      if (owner) touched.set(owner, Math.max(touched.get(owner) ?? 0, h.rank));
    }
    fixed.song = `Song: ${JSON.stringify({ id: song.id, revision: song.revision })}\nOther tracks: ${JSON.stringify(tracks.filter((t) => !touched.has(t.key)).map((t) => ({ id: t.key, name: t.value.name })))}\n`;
    for (const t of tracks.filter((t) => touched.has(t.key))) {
      const ids = graph.nodes.filter((n) => n.id === `track::${t.key}` || n.type === "module" && n.extra.track === `track::${t.key}`).map((n) => n.id);
      units.push({ part: "song", ids, rank: touched.get(t.key)!, text: `Track ${t.key}: ${JSON.stringify(t.value)}\n` });
    }
    // Relevant cables/control identities are needed for edits; opaque samples and notes are omitted.
    const cables = song.connections.filter((c) => {
      const t = c.target;
      return "channel" in t ? touched.has(`channel:${t.channel}`) : "owner" in t ? touched.has(`channel:${t.owner}`) || touched.has(`bus:${t.owner}`) || touched.has(t.owner) : false;
    });
    const controls = song.surface.controls.filter((c) => cables.some((row) => row.source.kind === "control" && row.source.ref === c.id));
    const shapes = song.shapes.filter((s) => cables.some((row) => row.source.kind === "shape" && row.source.ref === s.id));
    if (cables.length) units.push({ part: "song", ids: [], rank: Math.max(...touched.values()), text: `Cables: ${JSON.stringify(cables)}\nControls: ${JSON.stringify(controls.map(({ id, name, type }) => ({ id, name, type })))}\nShapes: ${JSON.stringify(shapes.map((s) => ({ id: s.id, name: s.name, layers: s.layers.map(({ id }) => ({ id })) })))}\n` });
  }
  const moduleRanks = new Map<string, number>();
  for (const h of selected) {
    const n = byId.get(h.id)!;
    const id = n.type === "module" && n.extra.instance !== true ? n.qualname : typeof n.extra.module === "string" ? n.extra.module : undefined;
    if (id && (n.type === "module" || h.signals.exact)) moduleRanks.set(id, Math.max(moduleRanks.get(id) ?? 0, h.rank));
  }
  for (const [id, rank] of moduleRanks) {
    const m = byId.get(`module::${id}`);
    if (!m || m.admission !== "admitted") continue;
    const params = graph.nodes.filter((n) => n.type === "param" && n.extra.instance !== true && n.extra.module === id && n.admission === "admitted" && editable(n) && selected.some((h) => h.id === n.id)).sort((a, b) => compare(a.id, b.id));
    const ports = graph.nodes.filter((n) => n.type === "port" && n.extra.module === id && n.admission === "admitted" && selected.some((h) => h.id === n.id)).sort((a, b) => compare(a.id, b.id));
    units.push({ part: "modules", rank, ids: [m.id, ...params.map((n) => n.id), ...ports.map((n) => n.id)], text: `Module: ${JSON.stringify({ id, name: m.name, version: m.extra.version, category: m.extra.category,
      params: params.map((p) => [p.extra.name, p.extra.min, p.extra.max, p.extra.default, (p.extra.caps as { cablable: boolean }).cablable]),
      ports: ports.map((p) => ({ name: p.extra.name, direction: p.extra.direction, role: p.extra.role })) })}\n` });
  }
  // Preset identities (id and name, never their data) for apply_preset: those the request names, and the presets of each
  // retrieved module. Without them the cite of a real preset is known but unpacked.
  if (selected.some((h) => h.id === "op::apply_preset")) {
    const named = new Set(selected.filter((h) => byId.get(h.id)?.type === "preset" && h.signals.exact).map((h) => h.id));
    for (const [id, rank] of moduleRanks) {
      const presets = graph.nodes.filter((n) => n.type === "preset" && n.admission === "admitted" && n.qualname.startsWith(`${id}/`))
        .sort((a, b) => Number(named.has(b.id)) - Number(named.has(a.id)) || compare(a.id, b.id)).slice(0, 16);
      if (presets.length) units.push({ part: "modules", rank, ids: presets.map((n) => n.id), text: `Presets of ${id}: ${JSON.stringify(presets.map((n) => ({ id: n.extra.id, name: n.name })))}\n` });
    }
  }
  if (moduleRanks.size) fixed.modules = "Module param tuples: [name,min,max,default,cablable].\n";
  for (const h of selected) {
    const n = byId.get(h.id)!;
    if (n.type === "finding") { findingExcerpt(n, byId); units.push({ part: "findings", rank: h.rank, ids: [n.id], text: `Finding: ${n.summary} Status: ${n.extra.status}; verified_here: ${n.extra.verified_here}. [[${n.id}]]\n` }); }
    if (n.type === "labs") units.push({ part: "findings", rank: h.rank, ids: [n.id], text: `LABS excerpt: ${verifiedExcerpt(n)} [[${n.id}]]\n` });
    if (n.type === "op") {
      const schema = n.qualname === "add" ? { op: "add", coll: "connections", item: "Connection (source, target parameter, min, max, mode)", index: "optional nonnegative integer" } : shape(commandSchema(n.qualname));
      units.push({ part: "ops", rank: h.rank, ids: [n.id], text: `Operation: ${JSON.stringify(schema)}\n` });
    }
  }
  const parts: Parts = { rules: 0, song: 0, modules: 0, findings: 0, ops: 0, request: 0 };
  const order: Part[] = ["rules", "song", "modules", "findings", "ops", "request"];
  const kept: Unit[] = [];
  let remaining = budget.tokens - Object.values(fixed).reduce((sum, text) => sum + tokenEstimate(text!), 0);
  // An op the request names (an exact anchor) claims its room first: the model cannot act without that op's shape, and a new
  // module's facts once crowded out the very op the request named. Other ops keep their place after findings.
  const namedOps = new Set(selected.filter((h) => byId.get(h.id)?.type === "op" && h.signals.exact).map((h) => h.id));
  for (const u of units.filter((u) => u.part === "ops" && u.ids.some((id) => namedOps.has(id)))) {
    if (tokenEstimate(u.text) > remaining) break;
    kept.push(u); remaining -= tokenEstimate(u.text);
  }
  for (const part of ["song", "modules", "findings", "ops"] as const) {
    const bucket = units.filter((u) => u.part === part && !kept.includes(u)).sort((a, b) => b.rank - a.rank || compare(a.ids[0] ?? a.text, b.ids[0] ?? b.text));
    let size = bucket.reduce((sum, u) => sum + tokenEstimate(u.text), 0);
    while (bucket.length && size > remaining) size -= tokenEstimate(bucket.pop()!.text);
    kept.push(...bucket); remaining -= size;
  }
  const text = order.map((part) => {
    const value = (fixed[part] ?? "") + kept.filter((u) => u.part === part).map((u) => u.text).join("");
    parts[part] = tokenEstimate(value); return value;
  }).join("");
  const packed = new Set(kept.flatMap((u) => u.ids));
  for (const h of selected) {
    const n = byId.get(h.id)!;
    if (n.type !== "param" || !editable(n) || n.extra.instance !== true || !packed.has(String(n.extra.track))) continue;
    if (packed.has(`param::${n.extra.module}#${n.extra.name}`)) packed.add(n.id);
  }
  const packedIds = [...packed].sort(compare);
  return { text, parts, packedIds, dropped: hits.filter((h) => !packedIds.includes(h.id)).map((h) => h.id).sort(compare) };
}
