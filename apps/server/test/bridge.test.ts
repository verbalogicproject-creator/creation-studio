// The agent bridge: off by default, a fixed list of verbs, one page at a time, a timeout, and an
// Origin/Host check. The hub is tested as pure logic with fake sockets; the routes with a fake
// upgradeWebSocket, so no server and no browser run.
import fs from "node:fs";
import { Hono } from "hono";
import type { UpgradeWebSocket, WSEvents } from "hono/ws";
import { describe, expect, it } from "vitest";
import { BridgeError, BridgeHub, bridgeRefusal, registerBridge, type BridgeSocket } from "../src/bridge.ts";
import { BRIDGE_VERBS, checkVerb } from "../src/bridge-verbs.ts";

/** A page that records what it was sent, and answers when asked to. */
function fakeSocket() {
  const sent: { id: string; verb: string; args: Record<string, unknown> }[] = [];
  const socket: BridgeSocket & { closed?: { code?: number } } = {
    send: (d) => void sent.push(JSON.parse(d)),
    close: (code) => void (socket.closed = { code }),
  };
  return { socket, sent };
}
const reply = (hub: BridgeHub, socket: BridgeSocket, id: string, body: object) => hub.receive(socket, JSON.stringify({ id, ...body }));

const LOCAL = { host: "127.0.0.1:5174" };
const json = (path: string, init: { body?: unknown; headers?: Record<string, string> } = {}) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...LOCAL, ...init.headers },
  body: JSON.stringify(init.body ?? {}),
  path,
});

/** A Hono app with the bridge registered (or not) and a fake WebSocket upgrade. */
function appWith(env: Record<string, string | undefined>, hub?: BridgeHub, tokenSet = false) {
  const app = new Hono();
  const factories: (() => WSEvents)[] = [];
  const upgrade = ((create: () => WSEvents) => {
    factories.push(create);
    return (c: { text: (t: string) => Response }) => c.text("upgraded");
  }) as unknown as UpgradeWebSocket;
  const registered = registerBridge(app, upgrade, { env, hub, tokenSet });
  return { app, registered, factories };
}
const get = (app: Hono, path: string, headers: Record<string, string> = LOCAL) => app.request(path, { headers });
const command = (app: Hono, body: unknown, headers?: Record<string, string>) => {
  const r = json("/api/dev/bridge/command", { body, headers });
  return app.request(r.path, { method: "POST", headers: r.headers, body: r.body });
};

describe("lock 1: the bridge is off unless STUDIO_DEV_BRIDGE=1", () => {
  it("registers nothing without the variable: every /api/dev/* answers 404 {enabled:false}, except status, which answers 200 {enabled:false}", async () => {
    for (const env of [{}, { STUDIO_DEV_BRIDGE: "" }, { STUDIO_DEV_BRIDGE: "0" }, { STUDIO_DEV_BRIDGE: "true" }]) {
      const { app, registered, factories } = appWith(env);
      expect(registered).toBeUndefined();
      expect(factories).toHaveLength(0); // no WebSocket route was made
      const status = await get(app, "/api/dev/bridge/status");
      expect(status.status).toBe(200);
      expect(await status.json()).toEqual({ enabled: false });
      for (const path of ["/api/dev/bridge", "/api/dev/bridge/observe"]) {
        const res = await get(app, path);
        expect(res.status).toBe(404);
        expect(((await res.json()) as { enabled: boolean }).enabled).toBe(false);
      }
      const post = await command(app, { verb: "transport.play" });
      expect(post.status).toBe(404);
    }
  });

  it("registers the routes when the variable is 1", async () => {
    const { app, registered, factories } = appWith({ STUDIO_DEV_BRIDGE: "1" });
    expect(registered).toBeInstanceOf(BridgeHub);
    expect(factories).toHaveLength(1);
    const status = await get(app, "/api/dev/bridge/status");
    expect(status.status).toBe(200);
    expect(await status.json()).toEqual({ enabled: true, connected: false });
  });
});

