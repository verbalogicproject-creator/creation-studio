import { Command } from "commander";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { idleBroker, type GpuBroker, type GpuJob } from "@creation-studio/gpu";
import { createGpuRoutes, gpuBroker, setGpuBroker } from "../src/gpu.ts";
import { registerGpuTools, gpuRequest } from "../../../packages/cli/src/gpu-tools.ts";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

const post = (routes: Hono, route: string, body: unknown = {}) => routes.request(route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
function fake(): GpuBroker {
  let paused = false;
  const base = idleBroker();
  return { ...base, pause: vi.fn((on) => { paused = on; }), unload: vi.fn(async () => {}), cancel: vi.fn(base.cancel), status: () => ({ ...base.status(), paused }) };
}
describe("GPU routes", () => {
  it("uses a single injectable broker and read-only GETs", async () => {
    const broker = fake(); setGpuBroker(broker);
    expect(gpuBroker()).toBe(broker); expect(gpuBroker()).toBe(broker);
    const routes = createGpuRoutes(() => broker), job = broker.submit({ task: "stems", src: "fixture.wav" });
    expect(await (await routes.request("/status")).json()).toMatchObject({ loaded: null, paused: false });
    expect(await (await routes.request(`/jobs/${job.id}`)).json()).toMatchObject({ id: job.id });
    expect((await routes.request("/jobs/missing")).status).toBe(404);
    for (const path of ["/pause", "/release", `/jobs/${job.id}/cancel`]) expect((await routes.request(path)).status).toBe(404);
    expect(broker.pause).not.toHaveBeenCalled(); expect(broker.unload).not.toHaveBeenCalled(); expect(broker.cancel).not.toHaveBeenCalled();
  });
  it("pauses, resumes, unloads and cancels only with POST", async () => {
    const broker = fake(), routes = createGpuRoutes(() => broker), job = broker.submit({ task: "stems", src: "fixture.wav" });
    expect((await post(routes, "/pause", { on: "yes" })).status).toBe(422);
    expect(await (await post(routes, "/pause", { on: true })).json()).toMatchObject({ paused: true });
    expect(await (await post(routes, "/pause", { on: false })).json()).toMatchObject({ paused: false });
    expect((await post(routes, "/release")).status).toBe(200); expect(broker.unload).toHaveBeenCalledOnce();
    expect((await post(routes, `/jobs/${job.id}/cancel`)).status).toBe(200);
    expect((await post(routes, "/jobs/missing/cancel")).status).toBe(404);
  });
  it("streams onJob changes in order and unsubscribes on disconnect", async () => {
    const base = fake(); let listener!: (job: GpuJob) => void;
    const off = vi.fn(), broker = { ...base, onJob: (on: (job: GpuJob) => void) => { listener = on; return off; } };
    const response = await createGpuRoutes(() => broker).request("/events");
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const reader = response.body!.getReader();
    const job = broker.submit({ task: "stems", src: "fixture.wav" });
    job.status = "running"; listener(job); job.status = "done"; listener(job);
    const first = new TextDecoder().decode((await reader.read()).value);
    const second = new TextDecoder().decode((await reader.read()).value);
    expect(first).toContain('"status":"running"'); expect(second).toContain('"status":"done"');
    await reader.cancel(); expect(off).toHaveBeenCalledOnce();
  });
  it("keeps the new API behind the app's existing origin/host guard", async () => {
    const { app } = await import("../src/app.ts");
    const response = await app.request("http://127.0.0.1:5174/api/gpu/status", { headers: { Origin: "https://foreign.example" } }, { incoming: { socket: { remoteAddress: "127.0.0.1" } } });
    expect(response.status).toBe(403);
  });
});

describe("CLI GPU HTTP adapters", () => {
  it("registers all verbs and waits for saved stem ids", async () => {
    const out = vi.fn(), request = vi.fn(async (route: string, _body?: unknown): Promise<unknown> => {
      if (route === "/api/gpu/stems") return { job: "one", status: "queued", stems: {} };
      if (route === "/api/gpu/stems/one") return { status: "done", stems: { drums: { id: "drum", provider: "demucs" } } };
      if (route === "/api/groove") return { notes: [{ pitch: 36, beat: 0, velocity: 1 }] };
      return fake().status();
    });
    const program = new Command(); registerGpuTools(program, out, request);
    for (const verb of ["status", "pause", "resume", "release"]) await program.parseAsync(["gpu", verb], { from: "user" });
    expect(request).toHaveBeenCalledWith("/api/gpu/status", undefined);
    expect(request).toHaveBeenCalledWith("/api/gpu/pause", { on: true }); expect(request).toHaveBeenCalledWith("/api/gpu/pause", { on: false });
    await program.parseAsync(["stems", "parent", "--two", "vocals"], { from: "user" });
    expect(out).toHaveBeenLastCalledWith("drums: drum", expect.objectContaining({ status: "done" }));
    await program.parseAsync(["groove", "parent", "--part", "drums", "--bpm", "145"], { from: "user" });
    expect(request).toHaveBeenCalledWith("/api/groove", { asset: "parent", part: "drums", bpm: 145 });
    await expect(program.parseAsync(["stems", "parent", "--two", "bass"], { from: "user" })).rejects.toThrow("--two must be vocals");
  });
  it("reports cancelled jobs and HTTP errors, and uses the studio token without network", async () => {
    const program = new Command(); registerGpuTools(program, vi.fn(), async () => ({ status: "cancelled", stems: {} }));
    await expect(program.parseAsync(["stems", "parent"], { from: "user" })).rejects.toThrow("cancelled");
    vi.stubEnv("STUDIO_PORT", "5198"); vi.stubEnv("STUDIO_TOKEN", "test-token");
    const fetch = vi.fn(async () => new Response('{"error":"Choose an audio asset."}', { status: 415 })); vi.stubGlobal("fetch", fetch);
    try {
      await expect(gpuRequest("/api/gpu/stems", { asset: "parent" })).rejects.toThrow("Choose an audio asset");
      expect(fetch).toHaveBeenCalledWith("http://127.0.0.1:5198/api/gpu/stems", expect.objectContaining({ method: "POST", headers: expect.objectContaining({ authorization: "Bearer test-token" }) }));
    } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });
});

it("MCP's free tools wait for stem references, capture notes and report failures through LIVE_URL without network", async () => {
  const registrations = vi.spyOn(McpServer.prototype, "registerTool");
  const connect = vi.spyOn(McpServer.prototype, "connect").mockResolvedValue(undefined);
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/api/gpu/stems")) return new Response(JSON.stringify({ job: "mcp-fixture", status: "queued", stems: {} }));
    if (url.endsWith("/api/gpu/stems/mcp-fixture")) return new Response(JSON.stringify({ status: "done", stems: { drums: { id: "drum", provider: "demucs" } } }));
    const body = JSON.parse(String(init?.body));
    return body.asset === "missing" ? new Response('{"error":"There is no such asset."}', { status: 404 }) : new Response('{"notes":[{"pitch":36,"beat":0,"velocity":1}]}');
  });
  vi.stubGlobal("fetch", fetch);
  try {
    await import("../../../packages/mcp/src/index.ts");
    type Reply = { content: { text: string }[]; isError?: boolean };
    const stems = registrations.mock.calls.find(([name]) => name === "split_stems")!;
    const groove = registrations.mock.calls.find(([name]) => name === "groove_capture")!;
    expect(stems[1].description).toContain("Free ($0)"); expect(groove[1].description).toContain("Free ($0)");
    const split = stems[2] as (input: { asset: string; two?: "vocals" }) => Promise<Reply>;
    const capture = groove[2] as (input: { asset: string; part: "drums" | "bass"; bpm: number }) => Promise<Reply>;
    const result = await split({ asset: "parent", two: "vocals" });
    expect(JSON.parse(result.content[0].text)).toMatchObject({ status: "done", stems: { drums: { id: "drum" } } });
    expect(result.isError).toBeUndefined();
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/api\/gpu\/stems$/), expect.objectContaining({ method: "POST", body: JSON.stringify({ asset: "parent", two: "vocals" }) }));
    const captured = await capture({ asset: "parent", part: "drums", bpm: 145 });
    expect(JSON.parse(captured.content[0].text)).toMatchObject({ notes: [{ pitch: 36 }] });
    expect((await capture({ asset: "missing", part: "bass", bpm: 145 })).isError).toBe(true);
  } finally { vi.unstubAllGlobals(); registrations.mockRestore(); connect.mockRestore(); }
});
