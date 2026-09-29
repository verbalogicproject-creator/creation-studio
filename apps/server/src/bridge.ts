// The agent bridge: lets an agent (Claude through MCP) play, seek, edit and observe the running
// Synth tab, for testing and for making music together. It is free by construction (the verb list
// in bridge-verbs.ts has no verb that spends) and it has three locks:
//   1. the routes exist only when STUDIO_DEV_BRIDGE=1 (registerBridge);
//   2. they sit under /api/*, so the loopback-or-STUDIO_TOKEN guard in index.ts applies, and this
//      file adds an Origin and Host check on top (a web page on another site can open a WebSocket
//      to 127.0.0.1, and a rebinding DNS name can reach it; neither is allowed to drive the tab);
//   3. the page only connects when the user switches on "Allow agent control" (web side).
//
// The hub is plain logic over a tiny socket interface, so the tests use fake sockets.
import type { Context, Hono, Next } from "hono";
import type { UpgradeWebSocket, WSEvents } from "hono/ws";
import { BRIDGE_TIMEOUT_MS, checkVerb, type BridgeRequest, type BridgeVerb } from "./bridge-verbs.ts";

/** The parts of a WebSocket the hub uses. */
export type BridgeSocket = { send(data: string): void; close(code?: number, reason?: string): void };

export type BridgeErrorCode = "unknown-verb" | "bad-args" | "no-page" | "timeout" | "page-left" | "replaced" | "page-error";

export class BridgeError extends Error {
  constructor(readonly code: BridgeErrorCode, message: string) {
    super(message);
  }
}

const MAX_REPLY_BYTES = 4 * 1024 * 1024;

type Waiting = { resolve: (v: unknown) => void; reject: (e: BridgeError) => void; timer: ReturnType<typeof setTimeout>; socket: BridgeSocket };

export type HubOptions = { timeoutMs?: number; newId?: () => string };

/** One page at a time: the newest connection wins. Commands are matched to replies by id. */
export class BridgeHub {
  private page: BridgeSocket | undefined;
  private waiting = new Map<string, Waiting>();
  private counter = 0;
  private readonly timeoutMs: number;
  private readonly newId: () => string;

  constructor(opts: HubOptions = {}) {
    this.timeoutMs = opts.timeoutMs ?? BRIDGE_TIMEOUT_MS;
    this.newId = opts.newId ?? (() => `b${Date.now().toString(36)}-${(this.counter++).toString(36)}`);
  }

  get connected(): boolean {
    return this.page !== undefined;
  }

  /** A page connected. An older page is closed: the newest wins. */
  attach(socket: BridgeSocket): void {
    const old = this.page;
    this.page = socket;
    if (old !== undefined && old !== socket) {
      this.failFor(old, new BridgeError("replaced", "Another Synth tab took over the bridge."));
      try {
        old.close(4001, "replaced by a newer page");
      } catch {
        /* already closed */
      }
    }
  }

  /** A page went away. Commands waiting on it fail at once instead of timing out. */
  detach(socket: BridgeSocket): void {
    if (this.page === socket) this.page = undefined;
    this.failFor(socket, new BridgeError("page-left", "The Synth tab disconnected before it answered."));
  }

  /** A message from a page. Only the current page is heard; anything that isn't a reply to a waiting command is ignored. */
  receive(socket: BridgeSocket, raw: string): void {
    if (socket !== this.page || raw.length > MAX_REPLY_BYTES) return;
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (typeof msg !== "object" || msg === null) return;
    const { id, ok, result, error } = msg as { id?: unknown; ok?: unknown; result?: unknown; error?: unknown };
    if (typeof id !== "string") return;
    const w = this.waiting.get(id);
    if (w === undefined || w.socket !== socket) return;
    this.waiting.delete(id);
    clearTimeout(w.timer);
    if (ok === true) w.resolve(result);
    else w.reject(new BridgeError("page-error", typeof error === "string" ? error.slice(0, 500) : "The page refused the command."));
  }

  /** Send a command to the page and wait for its reply. Anything not on the verb list is refused here, before it is sent. */
  command(verb: unknown, args?: unknown): Promise<unknown> {
    const checked = checkVerb(verb, args);
    if (!checked.ok) return Promise.reject(new BridgeError(checked.code, checked.error));
    const page = this.page;
    if (page === undefined) {
      return Promise.reject(new BridgeError("no-page", "No Synth tab is connected. Open the Synth tab, then switch on Allow agent control in its Dev panel."));
    }
    const id = this.newId();
    const request: BridgeRequest = { id, verb: checked.verb as BridgeVerb, args: checked.args };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new BridgeError("timeout", `The Synth tab did not answer within ${this.timeoutMs / 1000} s.`));
      }, this.timeoutMs);
      this.waiting.set(id, { resolve, reject, timer, socket: page });
      try {
        page.send(JSON.stringify(request));
      } catch (e) {
        this.waiting.delete(id);
        clearTimeout(timer);
        reject(new BridgeError("page-left", `The Synth tab could not be reached: ${(e as Error).message}`));
      }
    });
  }

  private failFor(socket: BridgeSocket, error: BridgeError) {
    for (const [id, w] of this.waiting) {
      if (w.socket !== socket) continue;
      this.waiting.delete(id);
      clearTimeout(w.timer);
      w.reject(error);
    }
  }
}

