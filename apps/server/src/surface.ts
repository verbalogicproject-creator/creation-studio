// Read-only local graph inspection, mounted after the shared /api guards.
import fs from "node:fs";
import { Hono } from "hono";
import { z } from "zod";
import { edgesOf, integrity, type Graph, type Node } from "@creation-studio/glassbox";
import { getSong } from "@creation-studio/synth/node";
import { checkSurfaceGraph, loadSurfaceGraph, surfaceChecks, surfaceGraphPath } from "@creation-studio/synth/surface";
import { verifiedExcerpt } from "../../../packages/synth/src/node/surface/evidence.ts";
import { findingExcerpt } from "../../../packages/synth/src/node/surface/findings.ts";
import { overlay } from "../../../packages/synth/src/node/surface/overlay.ts";
import { retrieve } from "../../../packages/synth/src/node/surface/retrieve.ts";
import { surfaceSchema } from "../../../packages/synth/src/node/surface/schema.ts";

export const SurfaceId = z.string().min(1).max(240);
const SongId = SurfaceId.regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
const Candidates = z.enum(["0", "1"]).default("0");
const Context = z.object({ focusedWindow: SurfaceId.optional(), openWindows: z.array(SurfaceId).max(40).optional(), selection: z.array(SurfaceId).max(40).optional() }).strict();
export const SurfaceSearchQuery = z.object({ q: z.string().trim().max(1200).default(""), candidates: Candidates, song: SongId.optional(), context: z.string().max(24000).transform((value, ctx) => {
  try { return Context.parse(JSON.parse(value)); }
  catch { ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid graph context" }); return z.NEVER; }
}).optional() }).strict();
export const SurfaceNodeQuery = z.object({ candidates: Candidates, song: SongId.optional() }).strict();

/** Strict loading remains mandatory for search. Inspection must still describe stale evidence. */
export function inspectionGraph(): Graph {
  try { return loadSurfaceGraph(); }
  catch {
    const graph = JSON.parse(fs.readFileSync(surfaceGraphPath, "utf8")) as Graph;
    if (graph.schema !== surfaceSchema.name || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) throw new Error("Invalid surface graph artifact.");
    return graph;
  }
}
export function nodeInspection(graph: Graph, node: Node, includeCandidates = false) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const groups = new Map<string, { type: string; direction: "incoming" | "outgoing"; edges: { edge: Graph["edges"][number]; node: Node }[] }>();
  for (const edge of edgesOf(graph, node.id, includeCandidates)) {
    const direction = edge.src === node.id ? "outgoing" : "incoming", key = `${edge.type}:${direction}`;
    const group = groups.get(key) ?? { type: edge.type, direction, edges: [] };
    group.edges.push({ edge, node: byId.get(edge.src === node.id ? edge.tgt : edge.src)! }); groups.set(key, group);
  }
  let excerpt: string | undefined, stale: true | undefined;
  if (node.type === "labs" || node.type === "finding") {
    try { excerpt = node.type === "finding" ? findingExcerpt(node, byId) : verifiedExcerpt(node); }
    catch { stale = true; }
  }
  return { node, groups: [...groups.values()].sort((a, b) => a.type.localeCompare(b.type) || a.direction.localeCompare(b.direction)), ...(excerpt === undefined ? {} : { excerpt }), ...(stale ? { stale } : {}) };
}
export const surfaceRoutes = new Hono();
// Explicitly refuse every non-GET, including HEAD, before Hono's GET fallback or the SPA fallback. The findings review
// (`./findings.ts`, mounted at /api/surface/findings) has its own guard: its write needs STUDIO_DEV_BRIDGE=1.
surfaceRoutes.use("/surface/*", async (c, next) => {
  if (/\/surface\/findings(?:\/|$)/.test(c.req.path)) return next();
  if (c.req.method !== "GET") { c.header("Allow", "GET"); return c.json({ error: "Surface inspection only answers GET." }, 405); }
  c.header("Cache-Control", "no-store");
  await next();
});
surfaceRoutes.get("/surface/search", (c) => {
  const query = SurfaceSearchQuery.safeParse(c.req.query());
  if (!query.success) return c.json({ error: "Use q (up to 1200 characters), candidates=0|1, and an optional song id and context." }, 422);
  let song;
  if (query.data.song) { try { song = getSong(query.data.song); } catch { return c.json({ error: "No such song." }, 404); } }
  try {
    const graph = loadSurfaceGraph(), result = retrieve(graph, query.data.q, { song, includeCandidates: query.data.candidates === "1", context: query.data.context });
    const live = song ? overlay(graph, song) : graph, byId = new Map(live.nodes.map((n) => [n.id, n])), staticIds = new Set(graph.nodes.map((n) => n.id));
    const staticEdges = new Set(graph.edges.map((e) => JSON.stringify([e.type, e.src, e.tgt])));
    return c.json({ ...result, hits: result.hits.map((hit) => ({ ...hit, status: byId.get(hit.id)?.extra.status })), ...(song ? { overlay: { song: song.id, revision: song.revision, nodes: live.nodes.filter((n) => !staticIds.has(n.id)), edges: live.edges.filter((e) => !staticEdges.has(JSON.stringify([e.type, e.src, e.tgt]))) } } : {}) });
  } catch (error) { return c.json({ error: error instanceof Error ? error.message : "Surface retrieval is unavailable." }, 503); }
});
surfaceRoutes.get("/surface/node/:id", (c) => {
  const id = SurfaceId.safeParse(c.req.param("id")), query = SurfaceNodeQuery.safeParse(c.req.query());
  if (!id.success || !query.success) return c.json({ error: "Use an id of 1 to 240 characters and candidates=0|1." }, 422);
  let graph = inspectionGraph();
  if (query.data.song) { try { graph = overlay(graph, getSong(query.data.song)); } catch { return c.json({ error: "No such song." }, 404); } }
  const node = graph.nodes.find((n) => n.id === id.data);
  return node ? c.json(nodeInspection(graph, node, query.data.candidates === "1")) : c.json({ error: "No such graph node. Absence is not a result." }, 404);
});
surfaceRoutes.get("/surface/integrity", (c) => {
  if (!z.object({}).strict().safeParse(c.req.query()).success) return c.json({ error: "Integrity takes no query arguments." }, 422);
  let result;
  try { result = checkSurfaceGraph(); }
  catch (error) {
    const issues = integrity(inspectionGraph(), surfaceSchema, surfaceChecks);
    issues.push({ check: "inspection", severity: "error", subject: "surface-graph.json", message: error instanceof Error ? error.message : "Surface check failed.", detail: {} });
    result = { ok: false, issues };
  }
  return c.json({ ...result, issues: [...result.issues].sort((a, b) => (a.severity === "error" ? 0 : 1) - (b.severity === "error" ? 0 : 1) || a.check.localeCompare(b.check) || a.subject.localeCompare(b.subject)) });
});
