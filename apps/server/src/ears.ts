// SPDX-License-Identifier: Apache-2.0
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { IdentifyLandmarks } from "../../../packages/analysis/src/live/identify.ts";

export const IdentifyRequest = z.object({ landmarks: z.array(z.object({ hash: z.number().int().min(0).max(0xffffffff), timeSeconds: z.number().finite().min(0).max(8) }).strict()).max(20000) }).strict();
const unavailable: IdentifyLandmarks = async () => { throw new Error("Live identify is waiting for the local landmark index."); };
/** AL2 binds its identify adapter here on merge; the HTTP contract contains no audio or file writes. */
export function createEarsRoutes(identify: IdentifyLandmarks = unavailable) {
  const routes = new Hono();
  routes.post("/identify", bodyLimit({ maxSize: 2_000_000, onError: (c) => c.json({ error: "Too many landmarks" }, 413) }), async (c) => {
    const body = await c.req.text();
    if (body.length > 2_000_000) return c.json({ error: "Too many landmarks" }, 413);
    let json: unknown;
    try { json = JSON.parse(body); } catch { return c.json({ error: "Give a JSON landmark request" }, 400); }
    const parsed = IdentifyRequest.safeParse(json);
    if (!parsed.success) return c.json({ error: "Give at most 20000 local landmarks from the last 8 seconds" }, 400);
    try { return c.json(await identify(parsed.data.landmarks)); }
    catch (e) { return c.json({ error: e instanceof Error ? e.message : String(e) }, 503); }
  });
  return routes;
}
export const earsRoutes = createEarsRoutes();
