import { Hono } from "hono";
import { childExportWorker, createJobRunner } from "@creation-studio/synth/node";
export const renderJobs = createJobRunner(childExportWorker(new URL("./render-worker.ts", import.meta.url)));
export const renderJobRoutes = new Hono();
renderJobRoutes.get("/:id", (c) => {
  const job = renderJobs.get(c.req.param("id"));
  return job ? c.json(job) : c.json({ error: "There is no such export job." }, 404);
});
renderJobRoutes.post("/:id/cancel", async (c) => {
  const job = await renderJobs.cancel(c.req.param("id"));
  return job ? c.json(job) : c.json({ error: "There is no such export job." }, 404);
});
