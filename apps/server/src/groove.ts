import { Hono } from "hono";
import { z, ZodError } from "zod";
import { assetPath } from "@creation-studio/core";
import { captureGroove } from "@creation-studio/analysis";
import { ensureWav } from "./samples.ts";

const Body = z.object({ asset: z.string().min(1).max(80), part: z.enum(["drums", "bass"]), bpm: z.number().min(30).max(300), startSeconds: z.number().nonnegative().optional() }).strict();
export function createGrooveRoutes(capture: typeof captureGroove = captureGroove): Hono {
  const routes = new Hono();
  routes.post("/groove", async (c) => {
    const body = Body.parse(await c.req.json());
    const wav = await ensureWav(body.asset);
    if (!wav.asset) return c.json({ error: wav.error ?? "Convert this audio asset to WAV first." }, wav.status as 404 | 415);
    return c.json(await capture(assetPath(wav.asset), { part: body.part, bpm: body.bpm, startSeconds: body.startSeconds }));
  });
  routes.onError((error, c) => c.json({ error: error.message }, error instanceof ZodError ? 422 : 400));
  return routes;
}
export const grooveRoutes = createGrooveRoutes();
