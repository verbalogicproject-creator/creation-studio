// The Origin and Host guard on the whole /api/* surface: a table of pure cases, the guard as
// middleware with and without a token, then the real Hono app (imported without a listener) with
// the spending handlers replaced by spies, to prove a hostile request is refused before any handler
// runs. Nothing here calls a cloud API.
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const startJob = vi.fn((_req: unknown, _fallback?: string) => "job-spy");
const realtimeFactory = vi.fn(() => ({}));
vi.mock("../src/jobs.ts", () => ({ startJob: (req: unknown, fallback?: string) => startJob(req, fallback), jobStream: () => undefined }));
vi.mock("../src/realtime.ts", () => ({ realtimeSocket: () => realtimeFactory() }));

const { app } = await import("../src/app.ts");
const { originGuard, originRefusal, parseAllowedOrigins } = await import("../src/origin-guard.ts");

// The device guard reads the socket address from the Node request; a test request has none, so give it one.
const THIS_DEVICE = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
const call = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) => app.request(path, init, THIS_DEVICE);

beforeEach(() => {
  startJob.mockClear();
  realtimeFactory.mockClear();
});

describe("originRefusal (pure)", () => {
  const dev = ["http://localhost:5175"];
  // [host, origin, tokenSet, allowedOrigins, refused?, why]
  const table: [string | undefined, string | undefined, boolean, string[], boolean, string][] = [
    ["127.0.0.1:5174", undefined, false, [], false, "curl, CLI, MCP: no Origin"],
    ["127.0.0.1:5174", "http://127.0.0.1:5174", false, [], false, "the built web app, same origin"],
    ["localhost:5174", "http://localhost:5174", false, [], false, "the built web app via localhost"],
    ["[::1]:5174", "http://[::1]:5174", false, [], false, "IPv6 loopback"],
    ["localhost:5175", "http://localhost:5175", false, [], false, "vite dev proxy that keeps Host (changeOrigin off)"],
    ["LOCALHOST:5174", "http://localhost:5174", false, [], false, "host names are case-insensitive"],
    ["127.0.0.1:5174", "https://evil.example", false, [], true, "cross-site page"],
    ["127.0.0.1:5174", "http://localhost:5174", false, [], true, "other name for the same machine is still another origin"],
    ["127.0.0.1:5174", "http://127.0.0.1:9999", false, [], true, "another port is another origin"],
    ["127.0.0.1:5174", "null", false, [], true, "Origin: null (sandboxed frame)"],
    ["127.0.0.1:5174", "", false, [], true, "empty Origin"],
    ["127.0.0.1:5174", "garbage", false, [], true, "unparseable Origin"],
    ["127.0.0.1:5174", "http://127.0.0.1:5174@evil.example", false, [], true, "userinfo trick"],
    ["evil.example:5174", undefined, false, [], true, "DNS rebinding: Host is not loopback"],
    ["evil.example:5174", "http://evil.example:5174", false, [], true, "DNS rebinding with a matching Origin"],
    ["localhost.evil.example", undefined, false, [], true, "a name that only starts with localhost"],
    [undefined, undefined, false, [], true, "no Host header"],
    ["", undefined, true, [], true, "empty Host header"],
    ["studio.example.com", undefined, true, [], false, "deployment with a token: any Host, no Origin"],
    ["studio.example.com", "https://studio.example.com", true, [], false, "deployment with a token: same origin"],
    ["studio.example.com", "https://evil.example", true, [], true, "deployment with a token: still no other sites"],
    ["127.0.0.1:5174", "http://localhost:5175", false, dev, false, "allow-listed dev origin, Host rewritten by the proxy"],
    ["127.0.0.1:5174", "http://localhost:5176", false, dev, true, "only the listed origin"],
    ["127.0.0.1:5174", "https://evil.example", false, dev, true, "the allow-list does not open the door to others"],
  ];
  it.each(table)("host %s origin %s token %s allowed %j -> refused %s (%s)", (host, origin, tokenSet, allowedOrigins, refused) => {
    const answer = originRefusal(host, origin, { tokenSet, allowedOrigins });
    if (refused) expect(answer).toBeTypeOf("string");
    else expect(answer).toBeUndefined();
  });

  it("reads STUDIO_ALLOWED_ORIGINS: empty by default, junk dropped, origins normalised", () => {
    expect(parseAllowedOrigins(undefined)).toEqual([]);
    expect(parseAllowedOrigins("")).toEqual([]);
    expect(parseAllowedOrigins(" http://localhost:5175/ , nonsense, ftp://x.example ,https://studio.example.com/app")).toEqual(["http://localhost:5175", "https://studio.example.com"]);
  });
});