describe("the verb list", () => {
  it("is exactly this list (adding a verb is a deliberate edit)", () => {
    expect([...BRIDGE_VERBS]).toEqual([
      "transport.play", "transport.stop", "transport.seek", "transport.panic",
      "engine.stats", "engine.applied", "engine.observe", "listen.live",
      "song.get", "song.inspect", "song.apply", "song.undo", "song.redo",
      "ui.controls", "ui.surface", "ui.find", "ui.open", "ui.act",
    ]);
    expect(Object.isFrozen(BRIDGE_VERBS)).toBe(true);
  });

  it("has no verb that could spend money or reach beyond this device", () => {
    for (const verb of BRIDGE_VERBS) expect(verb).not.toMatch(/generat|judge|describ|embed|spend|pay|fetch|upload|export/i);
  });

  it("is the list the MCP tools use (they import it), and they carry source agent", () => {
    const mcp = fs.readFileSync(new URL("../../../packages/mcp/src/index.ts", import.meta.url), "utf8");
    expect(mcp).toContain('import { BRIDGE_VERBS } from "../../../apps/server/src/bridge-verbs.ts"');
    for (const tool of ["synth_live_status", "synth_live_command", "synth_live_observe"]) expect(mcp).toContain(tool);
    expect(mcp).toContain('source: "agent"');
  });

  it("refuses unknown verbs, including ones that look like spending and inherited property names", () => {
    for (const verb of ["generate_music", "song.generate", "judge_takes", "fetch", "eval", "toString", "__proto__", "constructor", "", 7, null, undefined]) {
      const r = checkVerb(verb, {});
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe("unknown-verb");
    }
  });

  it("checks arguments: types, ranges and extra keys", () => {
    expect(checkVerb("transport.seek", { beat: 8 }).ok).toBe(true);
    expect(checkVerb("transport.seek", { beat: -1 }).ok).toBe(false);
    expect(checkVerb("transport.seek", {}).ok).toBe(false);
    expect(checkVerb("transport.play", { url: "http://example.com" }).ok).toBe(false);
    expect(checkVerb("engine.observe", { ms: 50 }).ok).toBe(false);
    expect(checkVerb("engine.observe", { ms: 2001 }).ok).toBe(false);
    expect(checkVerb("engine.observe", { ms: 500 }).ok).toBe(true);
    expect(checkVerb("engine.applied", { key: "bass/inst", param: "cutoff" }).ok).toBe(true);
    expect(checkVerb("engine.applied", { key: "", param: "cutoff" }).ok).toBe(false);
    expect(checkVerb("engine.applied", { key: "bass/inst" }).ok).toBe(false);
    expect(checkVerb("engine.applied", { key: "bass/inst", param: "cutoff", value: 1 }).ok).toBe(false);
    expect(checkVerb("song.inspect", { from: 4, to: 2 }).ok).toBe(false);
    expect(checkVerb("song.inspect", { from: 0, to: 16 }).ok).toBe(true);
  });

  it("checks song.apply commands against the synth Command schema, which has no spending op", () => {
    const base = { baseRevision: 0, idempotencyKey: "agent-key-0001" };
    expect(checkVerb("song.apply", { ...base, commands: [{ op: "set", field: "tempo", value: [{ beat: 0, bpm: 150 }] }] }).ok).toBe(true);
    expect(checkVerb("song.apply", { ...base, commands: [{ op: "generate_music", prompt: "x" }] }).ok).toBe(false);
    expect(checkVerb("song.apply", { ...base, commands: [] }).ok).toBe(false);
    expect(checkVerb("song.apply", { ...base, commands: [{ op: "set", field: "tempo", value: [] }], source: "ui" }).ok).toBe(false);
  });
});

