// The findings routes on a throwaway copy of the repo files they read: GET shape and staleness, the dev-flag lock, atomic ordered writes.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeFindingsRoutes, WRITE_OFF } from "../src/findings.ts";

const rel = "packages/synth/src/node/surface/findings.json";
let root: string;
const finding = (id: string, over: Record<string, unknown> = {}) => ({
  id, section: "9", claim: `Claim ${id}`, status: "DIRECTIONAL", verified_here: false,
  evidence: { source: "LABS.md#9", lines: [3, 3], quote: "the cited words" }, about: ["module::acid"], admission: "candidate", ...over,
});
const labs = ["one", "two", "the cited words are here", "four", "five"].join("\n");
const write = (items: unknown[]) => fs.writeFileSync(path.join(root, rel), `${JSON.stringify(items, null, 2)}\n`);
const post = (app: ReturnType<typeof makeFindingsRoutes>, id: string, body: unknown) => app.request(`/${id}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "findings-"));
  fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(root, "LABS.md"), labs);
  write([finding("b-first"), finding("a-second", { admission: "admitted" }), finding("c-stale", { evidence: { source: "LABS.md#9", lines: [2, 2], quote: "the cited words" } })]);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("GET /api/surface/findings", () => {
  it("lists every finding with its admission and the lines around the cited range", async () => {
    const res = await makeFindingsRoutes({ root, env: () => ({}) }).request("/");
    const body = await res.json() as { writable: boolean; reason: string; findings: { id: string; admission: string; stale: boolean; excerpt: [number, string][] }[] };
    expect(res.status).toBe(200);
    expect(body.findings.map((f) => f.id)).toEqual(["b-first", "a-second", "c-stale"]);
    expect(body.findings[0]).toMatchObject({ admission: "candidate", stale: false });
    expect(body.findings[0]!.excerpt.map(([n]) => n)).toEqual([1, 2, 3, 4, 5]);
    expect(body.findings[0]!.excerpt[2]).toEqual([3, "the cited words are here"]);
    expect(body.writable).toBe(false); expect(body.reason).toBe(WRITE_OFF);
  });
  it("marks a finding stale when its quote or recorded hash no longer matches", async () => {
    const app = makeFindingsRoutes({ root, env: () => ({}) });
    const stale = (await (await app.request("/")).json() as { findings: { id: string; stale: boolean }[] }).findings;
    expect(stale.find((f) => f.id === "c-stale")!.stale).toBe(true);
    fs.writeFileSync(path.join(root, "packages/synth/surface-graph.json"), JSON.stringify({ nodes: [{ id: "finding::b-first", type: "finding", source_hash: "sha256:old" }] }));
    const after = (await (await app.request("/")).json() as { findings: { id: string; stale: boolean; inGraph: boolean }[] }).findings;
    expect(after[0]).toMatchObject({ id: "b-first", stale: true, inGraph: true });
  });
});

describe("POST /api/surface/findings/:id", () => {
  it("is refused without the dev flag and leaves the file alone", async () => {
    const before = fs.readFileSync(path.join(root, rel), "utf8");
    const res = await post(makeFindingsRoutes({ root, env: () => ({}) }), "b-first", { admission: "admitted" });
    expect(res.status).toBe(403); expect((await res.json() as { error: string }).error).toBe(WRITE_OFF);
    expect(fs.readFileSync(path.join(root, rel), "utf8")).toBe(before);
  });
  it("writes admission, status and checked-here, keeps the order and the file format, and says to regenerate", async () => {
    const app = makeFindingsRoutes({ root, env: () => ({ STUDIO_DEV_BRIDGE: "1" }) });
    const res = await post(app, "b-first", { admission: "admitted", status: "ESTABLISHED", verified_here: true });
    expect(res.status).toBe(200);
    expect((await res.json() as { regenerate: string }).regenerate).toContain("UPDATE_SURFACE_GRAPH=1");
    const text = fs.readFileSync(path.join(root, rel), "utf8"), items = JSON.parse(text) as { id: string; admission: string; status: string; verified_here: boolean }[];
    expect(items.map((f) => f.id)).toEqual(["b-first", "a-second", "c-stale"]);
    expect(items[0]).toMatchObject({ admission: "admitted", status: "ESTABLISHED", verified_here: true });
    expect(text).toBe(`${JSON.stringify(items, null, 2)}\n`);
    expect(fs.readdirSync(path.dirname(path.join(root, rel))).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });
  it("refuses to admit a stale excerpt (422, file untouched) but still lets a stale finding be rejected", async () => {
    const app = makeFindingsRoutes({ root, env: () => ({ STUDIO_DEV_BRIDGE: "1" }) });
    const before = fs.readFileSync(path.join(root, rel), "utf8");
    const res = await post(app, "c-stale", { admission: "admitted" });
    expect(res.status).toBe(422); expect((await res.json() as { error: string }).error).toContain("no longer matches");
    expect(fs.readFileSync(path.join(root, rel), "utf8")).toBe(before);
    expect((await post(app, "c-stale", { admission: "rejected" })).status).toBe(200);
  });
  it("takes a lock for the write: a held lock waits or refuses, and a stale lock is cleared; no temp or lock file is left", async () => {
    const app = makeFindingsRoutes({ root, env: () => ({ STUDIO_DEV_BRIDGE: "1" }) }), lock = `${path.join(root, rel)}.lock`;
    fs.writeFileSync(lock, ""); fs.utimesSync(lock, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000)); // a crashed writer's lock
    expect((await post(app, "b-first", { admission: "admitted" })).status).toBe(200);
    expect(fs.readdirSync(path.dirname(path.join(root, rel))).filter((n) => n.endsWith(".tmp") || n.endsWith(".lock"))).toEqual([]);
    const both = await Promise.all([post(app, "b-first", { admission: "rejected" }), post(app, "a-second", { admission: "rejected" })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    const items = JSON.parse(fs.readFileSync(path.join(root, rel), "utf8")) as { id: string; admission: string }[];
    expect(items.filter((f) => f.id !== "c-stale").map((f) => f.admission)).toEqual(["rejected", "rejected"]);
  });
  it("never edits a claim or a quote, and refuses unknown ids and fields", async () => {
    const app = makeFindingsRoutes({ root, env: () => ({ STUDIO_DEV_BRIDGE: "1" }) });
    const before = fs.readFileSync(path.join(root, rel), "utf8");
    for (const body of [{ admission: "admitted", claim: "new" }, { admission: "admitted", evidence: { quote: "x" } }, { admission: "quarantined" }, {}]) expect((await post(app, "b-first", body)).status).toBe(422);
    expect((await post(app, "nope", { admission: "admitted" })).status).toBe(404);
    expect(fs.readFileSync(path.join(root, rel), "utf8")).toBe(before);
    await post(app, "b-first", { admission: "rejected" });
    const item = (JSON.parse(fs.readFileSync(path.join(root, rel), "utf8")) as ReturnType<typeof finding>[])[0]!;
    expect(item.claim).toBe("Claim b-first"); expect(item.evidence.quote).toBe("the cited words");
  });
});

describe("in the real app", () => {
  it("answers GET and refuses a write without the dev flag; the agent bridge has no verb for it", async () => {
    const { app } = await import("../src/app.ts");
    const { checkVerb } = await import("@creation-studio/synth/bridge");
    const LOCAL = { host: "127.0.0.1:5174" };
    const device = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
    expect((await app.request("/api/surface/findings", { headers: LOCAL }, device)).status).toBe(200);
    expect((await app.request("/api/surface/findings/x", { method: "POST", body: "{}", headers: LOCAL }, device)).status).toBe(process.env.STUDIO_DEV_BRIDGE === "1" ? 422 : 403);
    expect((await app.request("/api/surface/findings", { headers: { ...LOCAL, origin: "http://evil.example" } }, device)).status).toBe(403);
    expect(checkVerb("surface.findings", { id: "x", admission: "admitted" }).ok).toBe(false);
  });
});
