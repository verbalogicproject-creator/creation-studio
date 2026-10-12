// Port of sorted dump / clock exclusion: kg-rag-cookbook/TS-kg-rag-of-kg-rag.py:813-842 (Apache-2.0).
import { createHash } from "node:crypto";
import { compare, edgeId, type Graph } from "./schema.ts";

const forbidden = new Set(["cpu", "timestamp", "generatedAt", "created_at", "createdAt", "updatedAt"]);
/** Reject lossy/non-JSON values and volatile fields instead of silently dropping meaning. */
export function stableJson(value: unknown): string {
  function ordered(v: unknown): unknown {
    if (v === null || typeof v === "string" || typeof v === "boolean") return v;
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (Array.isArray(v)) return v.map(ordered);
    if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) {
      return Object.fromEntries(Object.keys(v).sort(compare).map((key) => {
        if (forbidden.has(key)) throw new Error(`Volatile content field: ${key}`);
        return [key, ordered((v as Record<string, unknown>)[key])];
      }));
    }
    throw new Error("Canonical content must be finite JSON data.");
  }
  return JSON.stringify(ordered(value), null, 2) + "\n";
}
export function canonicalDump(graph: Graph): string {
  return stableJson({ ...graph,
    nodes: graph.nodes.map((n) => ({ ...n, tags: [...new Set(n.tags)].sort(compare) })).sort((a, b) => compare(a.id, b.id)),
    edges: [...graph.edges].sort((a, b) => compare(edgeId(a), edgeId(b))),
  });
}
export const contentHash = (content: string | Uint8Array): string => `sha256:${createHash("sha256").update(content).digest("hex")}`;
/** Path + digest pairs, sorted by relative path; no absolute checkout identity. */
export function treeHash(files: readonly { path: string; content: string | Uint8Array }[]): string {
  if (new Set(files.map((f) => f.path)).size !== files.length || files.some((f) => f.path.startsWith("/") || f.path.includes("\\") || f.path.split("/").some((p) => p === ".." || p === "." || p === ""))) throw new Error("Tree hash requires unique relative paths.");
  return contentHash(stableJson([...files].sort((a, b) => compare(a.path, b.path)).map((f) => [f.path, contentHash(f.content)])));
}