describe("the hub", () => {
  it("says so when no page is connected", async () => {
    const hub = new BridgeHub();
    await expect(hub.command("transport.play")).rejects.toMatchObject({ code: "no-page", message: expect.stringMatching(/Allow agent control/) });
  });

  it("refuses an unknown verb before it reaches any page", async () => {
    const hub = new BridgeHub();
    const page = fakeSocket();
    hub.attach(page.socket);
    await expect(hub.command("generate_music", { prompt: "x" })).rejects.toMatchObject({ code: "unknown-verb" });
    await expect(hub.command("transport.seek", { beat: "soon" })).rejects.toMatchObject({ code: "bad-args" });
    expect(page.sent).toHaveLength(0);
  });

  it("forwards a verb and returns the page's reply, matched by id", async () => {
    const hub = new BridgeHub({ newId: (() => { let n = 0; return () => `id${++n}`; })() });
    const page = fakeSocket();
    hub.attach(page.socket);
    const first = hub.command("transport.seek", { beat: 8 });
    const second = hub.command("song.get");
    expect(page.sent.map((m) => [m.id, m.verb, m.args])).toEqual([["id1", "transport.seek", { beat: 8 }], ["id2", "song.get", {}]]);
    reply(hub, page.socket, "id2", { ok: true, result: { revision: 3 } });
    reply(hub, page.socket, "id1", { ok: true, result: { beat: 8 } });
    expect(await first).toEqual({ beat: 8 });
    expect(await second).toEqual({ revision: 3 });
  });

  it("turns a page refusal into an error with the page's words", async () => {
    const hub = new BridgeHub();
    const page = fakeSocket();
    hub.attach(page.socket);
    const p = hub.command("song.undo");
    reply(hub, page.socket, page.sent[0]!.id, { ok: false, error: "Nothing to undo." });
    await expect(p).rejects.toMatchObject({ code: "page-error", message: "Nothing to undo." });
  });

  it("times out when the page does not answer", async () => {
    const hub = new BridgeHub({ timeoutMs: 25 });
    hub.attach(fakeSocket().socket);
    const started = Date.now();
    await expect(hub.command("engine.stats")).rejects.toMatchObject({ code: "timeout", message: expect.stringMatching(/did not answer/) });
    expect(Date.now() - started).toBeGreaterThanOrEqual(20);
  });

  it("keeps one page: the newest wins, the old one is closed and its waiting command fails", async () => {
    const hub = new BridgeHub();
    const oldPage = fakeSocket();
    const newPage = fakeSocket();
    hub.attach(oldPage.socket);
    const waiting = hub.command("engine.stats");
    hub.attach(newPage.socket);
    expect(oldPage.socket.closed?.code).toBe(4001);
    await expect(waiting).rejects.toMatchObject({ code: "replaced" });

    // Commands now go to the new page only, and a late reply from the old one is ignored.
    const p = hub.command("transport.stop");
    expect(oldPage.sent).toHaveLength(1);
    expect(newPage.sent).toHaveLength(1);
    reply(hub, oldPage.socket, newPage.sent[0]!.id, { ok: true, result: "forged by the old page" });
    reply(hub, newPage.socket, newPage.sent[0]!.id, { ok: true, result: "from the new page" });
    expect(await p).toBe("from the new page");
  });

  it("fails waiting commands at once when the page leaves, and reports not connected", async () => {
    const hub = new BridgeHub();
    const page = fakeSocket();
    hub.attach(page.socket);
    expect(hub.connected).toBe(true);
    const p = hub.command("engine.stats");
    hub.detach(page.socket);
    await expect(p).rejects.toMatchObject({ code: "page-left" });
    expect(hub.connected).toBe(false);
  });

  it("ignores junk from the page: bad JSON, unknown ids, non-objects", async () => {
    const hub = new BridgeHub({ timeoutMs: 30 });
    const page = fakeSocket();
    hub.attach(page.socket);
    const p = hub.command("engine.stats");
    hub.receive(page.socket, "not json");
    hub.receive(page.socket, "42");
    hub.receive(page.socket, JSON.stringify({ id: "unknown", ok: true, result: 1 }));
    hub.receive(page.socket, JSON.stringify({ ok: true, result: 1 }));
    await expect(p).rejects.toBeInstanceOf(BridgeError);
  });
});

