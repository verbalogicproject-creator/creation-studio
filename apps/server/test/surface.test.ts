import { describe, expect, it, vi } from "vitest";
import type { Graph, Node } from "@creation-studio/glassbox";
import { nodeInspection, SurfaceId, SurfaceNodeQuery, SurfaceSearchQuery } from "../src/surface.ts";
import { app } from "../src/app.ts";
import { createSong, getSong, storeNewSong, moduleInfo } from "@creation-studio/synth/node";
import { Song } from "@creation-studio/synth";
const DEVICE = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
const call = (path: string, method = "GET", origin?: string) => app.request(path, { method, headers: { host: "127.0.0.1:5174", ...(origin ? { origin } : {}) } }, DEVICE);

describe("surface read arguments", () => {
  it("bounds ids, requests and context and admits only 0 or 1 for candidates", () => {
    expect(SurfaceId.safeParse("x".repeat(240)).success).toBe(true);
    expect(SurfaceId.safeParse("x".repeat(241)).success).toBe(false);
    expect(SurfaceSearchQuery.parse({ q: " Comp " })).toMatchObject({ q: "Comp", candidates: "0" });
    expect(SurfaceSearchQuery.parse({ context: JSON.stringify({ focusedWindow: "w:glassbox", openWindows: ["w:mixer"] }) }).context).toMatchObject({ focusedWindow: "w:glassbox" });
    for (const query of [{ candidates: "true" }, { q: "x".repeat(1201) }, { song: "../song" }, { extra: "x" }, { context: "bad" }, { context: JSON.stringify({ extra: true }) }, { context: JSON.stringify({ selection: Array(41).fill("a") }) }, { context: JSON.stringify({ focusedWindow: "x".repeat(241) }) }]) expect(SurfaceSearchQuery.safeParse(query).success).toBe(false);
    expect(SurfaceNodeQuery.safeParse({ candidates: "2" }).success).toBe(false);
  });
  it("groups edges by type and direction, hides candidates, and marks changed evidence stale", () => {
    const n = (id: string, admission: Node["admission"] = "admitted"): Node => ({ id, type: "finding", name: id, qualname: id, file_path: "missing-source", lines: [1, 1], summary: "claim", tags: [], extra: {}, source_hash: "sha256:bad", admission });
    const node = n("finding::a"), b = { ...n("module::b"), type: "module" }, c = { ...n("module::c"), type: "module" };
    const e = (src: string, tgt: string, admission: "admitted" | "candidate" = "admitted") => ({ type: "about", src, tgt, admission, confidence: admission === "candidate" ? 0.6 : 1, origin: "declared", extra: {} });
    const graph: Graph = { schema: "test", nodes: [node, b, c], edges: [e(node.id, b.id), e(b.id, node.id), e(node.id, c.id, "candidate")] };
    const result = nodeInspection(graph, node);
    expect(result.groups.map((g) => [g.type, g.direction, g.edges.length])).toEqual([["about", "incoming", 1], ["about", "outgoing", 1]]);
    expect(result.stale).toBe(true); expect(result).not.toHaveProperty("excerpt");
    expect(nodeInspection(graph, node, true).groups.find((g) => g.direction === "outgoing")!.edges).toHaveLength(2);
  });
});
describe("surface routes behind existing guards", () => {
  it("registers only GET and refuses other methods before SPA fallback", async () => {
    // The findings review (its own guard: the dev flag) shares the prefix; the inspection routes are GET only.
    expect(app.routes.filter((r) => r.path.startsWith("/api/surface/") && !r.path.startsWith("/api/surface/findings") && r.method !== "ALL").map((r) => r.method)).toEqual(["GET", "GET", "GET"]);
    for (const path of ["/api/surface/search", "/api/surface/node/module%3A%3Acomp", "/api/surface/integrity"]) {
      for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
        const res = await call(path, method); expect(res.status).toBe(405); expect(res.headers.get("allow")).toBe("GET");
      }
      expect((await call(path, "GET", "https://evil.example")).status).toBe(403);
    }
    expect((await app.request("/api/surface/integrity", { headers: { host: "127.0.0.1:5174" } })).status).toBe(403);
  });
  it("rejects malformed queries and missing songs/nodes", async () => {
    for (const path of ["/api/surface/search?candidates=2", "/api/surface/search?q=" + "x".repeat(1201), "/api/surface/node/" + "x".repeat(241), "/api/surface/node/module%3A%3Acomp?candidates=yes", "/api/surface/integrity?unknown=1"]) expect((await call(path)).status).toBe(422);
    expect((await call("/api/surface/search?song=missing")).status).toBe(404);
    expect((await call("/api/surface/node/missing")).status).toBe(404);
  });
  it("uses real retrieval receipts and a song overlay without writing or contacting providers", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No network allowed"));
    try {
      const empty = createSong("Glassbox overlay", { template: "psy" });
      const song = storeNewSong(Song.parse({ ...empty, id: `${empty.id}-overlay`, schemaVersion: 2, channels: empty.channels.map((channel) => channel.id !== "bass" ? channel : { ...channel, inserts: {
        nodes: [{ id: "comp", module: { id: "comp", version: moduleInfo("comp").version } }],
        edges: [{ id: "in-comp", kind: "audio", from: { node: "in", port: "out" }, to: { node: "comp", port: "in" } }, { id: "comp-out", kind: "audio", from: { node: "comp", port: "out" }, to: { node: "out", port: "in" } }],
      } }) }));
      const response = await call(`/api/surface/search?q=comp&song=${encodeURIComponent(song.id)}`);
      expect(response.status).toBe(200);
      const result = await response.json();
      expect(result.hits.length).toBeGreaterThan(0);
      expect(result.hits[0]).toMatchObject({ signals: { exact: expect.any(Number), text: expect.any(Number), graph: expect.any(Number) }, rank: expect.any(Number), admitted: true });
      expect(result.overlay).toMatchObject({ song: song.id, revision: song.revision });
      expect(result.overlay.nodes.length).toBeGreaterThan(0);
      expect(result.overlay.nodes.some((n: Node) => n.type === "track")).toBe(true);
      const instance = result.overlay.nodes.find((n: Node) => n.extra.instance === true);
      expect(instance).toBeDefined();
      expect((await call(`/api/surface/node/${encodeURIComponent(instance.id)}?song=${encodeURIComponent(song.id)}`)).status).toBe(200);
      expect(getSong(song.id)).toEqual(song); expect(fetch).not.toHaveBeenCalled();
    } finally { fetch.mockRestore(); }
  });
  it("returns source provenance and a hash-verified LABS excerpt", async () => {
    const response = await call("/api/surface/node/labs%3A%3A71"); expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.node).toMatchObject({ id: "labs::71", file_path: "LABS.md", source_hash: expect.stringMatching(/^sha256:/), lines: [expect.any(Number), expect.any(Number)] });
    expect(result.excerpt).toContain("## 71."); expect(result.stale).toBeUndefined();
    const comp = await (await call("/api/surface/node/module%3A%3Acomp")).json();
    expect(comp.groups.some((g: { type: string; direction: string }) => g.type === "has_param" && g.direction === "outgoing")).toBe(true);
    expect(comp.groups.flatMap((g: { edges: { edge: { admission: string } }[] }) => g.edges).every((e: { edge: { admission: string } }) => e.edge.admission === "admitted")).toBe(true);
  });
  it("lists integrity errors before warnings, preserving their subjects", async () => {
    const response = await call("/api/surface/integrity"); expect(response.status).toBe(200);
    const result = await response.json();
    const severities = result.issues.map((i: { severity: string }) => i.severity);
    expect(severities).toEqual([...severities].sort((a, b) => (a === "error" ? 0 : 1) - (b === "error" ? 0 : 1)));
    expect(result.issues.every((i: { subject: string }) => !!i.subject)).toBe(true);
  });
});
