import { beforeEach, describe, expect, it, vi } from "vitest";
const local = vi.hoisted(() => ({ health: vi.fn(), chat: vi.fn(), cloud: vi.fn() }));
vi.mock("@creation-studio/core", async (actual) => ({ ...await actual<typeof import("@creation-studio/core")>(), localHealth: local.health, localChat: local.chat, cloudChat: local.cloud }));
const { app } = await import("../src/app.ts");
const { budget } = await import("@creation-studio/core");
const { createSong, getSong, applyToSong } = await import("@creation-studio/synth/node");
const DEVICE = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
const call = (path: string, body?: unknown, origin?: string) => app.request(path, { method: body === undefined ? "GET" : "POST", headers: { host: "127.0.0.1:5174", ...(origin ? { origin } : {}), "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, DEVICE);
beforeEach(() => {
  budget.dailyUsd = 5; vi.clearAllMocks(); local.health.mockResolvedValue({ state: "off", reason: "Model is down", start: "serve-qwen.sh iq4" });
  local.chat.mockResolvedValue({ content: JSON.stringify({ commands: [{ op: "add_bus", bus: { id: "space-new", name: "Space", kind: "return" } }], explanation: "Add Space." }) });
});
describe("local and Copilot routes behind the real app guards", () => {
  it("routes provider cloud to Claude, keeps local the default, and refuses an unknown provider", async () => {
    const song = createSong("Provider", { template: "psy" });
    local.cloud.mockResolvedValue({ content: JSON.stringify({ commands: [{ op: "add_bus", bus: { id: "space-new", name: "Space", kind: "return" } }], explanation: "Add Space." }) });
    expect((await call(`/api/songs/${song.id}/copilot`, { request: "Add a Space return", baseRevision: song.revision, provider: "cloud" })).status).toBe(422); // no confirmed price: nothing is asked
    expect(local.cloud).not.toHaveBeenCalled();
    const priced = await (await call(`/api/songs/${song.id}/copilot/estimate`, { request: "Add a Space return", baseRevision: song.revision })).json() as { spends: boolean; usd: number };
    expect(priced.spends).toBe(true); expect(priced.usd).toBeGreaterThan(0); expect(local.cloud).not.toHaveBeenCalled();
    expect((await call(`/api/songs/${song.id}/copilot`, { request: "Add a Space return", baseRevision: song.revision, provider: "cloud", confirmUsd: priced.usd / 2 })).status).toBe(409); // a price below the real one
    expect(local.cloud).not.toHaveBeenCalled();
    expect((await call(`/api/songs/${song.id}/copilot`, { request: "Add a Space return", baseRevision: song.revision, provider: "cloud", confirmUsd: priced.usd })).status).toBe(200);
    expect(local.cloud).toHaveBeenCalledTimes(1); expect(local.chat).not.toHaveBeenCalled();
    expect((await call(`/api/songs/${song.id}/copilot`, { request: "Add a Space return", baseRevision: song.revision })).status).toBe(200);
    expect(local.chat).toHaveBeenCalledTimes(1); expect(local.cloud).toHaveBeenCalledTimes(1);
    expect((await call(`/api/songs/${song.id}/copilot`, { request: "Add", baseRevision: song.revision, provider: "gpt" })).status).toBe(422);
  });
  it("health is free and down remains a readable JSON response", async () => {
    const res = await call("/api/local/health"); expect(res.status).toBe(200); expect(await res.json()).toMatchObject({ state: "off", start: "serve-qwen.sh iq4" }); expect(local.chat).not.toHaveBeenCalled();
  });
  it("forwards validated chat JSON; transport failures answer 503", async () => {
    const input = { messages: [{ role: "user", content: "hi" }], maxTokens: 10, temperature: 0.1 };
    expect((await call("/api/local/chat", input)).status).toBe(200); expect(local.chat).toHaveBeenCalledWith(input);
    local.chat.mockRejectedValue(new Error("Local model is down; start serve-qwen.sh iq4"));
    const res = await call("/api/local/chat", input); expect(res.status).toBe(503); expect(await res.json()).toHaveProperty("error");
  });
  it("rejects hostile origins and malformed inputs before any model call", async () => {
    for (const path of ["/api/local/chat", "/api/songs/song/copilot"]) expect((await call(path, {}, "https://evil.example")).status).toBe(403);
    expect((await call("/api/local/health", undefined, "https://evil.example")).status).toBe(403);
    expect((await call("/api/local/chat", {})).status).toBe(422);
    expect((await call("/api/songs/song/copilot", { request: "hi" })).status).toBe(422);
    expect(local.chat).not.toHaveBeenCalled(); expect(local.health).not.toHaveBeenCalled();
    expect(app.routes.filter((r) => r.path === "/api/local/chat").map((r) => r.method)).toEqual(["POST"]);
  });
  it("proposes without writing, rejects stale revisions without calling the model", async () => {
    const song = createSong("Copilot", { template: "psy" });
    const result = await call(`/api/songs/${song.id}/copilot`, { request: "Add a Space return", baseRevision: song.revision });
    expect(result.status).toBe(200); expect(await result.json()).toMatchObject({ commands: [{ op: "add_bus" }], baseRevision: song.revision });
    expect(getSong(song.id)).toEqual(song);
    local.chat.mockClear();
    expect((await call(`/api/songs/${song.id}/copilot`, { request: "Add a return", baseRevision: 99 })).status).toBe(409); expect(local.chat).not.toHaveBeenCalled();
  });
  it("carries the original revision when an edit happens during inference", async () => {
    const song = createSong("Slow preview");
    const proposal = { commands: [{ op: "add_bus", bus: { id: "space-new", name: "Space", kind: "return" } }], explanation: "Add Space." };
    local.chat.mockImplementationOnce(async () => {
      await applyToSong(song.id, { baseRevision: song.revision, idempotencyKey: "concurrent-edit", commands: [{ op: "set", field: "title", value: "Changed" }] });
      return { content: JSON.stringify(proposal) };
    });
    const response = await call(`/api/songs/${song.id}/copilot`, { request: "Add a return", baseRevision: song.revision });
    expect(await response.json()).toMatchObject({ baseRevision: song.revision }); expect(getSong(song.id).revision).toBe(song.revision + 1);
  });
  it("answers missing songs and down models in words", async () => {
    expect((await call("/api/songs/missing/copilot", { request: "Filter", baseRevision: 0 })).status).toBe(404);
    const song = createSong("Down"); local.chat.mockRejectedValue(new Error("Local model is down; start serve-qwen.sh iq4"));
    const response = await call(`/api/songs/${song.id}/copilot`, { request: "Filter", baseRevision: 0 });
    expect(await response.json()).toMatchObject({ problem: expect.stringContaining("serve-qwen.sh iq4") }); expect(getSong(song.id).revision).toBe(0);
  });
});


describe("Copilot context schema", () => {
  it("accepts bounded optional context and rejects unknown keys at every object boundary", async () => {
    const { CopilotBody } = await import("../src/local.ts");
    const body = { request: "Filter", baseRevision: 0 };
    expect(CopilotBody.safeParse(body).success).toBe(true);
    expect(CopilotBody.safeParse({ ...body, context: { focusedWindow: "w:plugin", openWindows: Array(40).fill("w:mixer"), selection: Array(40).fill("x".repeat(240)) } }).success).toBe(true);
    for (const extra of [
      { unknown: true }, { context: { unknown: true } },
      { context: { focusedWindow: "x".repeat(241) } },
      { context: { openWindows: ["x".repeat(241)] } }, { context: { selection: ["x".repeat(241)] } },
      { context: { openWindows: Array(41).fill("w:mixer") } }, { context: { selection: Array(41).fill("w:mixer") } },
    ]) expect(CopilotBody.safeParse({ ...body, ...extra }).success).toBe(false);
  });
  it("accepts context on the route without modifying the song", async () => {
    const song = createSong("Context transport");
    const response = await call(`/api/songs/${song.id}/copilot`, { request: "Add Space", baseRevision: song.revision, context: { focusedWindow: "w:plugin", openWindows: ["w:mixer"] } });
    expect(response.status).toBe(200); expect(local.chat).toHaveBeenCalled(); expect(getSong(song.id)).toEqual(song);
  });
});