// ---------- lock 2: who may talk to the bridge ----------

const LOOPBACK_NAMES = new Set(["localhost", "127.0.0.1", "::1"]);

/**
 * Why a request must not reach the bridge, or undefined if it may. Browsers send `Origin` on every
 * WebSocket and on cross-site POSTs, so a page from another site is refused when its origin is not
 * this server's own. Without a token the Host must be a loopback name, which stops DNS rebinding.
 * A request with no Origin (curl, the MCP server) is fine: it is not a web page.
 */
export function bridgeRefusal(host: string | undefined, origin: string | undefined, tokenSet: boolean): string | undefined {
  if (host === undefined || host === "") return "The bridge needs a Host header.";
  if (!tokenSet) {
    const name = host.startsWith("[") ? host.slice(1, host.indexOf("]")) : host.split(":")[0]!;
    if (!LOOPBACK_NAMES.has(name.toLowerCase())) return "The bridge answers only on localhost unless STUDIO_TOKEN is set.";
  }
  if (origin !== undefined) {
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      return "The bridge does not accept requests from this origin.";
    }
    if (originHost !== host) return "The bridge does not accept requests from other sites.";
  }
  return undefined;
}

const STATUS: Record<BridgeErrorCode, number> = {
  "unknown-verb": 422,
  "bad-args": 422,
  "page-error": 422,
  "no-page": 503,
  timeout: 504,
  "page-left": 503,
  replaced: 503,
};

type RegisterOptions = { env?: Record<string, string | undefined>; hub?: BridgeHub; tokenSet?: boolean };

/**
 * Lock 1: the routes are registered only when STUDIO_DEV_BRIDGE=1. Otherwise every /api/dev/*
 * request answers 404 with {enabled:false}, so a client can tell "off" from "no page open".
 * Returns the hub, or undefined when the bridge is off.
 */
export function registerBridge(app: Hono, upgradeWebSocket: UpgradeWebSocket, opts: RegisterOptions = {}): BridgeHub | undefined {
  const env = opts.env ?? process.env;
  if (env.STUDIO_DEV_BRIDGE !== "1") {
    app.all("/api/dev/*", (c) => c.json({ enabled: false, error: "The agent bridge is off. Start the studio server with STUDIO_DEV_BRIDGE=1 to turn it on." }, 404));
    return undefined;
  }
  const hub = opts.hub ?? new BridgeHub();
  const tokenSet = opts.tokenSet ?? Boolean(env.STUDIO_TOKEN);

  app.use("/api/dev/bridge", guard(tokenSet));
  app.use("/api/dev/bridge/*", guard(tokenSet));

  app.get("/api/dev/bridge", upgradeWebSocket(() => {
    let sock: BridgeSocket | undefined;
    const events: WSEvents = {
      onOpen(_e, ws) {
        sock = { send: (d) => ws.send(d), close: (code, reason) => ws.close(code, reason) };
        hub.attach(sock);
      },
      onMessage(e) {
        if (sock !== undefined && typeof e.data === "string") hub.receive(sock, e.data);
      },
      onClose() {
        if (sock !== undefined) hub.detach(sock);
      },
    };
    return events;
  }));

  app.get("/api/dev/bridge/status", (c) => c.json({ enabled: true, connected: hub.connected }));

  app.post("/api/dev/bridge/command", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    if (typeof body !== "object" || body === null) return c.json({ ok: false, code: "bad-args", error: "Send JSON: {verb, args}." }, 422);
    const { verb, args } = body as { verb?: unknown; args?: unknown };
    try {
      return c.json({ ok: true, result: await hub.command(verb, args) });
    } catch (e) {
      if (e instanceof BridgeError) return c.json({ ok: false, code: e.code, error: e.message }, STATUS[e.code] as 422);
      throw e;
    }
  });

  // Anything else under /api/dev answers plainly.
  app.all("/api/dev/*", (c) => c.json({ enabled: true, error: "Not found" }, 404));
  return hub;
}

function guard(tokenSet: boolean) {
  return async (c: Context, next: Next) => {
    const refusal = bridgeRefusal(c.req.header("host"), c.req.header("origin"), tokenSet);
    if (refusal !== undefined) return c.json({ ok: false, code: "forbidden", error: refusal }, 403);
    await next();
  };
}