describe("originGuard as middleware", () => {
  const build = (tokenSet: boolean) => {
    const seen = vi.fn();
    const guarded = new Hono();
    guarded.use("/api/*", originGuard({ tokenSet }));
    guarded.all("/api/thing", (c) => (seen(), c.json({ ok: true })));
    return { guarded, seen };
  };

  it("answers 403 with a plain message and never reaches the handler", async () => {
    const { guarded, seen } = build(false);
    const res = await guarded.request("/api/thing", { method: "POST", headers: { host: "127.0.0.1:5174", origin: "https://evil.example", "content-type": "text/plain" }, body: "{}" });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toMatch(/other sites/);
    expect(seen).not.toHaveBeenCalled();
  });

  it("with a token, a non-loopback Host is allowed (the token is the lock), a foreign Origin still is not", async () => {
    const { guarded, seen } = build(true);
    expect((await guarded.request("/api/thing", { headers: { host: "studio.example.com" } })).status).toBe(200);
    expect((await guarded.request("/api/thing", { headers: { host: "studio.example.com", origin: "https://studio.example.com" } })).status).toBe(200);
    expect((await guarded.request("/api/thing", { headers: { host: "studio.example.com", origin: "https://evil.example" } })).status).toBe(403);
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it("without a token, a rebinding Host is refused", async () => {
    const { guarded, seen } = build(false);
    expect((await guarded.request("/api/thing", { headers: { host: "evil.example:5174" } })).status).toBe(403);
    expect(seen).not.toHaveBeenCalled();
  });
});

describe("the real app", () => {
  const LOCAL = { host: "127.0.0.1:5174" };
  const simplePost = (headers: Record<string, string>, body = "{}") => call("/api/generate", { method: "POST", headers: { "content-type": "text/plain", ...headers }, body });

  it("refuses a cross-site text/plain POST to a spending route before the handler runs", async () => {
    const res = await simplePost({ ...LOCAL, origin: "https://evil.example" }, JSON.stringify({ model: "lyria-3-pro-preview", prompt: "x" }));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toMatch(/other sites/);
    // The handler would have started a job (or answered a validation error); neither happened.
    expect(startJob).not.toHaveBeenCalled();
  });

  it("refuses Origin: null and a rebinding Host on a spending route", async () => {
    expect((await simplePost({ ...LOCAL, origin: "null" })).status).toBe(403);
    expect((await simplePost({ host: "evil.example:5174" })).status).toBe(403);
    expect((await simplePost({ host: "evil.example:5174", origin: "http://evil.example:5174" })).status).toBe(403);
    expect(startJob).not.toHaveBeenCalled();
  });

  it("lets the web app itself (same origin) and a plain client (no Origin) through to the handler", async () => {
    const same = await simplePost({ ...LOCAL, origin: "http://127.0.0.1:5174" });
    expect(same.status).toBe(200);
    expect(await same.json()).toEqual({ job: "job-spy" });
    const plain = await simplePost({ ...LOCAL });
    expect(plain.status).toBe(200);
    expect(startJob).toHaveBeenCalledTimes(2);
  });

  it("guards every /api/* method and route, reads included", async () => {
    const hostile = { ...LOCAL, origin: "https://evil.example" };
    for (const [method, path] of [["GET", "/api/cost"], ["GET", "/api/assets"], ["DELETE", "/api/assets/x"], ["PUT", "/api/edits/x"], ["POST", "/api/labs/find"], ["POST", "/api/voice/scene-01/generate"], ["POST", "/api/songs"], ["GET", "/api/dev/bridge/status"], ["GET", "/api/nothing-here"]] as const) {
      const res = await call(path, { method, headers: hostile });
      expect([method, path, res.status]).toEqual([method, path, 403]);
    }
    expect((await call("/api/cost", { headers: { ...LOCAL, origin: "http://127.0.0.1:5174" } })).status).toBe(200);
    expect((await call("/api/cost", { headers: LOCAL })).status).toBe(200);
  });

  it("refuses a WebSocket upgrade of /api/realtime from a foreign Origin, before any session code", async () => {
    const upgrade = { upgrade: "websocket", connection: "Upgrade", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" };
    const foreign = await call("/api/realtime", { headers: { ...LOCAL, ...upgrade, origin: "https://evil.example" } });
    expect(foreign.status).toBe(403);
    expect(await foreign.json()).toMatchObject({ error: expect.stringMatching(/other sites/) });
    const rebinding = await call("/api/realtime", { headers: { host: "evil.example:5174", ...upgrade } });
    expect(rebinding.status).toBe(403);
    const nullOrigin = await call("/api/realtime", { headers: { ...LOCAL, ...upgrade, origin: "null" } });
    expect(nullOrigin.status).toBe(403);
    expect(realtimeFactory).not.toHaveBeenCalled();
  });

  it("no route sends permissive CORS headers", async () => {
    for (const path of ["/api/cost", "/api/assets"]) {
      const res = await call(path, { headers: { ...LOCAL, origin: "http://127.0.0.1:5174" } });
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
    }
    const preflight = await call("/api/generate", { method: "OPTIONS", headers: { ...LOCAL, origin: "https://evil.example", "access-control-request-method": "POST" } });
    expect(preflight.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("no spending route answers a GET", async () => {
    // The narration route that generates takes POST; GET is for reading state and plan only.
    // (The 405 comes before the voice module is even loaded, so nothing is generated.)
    for (const route of ["generate", "lock", "tuning"]) {
      expect((await call(`/api/voice/scene-01/${route}`, { headers: LOCAL })).status).toBe(405);
    }
    // Library search embeds the query and indexing embeds takes, so /api/labs/find has no GET
    // handler any more (a GET is not routed to it; only the POST route exists).
    const routes = app.routes.filter((r) => r.path === "/api/labs/find").map((r) => r.method);
    expect(routes).toEqual(["POST"]);
    // Generation is POST only too.
    expect(app.routes.filter((r) => r.path === "/api/generate").map((r) => r.method)).toEqual(["POST"]);
    expect(startJob).not.toHaveBeenCalled();
  });
});
