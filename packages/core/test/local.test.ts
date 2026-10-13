import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
const localDir = vi.hoisted(async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  return process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "studio-local-test-"));
});
import fs from "node:fs";
afterAll(async () => fs.rmSync(await localDir, { recursive: true, force: true }));
import { database } from "../src/db.ts";
import { localChat, localHealth, setLocalGate } from "../src/local.ts";

const input = { messages: [{ role: "user" as const, content: "hello" }], maxTokens: 20, temperature: 0.1 };
afterEach(() => { setLocalGate(async () => () => {}); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });
describe("local provider (fake fetch only)", () => {
  it("reads health and uses the configured loopback URL", async () => {
    vi.stubEnv("STUDIO_LOCAL_LLM", "http://127.0.0.1:8090/");
    const fetch = vi.fn(async () => new Response('{"status":"ok"}'));
    vi.stubGlobal("fetch", fetch);
    expect(await localHealth()).toMatchObject({ state: "on", start: expect.stringContaining("serve-qwen.sh iq4") });
    expect(fetch).toHaveBeenCalledWith("http://127.0.0.1:8090/health", expect.objectContaining({ redirect: "error" }));
  });
  it("reports loading and connection failure in words", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"error":{"message":"Loading model"}}', { status: 503 })));
    expect(await localHealth()).toMatchObject({ state: "off", reason: "Loading model" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    expect(await localHealth()).toMatchObject({ state: "off", reason: expect.stringContaining("not running") });
    await expect(localChat(input)).rejects.toThrow("serve-qwen.sh iq4");
  });
  it("times out even if a fake fetch never settles, and aborts it", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(() => new Promise<Response>(() => {})); vi.stubGlobal("fetch", fetch);
    const pending = localHealth(); await vi.advanceTimersByTimeAsync(2000);
    expect(await pending).toMatchObject({ state: "off", reason: expect.stringContaining("too long") });
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    const chatting = expect(localChat(input)).rejects.toThrow("too long");
    await vi.advanceTimersByTimeAsync(90_000); await chatting;
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    expect(await localHealth()).toMatchObject({ state: "on" });
  });
  it("sends llama.cpp's exact JSON grammar format, reports busy, and records $0", async () => {
    let finish!: (response: Response) => void;
    const fetch = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; })); vi.stubGlobal("fetch", fetch);
    const schema = { type: "object", properties: { ok: { type: "boolean" } } };
    const pending = localChat({ ...input, schema });
    await Promise.resolve();
    expect(await localHealth()).toMatchObject({ state: "busy" });
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body).toMatchObject({ model: "local", response_format: { type: "json_schema", json_schema: { schema } }, max_tokens: 20, chat_template_kwargs: { enable_thinking: false } });
    finish(new Response(JSON.stringify({ model: "Qwen3.5-9B", choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }] })));
    expect(await pending).toMatchObject({ content: '{"ok":true}' });
    expect(database().prepare("SELECT model, usd, note FROM ledger ORDER BY id DESC LIMIT 1").get()).toMatchObject({ model: "local", usd: 0, note: expect.stringContaining("provider=local") });
  });
  it("rejects unfinished replies and never calls a remote or credentialed URL", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "{" }, finish_reason: "length" }] })));
    vi.stubGlobal("fetch", fetch);
    await expect(localChat(input)).rejects.toThrow("unfinished"); fetch.mockClear();
    for (const url of ["http://localhost:8080", "https://api.openai.com", "http://user:secret@localhost:8080"]) {
      vi.stubEnv("STUDIO_LOCAL_LLM", url); await expect(localChat(input)).rejects.toThrow("loopback");
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});

it("waits for the GPU gate, reports why, then releases Qwen after the response", async () => {
  let admit!: (release: () => void) => void;
  const release = vi.fn(); setLocalGate(() => new Promise((resolve) => { admit = resolve; }));
  const fetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] })));
  vi.stubGlobal("fetch", fetch);
  const answer = localChat(input);
  expect(await localHealth()).toMatchObject({ state: "busy", reason: expect.stringContaining("Waiting for the GPU") });
  expect(fetch).not.toHaveBeenCalled(); admit(release);
  expect(await answer).toMatchObject({ content: "ok" }); expect(release).toHaveBeenCalledOnce();
});

it("releases the gate on helper failure and recovers after an acquisition refusal", async () => {
  const release = vi.fn(); setLocalGate(async () => release);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
  await expect(localChat(input)).rejects.toThrow("refused"); expect(release).toHaveBeenCalledOnce();
  setLocalGate(async () => { throw new Error("GPU paused: resume loads first."); });
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  await expect(localChat(input)).rejects.toThrow("resume loads first"); expect(fetch).not.toHaveBeenCalled();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
  expect(await localHealth()).toMatchObject({ state: "on" });
});

it("accepts the IPv6 loopback literal", async () => {
  vi.stubEnv("STUDIO_LOCAL_LLM", "http://[::1]:8080");
  const fetch = vi.fn(async () => new Response("{}")); vi.stubGlobal("fetch", fetch);
  expect(await localHealth()).toMatchObject({ state: "on" });
  expect(fetch).toHaveBeenCalledWith("http://[::1]:8080/health", expect.any(Object));
});
