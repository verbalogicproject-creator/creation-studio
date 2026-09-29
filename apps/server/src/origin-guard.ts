// Who may call /api/*: not a web page on another site, and not a DNS name that rebinds to loopback.
//
// The server listens on this device, and the device guard in app.ts lets loopback callers in. That
// alone does not stop a page from another site, open in the same browser, from calling
// http://127.0.0.1:5174/api/... : the request really does come from this device. Browsers send
// "simple" cross-site POSTs (for example Content-Type: text/plain) without asking first, and a
// WebSocket has no CORS at all. Some routes spend money, so this check runs before every /api/*
// handler, the WebSocket upgrade of /api/realtime included.
//
// Rules (all on request headers, no I/O):
//   - No Origin header: passes. curl, the CLI, the MCP server and the parents story app's proxy
//     are not web pages. (A cross-site <img> GET also has no Origin, which is why no route that
//     spends may answer a GET; see app.ts.)
//   - An Origin whose host is not the request's own Host: refused. "null" (sandboxed frames, some
//     redirects) and anything that does not parse are refused.
//   - Without STUDIO_TOKEN the Host itself must be localhost, 127.0.0.1 or [::1]. A rebinding name
//     such as evil.example resolving to 127.0.0.1 sends Host: evil.example, and is refused.
//   - With STUDIO_TOKEN the Host rule is off (a deployment has a real name); the token is the lock.
//   - STUDIO_ALLOWED_ORIGINS (comma separated, empty by default) lists extra origins to accept,
//     for example a dev server that rewrites Host. Their hosts are then also accepted as Host.
import type { Context, MiddlewareHandler, Next } from "hono";

const LOOPBACK_NAMES = new Set(["localhost", "127.0.0.1", "::1"]);

export type OriginGuardOptions = {
  /** STUDIO_TOKEN is set: the token protects the API, so the Host may be any name. */
  tokenSet: boolean;
  /** Extra origins to accept, as `scheme://host[:port]`. */
  allowedOrigins?: readonly string[];
};

/** Turn `STUDIO_ALLOWED_ORIGINS` into clean origins; entries that are not URLs are dropped. */
export function parseAllowedOrigins(raw: string | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? "").split(",")) {
    const text = part.trim();
    if (text === "") continue;
    try {
      const url = new URL(text);
      if (url.protocol === "http:" || url.protocol === "https:") out.push(url.origin);
    } catch {
      /* not a URL: ignored */
    }
  }
  return out;
}

/** The name part of a Host header value (no port, no brackets), lower case. */
function hostName(host: string): string {
  const name = host.startsWith("[") ? host.slice(1, Math.max(1, host.indexOf("]"))) : host.split(":")[0]!;
  return name.toLowerCase();
}

/** Why a request must be refused, in plain words, or undefined if it may go on. */
export function originRefusal(host: string | undefined, origin: string | undefined, opts: OriginGuardOptions): string | undefined {
  if (host === undefined || host === "") return "Creation Studio needs a Host header.";
  const allowed = opts.allowedOrigins ?? [];
  const allowedHosts = new Set(allowed.map((o) => new URL(o).host));
  if (!opts.tokenSet && !LOOPBACK_NAMES.has(hostName(host)) && !allowedHosts.has(host.toLowerCase())) {
    return "Creation Studio answers only on localhost unless STUDIO_TOKEN is set.";
  }
  if (origin === undefined) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return "Creation Studio does not accept requests from this origin.";
  }
  if (allowed.includes(parsed.origin)) return undefined;
  if (parsed.host.toLowerCase() !== host.toLowerCase()) return "Creation Studio does not accept requests from other sites.";
  return undefined;
}

/** Hono middleware: refuse with 403 and a plain message, before any handler runs. */
export function originGuard(opts: OriginGuardOptions): MiddlewareHandler {
  return async (c: Context, next: Next) => {
    const refusal = originRefusal(c.req.header("host"), c.req.header("origin"), opts);
    if (refusal !== undefined) return c.json({ error: refusal }, 403);
    await next();
  };
}