describe("lock 2: the routes", () => {
  it("answers 503 when no page is connected, 422 for an unknown verb, 504 on timeout", async () => {
    const hub = new BridgeHub({ timeoutMs: 25 });
    const { app } = appWith({ STUDIO_DEV_BRIDGE: "1" }, hub);

    const none = await command(app, { verb: "transport.play" });
    expect(none.status).toBe(503);
    expect(await none.json()).toMatchObject({ ok: false, code: "no-page" });

    hub.attach(fakeSocket().socket);
    const unknown = await command(app, { verb: "generate_music", args: { prompt: "x" } });
    expect(unknown.status).toBe(422);
    expect(await unknown.json()).toMatchObject({ ok: false, code: "unknown-verb" });

    const slow = await command(app, { verb: "engine.stats" });
    expect(slow.status).toBe(504);
    expect(await slow.json()).toMatchObject({ ok: false, code: "timeout" });

    const bad = await app.request("/api/dev/bridge/command", { method: "POST", headers: { ...LOCAL, "content-type": "application/json" }, body: "not json" });
    expect(bad.status).toBe(422);
  });

  it("carries a command to the connected page and its answer back", async () => {
    const hub = new BridgeHub();
    const { app, factories } = appWith({ STUDIO_DEV_BRIDGE: "1" }, hub);
    // The WebSocket events, driven by hand the way @hono/node-ws drives them.
    const events = factories[0]!();
    const sent: string[] = [];
    const ws = { send: (d: string) => void sent.push(d), close: () => undefined } as never;
    events.onOpen!(new Event("open"), ws);
    expect(await (await get(app, "/api/dev/bridge/status")).json()).toEqual({ enabled: true, connected: true });

    const pending = command(app, { verb: "transport.seek", args: { beat: 4 } });
    await new Promise((r) => setTimeout(r, 5));
    const request = JSON.parse(sent[0]!) as { id: string; verb: string; args: unknown };
    expect(request).toMatchObject({ verb: "transport.seek", args: { beat: 4 } });
    events.onMessage!(new MessageEvent("message", { data: JSON.stringify({ id: request.id, ok: true, result: { beat: 4 } }) }), ws);
    const res = await pending;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, result: { beat: 4 } });

    events.onClose!(new Event("close") as never, ws);
    expect(await (await get(app, "/api/dev/bridge/status")).json()).toEqual({ enabled: true, connected: false });
  });

  it("refuses a request from another site or a rebinding host with 403", async () => {
    const { app } = appWith({ STUDIO_DEV_BRIDGE: "1" });
    const cross = await command(app, { verb: "transport.play" }, { origin: "https://evil.example" });
    expect(cross.status).toBe(403);
    const rebind = await get(app, "/api/dev/bridge/status", { host: "evil.example:5174" });
    expect(rebind.status).toBe(403);
    const ws = await get(app, "/api/dev/bridge", { host: "127.0.0.1:5174", origin: "https://evil.example" });
    expect(ws.status).toBe(403);
    // The page itself (same origin) and a plain client (no Origin) are fine.
    expect((await get(app, "/api/dev/bridge/status", { host: "127.0.0.1:5174", origin: "http://127.0.0.1:5174" })).status).toBe(200);
    expect((await get(app, "/api/dev/bridge/status")).status).toBe(200);
  });

  it("checks Origin and Host the same way in the pure function", () => {
    expect(bridgeRefusal("127.0.0.1:5174", undefined, false)).toBeUndefined();
    expect(bridgeRefusal("localhost:5175", "http://localhost:5175", false)).toBeUndefined();
    expect(bridgeRefusal("[::1]:5174", "http://[::1]:5174", false)).toBeUndefined();
    expect(bridgeRefusal("127.0.0.1:5174", "http://localhost:5174", false)).toBeDefined();
    expect(bridgeRefusal("127.0.0.1:5174", "null", false)).toBeDefined();
    expect(bridgeRefusal("127.0.0.1:5174", "garbage", false)).toBeDefined();
    expect(bridgeRefusal("studio.example.com", undefined, false)).toBeDefined();
    expect(bridgeRefusal("studio.example.com", "https://studio.example.com", true)).toBeUndefined();
    expect(bridgeRefusal(undefined, undefined, false)).toBeDefined();
  });
});
