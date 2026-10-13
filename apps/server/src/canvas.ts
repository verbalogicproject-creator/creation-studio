// No spending. POST compiles, GET serves published cache entries only.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Hono } from "hono";
import { z } from "zod";
import { Song, NodeAddress } from "@creation-studio/synth";
import { compileCanvas, readCanvasFacts, canvasCacheDir, canvasDescriptor, CanvasCompileError } from "@creation-studio/synth/node";

const Hash = z.string().regex(/^[a-f0-9]{64}$/);
const Compile = z.object({ song: Song, address: NodeAddress }).strict();
export function createCanvasRoutes(compile = compileCanvas) {
  const routes = new Hono();
  routes.post("/compile", async (c) => {
    let raw: unknown;
    try { raw = await c.req.json(); } catch (error) { if (error instanceof SyntaxError) return c.json({ error: "The compile request must be JSON." }, 422); throw error; }
    const req = Compile.safeParse(raw);
    if (!req.success) return c.json({ error: "Use a valid song and an outer Chain Canvas address." }, 422);
    try { return c.json(await compile(req.data.song, req.data.address)); }
    catch (error) {
      if (error instanceof CanvasCompileError || error instanceof z.ZodError) return c.json({ error: error.message }, 422);
      throw error;
    }
  });
  const published = async (hash: string) => {
    if (!Hash.safeParse(hash).success) return undefined;
    return readCanvasFacts(hash);
  };
  routes.get("/:hash/module", async (c) => {
    const hash = c.req.param("hash"), facts = await published(hash);
    if (!facts) return c.json({ error: "No cached canvas module with that hash." }, 404);
    c.header("Cache-Control", "private, max-age=31536000, immutable");
    return c.json({ hash, facts, files: { wasm: `/api/canvas/${hash}/module/program.wasm`, meta: `/api/canvas/${hash}/module/dsp-meta.json`, dsp: `/api/canvas/${hash}/module/program.dsp`, descriptor: `/api/canvas/${hash}/module/descriptor.json` } });
  });
  routes.get("/:hash/module/:file", async (c) => {
    const hash = c.req.param("hash"), file = c.req.param("file");
    if (!["program.wasm", "program.dsp", "dsp-meta.json", "facts.json", "descriptor.json"].includes(file)) return c.json({ error: "No such canvas module file." }, 404);
    const facts = await published(hash);
    if (!facts) return c.json({ error: "No cached canvas module with that hash." }, 404);
    c.header("Cache-Control", "private, max-age=31536000, immutable");
    if (file === "descriptor.json") {
      return c.json(canvasDescriptor(facts));
    }
    const bytes = await readFile(path.join(canvasCacheDir(), hash, file));
    c.header("Content-Type", file === "program.wasm" ? "application/wasm" : file === "program.dsp" ? "text/plain; charset=utf-8" : "application/json");
    return c.body(new Uint8Array(bytes));
  });
  return routes;
}
export const canvasRoutes = createCanvasRoutes();
