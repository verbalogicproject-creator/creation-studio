import { afterAll, describe, expect, it, vi } from "vitest";
import { Song } from "@creation-studio/synth";
import { closeCanvasCompiler, CanvasCompileError } from "@creation-studio/synth/node";
import { createCanvasRoutes } from "../src/canvas.ts";

const address = { owner: { kind: "channel" as const, id: "lead" }, patch: "inserts" as const, node: "cc1" };
const song = Song.parse({ schemaVersion: 2, id: "route-canvas", title: "Canvas", created: "x", updated: "x", channels: [{ id: "lead", name: "Lead", kind: "audio", inserts: { nodes: [{ id: "cc1", module: { id: "chaincanvas", version: "0.1.0" }, state: { data: {} } }], edges: [{ id: "i", kind: "audio", from: { node: "in", port: "out" }, to: { node: "cc1", port: "in" } }, { id: "o", kind: "audio", from: { node: "cc1", port: "out" }, to: { node: "out", port: "in" } }] } }] });
const post = (routes: ReturnType<typeof createCanvasRoutes>, body: unknown) => routes.request("/compile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
afterAll(() => closeCanvasCompiler());

describe("canvas cached module routes", () => {
  it("POST compiles only a tight loop; GET serves its published files without compiling", async () => {
    const loopSong = structuredClone(song);
    loopSong.channels[0]!.inserts.nodes[0]!.state.data = { graph: { nodes: [{ id: "x", module: { id: "utility", version: "0.1.0" }, state: { params: {} } }], edges: [
      { id: "i", kind: "audio", from: { node: "in", port: "out" }, to: { node: "x", port: "in" } },
      { id: "o", kind: "audio", from: { node: "x", port: "out" }, to: { node: "out", port: "in" } },
      { id: "f", kind: "audio", from: { node: "x", port: "out" }, to: { node: "x", port: "in" }, delaySamples: 1, gain: 0.5 },
    ] } };
    const routes = createCanvasRoutes(), response = await post(routes, { song: loopSong, address });
    expect(response.status).toBe(200);
    const batch = await response.json() as { loops: { hash: string; facts: { latency: number; params: { name: string }[] } }[]; errors: unknown[] };
    expect(batch.errors).toEqual([]); expect(batch.loops).toHaveLength(1);
    const result = batch.loops[0]!;
    expect(result.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(result.facts.params.map((p) => p.name)).toEqual(expect.arrayContaining(["mix", "out_gain", "solo", "tap", "macro8"]));
    const compiler = vi.fn(async () => { throw new Error("GET must not compile"); }), reads = createCanvasRoutes(compiler);
    const manifest = await reads.request(`/${result.hash}/module`);
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get("Cache-Control")).toContain("immutable");
    const wasm = await reads.request(`/${result.hash}/module/program.wasm`);
    expect(wasm.headers.get("Content-Type")).toBe("application/wasm");
    expect(await WebAssembly.compile(await wasm.arrayBuffer())).toBeInstanceOf(WebAssembly.Module);
    const desc = await (await reads.request(`/${result.hash}/module/descriptor.json`)).json() as { sharedModule: string; latency: number };
    expect(desc.sharedModule).toBe("program.wasm");
    expect(desc.latency).toBe(result.facts.latency);
    expect((await reads.request(`/${result.hash}/module/dsp-meta.json`)).status).toBe(200);
    expect((await reads.request(`/${result.hash}/module/program.dsp`)).headers.get("Content-Type")).toContain("text/plain");
    expect(compiler).not.toHaveBeenCalled();
  });
  it("does not compile an empty or ordinary canvas", async () => {
    const response = await post(createCanvasRoutes(), { song, address });
    expect(await response.json()).toEqual({ loops: [], warnings: [], errors: [] });
  });
  it("refuses malformed POST bodies, wrong addresses and unknown cache files", async () => {
    const compiler = vi.fn(async () => { throw new CanvasCompileError("That address does not name a Chain Canvas."); }), routes = createCanvasRoutes(compiler);
    expect((await post(routes, { song })).status).toBe(422);
    expect((await routes.request("/compile", { method: "POST", body: "{" })).status).toBe(422);
    expect(compiler).not.toHaveBeenCalled();
    const wrong = await post(routes, { song, address: { ...address, node: "gone" } });
    expect(wrong.status).toBe(422);
    expect(await wrong.json()).toEqual({ error: "That address does not name a Chain Canvas." });
    expect((await routes.request("/compile")).status).toBe(404);
    expect((await routes.request(`/${"f".repeat(64)}/module`)).status).toBe(404);
    expect((await routes.request("/invalid/module/program.wasm")).status).toBe(404);
    expect((await routes.request(`/${"f".repeat(64)}/module/not-a-file`)).status).toBe(404);
  });
});
