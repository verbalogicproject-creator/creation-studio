import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z, ZodError } from "zod";
import { setLocalGate } from "@creation-studio/core";
import { idleBroker, type GpuBroker } from "@creation-studio/gpu";

// Coordinator: replace idleBroker() with createBroker(...) when lane A lands.
const makeBroker = (): GpuBroker => idleBroker();
let broker: GpuBroker | undefined;
export function gpuBroker(): GpuBroker {
  return broker ??= makeBroker();
}
/** Tests can supply a broker without starting a model process. */
export function setGpuBroker(value: GpuBroker): void {
  broker = value;
}
setLocalGate(() => gpuBroker().acquire("qwen"));

export function createGpuRoutes(getBroker: () => GpuBroker = gpuBroker): Hono {
  const routes = new Hono();
  routes.get("/status", (c) => c.json(getBroker().status()));
  routes.get("/jobs/:id", (c) => {
    const job = getBroker().get(c.req.param("id"));
    return job ? c.json(job) : c.json({ error: "There is no such GPU job. Submit work first." }, 404);
  });
  routes.get("/events", (c) => streamSSE(c, async (stream) => {
    // Serial writes preserve broker event order. A disconnected client removes its subscription.
    let writes = Promise.resolve();
    await new Promise<void>((resolve, reject) => {
      const unsubscribe = getBroker().onJob((job) => {
        const event = { event: "job", data: JSON.stringify(job), id: job.id };
        writes = writes.then(() => stream.writeSSE(event)).catch((error: unknown) => { unsubscribe(); reject(error); });
      });
      stream.onAbort(() => { unsubscribe(); resolve(); });
    });
    await writes;
  }));
  routes.post("/jobs/:id/cancel", (c) => {
    const job = getBroker().cancel(c.req.param("id"));
    return job ? c.json(job) : c.json({ error: "There is no such GPU job to cancel." }, 404);
  });
  routes.post("/pause", async (c) => {
    const { on } = z.object({ on: z.boolean() }).strict().parse(await c.req.json());
    getBroker().pause(on);
    return c.json(getBroker().status());
  });
  routes.post("/release", async (c) => {
    await getBroker().unload();
    return c.json(getBroker().status());
  });
  routes.onError((error, c) => c.json({ error: error.message }, error instanceof ZodError ? 422 : 400));
  return routes;
}
export const gpuRoutes = createGpuRoutes();
