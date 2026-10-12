// The findings review routes (SG-UI-b). Mounted under /api/surface/findings after the shared Origin and device guards.
// GET reads findings.json with each finding's verified excerpt (no spend). POST changes only a finding's admission,
// status or "checked here" flag, and only when the dev flag STUDIO_DEV_BRIDGE=1 is on. It never edits a claim or a quote
// (a wrong claim is rejected and redrafted), and it never regenerates the graph: the response says how.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { z } from "zod";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const FINDINGS_FILE = "packages/synth/src/node/surface/findings.json";
const GRAPH_FILE = "packages/synth/surface-graph.json";
/** Lines shown around the cited range. */
export const CONTEXT_LINES = 3;
export const WRITE_OFF = "Review writes are off. Start the studio server with STUDIO_DEV_BRIDGE=1 (the coordinator's dev flag) to admit or reject findings.";
export const REGENERATE = "Regenerate the graph so the Copilot sees this change: UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts";

const Status = z.enum(["ESTABLISHED", "DIRECTIONAL", "NOT_ESTABLISHED", "REFUTED", "CONVENTION"]);
const Admission = z.enum(["admitted", "candidate", "rejected"]);
const WriteBody = z.object({ admission: Admission, status: Status.optional(), verified_here: z.boolean().optional() }).strict();
type Finding = { id: string; section: string | number; claim: string; status: z.infer<typeof Status>; verified_here: boolean; evidence: { source: string; lines: [number, number]; quote: string }; about: string[]; admission: string };

const hashOf = (text: string) => `sha256:${createHash("sha256").update(text).digest("hex")}`;

export type FindingsOptions = { root?: string; env?: () => Record<string, string | undefined> };

export function makeFindingsRoutes(options: FindingsOptions = {}) {
  const root = options.root ?? repoRoot;
  const env = options.env ?? (() => process.env);
  const file = path.join(root, FINDINGS_FILE);
  const read = () => JSON.parse(fs.readFileSync(file, "utf8")) as Finding[];
  /** Hashes recorded when the graph was last built, by finding id. A finding newer than the graph has none. */
  const graphHashes = (): Map<string, string> => {
    try {
      const graph = JSON.parse(fs.readFileSync(path.join(root, GRAPH_FILE), "utf8")) as { nodes: { id: string; type: string; source_hash: string }[] };
      return new Map(graph.nodes.filter((n) => n.type === "finding").map((n) => [n.id.replace(/^finding::/, ""), n.source_hash]));
    } catch { return new Map(); }
  };
  const sources = new Map<string, string[] | null>();
  const linesOf = (source: string) => {
    const rel = source.split("#")[0]!;
    if (!sources.has(rel)) {
      const abs = path.resolve(root, rel);
      sources.set(rel, abs.startsWith(root) && fs.existsSync(abs) ? fs.readFileSync(abs, "utf8").split("\n") : null);
    }
    return sources.get(rel)!;
  };
  function view(f: Finding, hashes: Map<string, string>) {
    const [start, end] = f.evidence.lines, all = linesOf(f.evidence.source);
    if (!all || start < 1 || end < start || end > all.length) return { ...f, excerpt: [] as [number, string][], stale: true, inGraph: hashes.has(f.id) };
    const cited = all.slice(start - 1, end).join("\n"), recorded = hashes.get(f.id);
    const stale = !cited.includes(f.evidence.quote) || (recorded !== undefined && recorded !== hashOf(cited));
    const from = Math.max(1, start - CONTEXT_LINES), to = Math.min(all.length, end + CONTEXT_LINES);
    const excerpt: [number, string][] = [];
    for (let n = from; n <= to; n++) excerpt.push([n, all[n - 1]!]);
    return { ...f, excerpt, stale, inGraph: recorded !== undefined };
  }
  const routes = new Hono();
  routes.get("/", (c) => {
    sources.clear();
    const hashes = graphHashes();
    return c.json({ writable: env().STUDIO_DEV_BRIDGE === "1", reason: env().STUDIO_DEV_BRIDGE === "1" ? undefined : WRITE_OFF, findings: read().map((f) => view(f, hashes)) });
  });
  routes.post("/:id", async (c) => {
    if (env().STUDIO_DEV_BRIDGE !== "1") return c.json({ error: WRITE_OFF }, 403);
    const body = WriteBody.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return c.json({ error: "Send {admission: admitted, candidate or rejected, status?, verified_here?}. A claim or quote cannot be edited here." }, 422);
    const findings = read(), index = findings.findIndex((f) => f.id === c.req.param("id"));
    if (index < 0) return c.json({ error: "No finding has that id." }, 404);
    const next = { ...findings[index]!, admission: body.data.admission };
    if (body.data.status) next.status = body.data.status;
    if (body.data.verified_here !== undefined) next.verified_here = body.data.verified_here;
    findings[index] = next;
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(findings, null, 2)}\n`);
    fs.renameSync(temp, file);
    sources.clear();
    return c.json({ finding: view(next, graphHashes()), regenerate: REGENERATE });
  });
  return routes;
}

export const findingsRoutes = makeFindingsRoutes();
