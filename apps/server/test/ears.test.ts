import { expect, it, vi } from "vitest";
import { createEarsRoutes } from "../src/ears.ts";
const post = (body: unknown) => new Request("http://localhost/identify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
it("queries the local AL2 adapter with landmarks only, preserving the take offset", async () => {
  const identify = vi.fn(async () => ({ matches: [{ takeId: "take-X", offsetSeconds: 83, confidence: 0.9 }] }));
  const landmarks = [{ hash: 12345, timeSeconds: 1.5 }];
  const response = await createEarsRoutes(identify).fetch(post({ landmarks }));
  expect(response.status).toBe(200); expect(await response.json()).toEqual({ matches: [{ takeId: "take-X", offsetSeconds: 83, confidence: 0.9 }] });
  expect(identify).toHaveBeenCalledWith(landmarks);
});
it("distinguishes no match from an unavailable index and rejects audio", async () => {
  const noMatch = await createEarsRoutes(async () => ({ matches: [] })).fetch(post({ landmarks: [] }));
  expect(await noMatch.json()).toEqual({ matches: [] });
  expect((await createEarsRoutes(async () => { throw new Error("index offline"); }).fetch(post({ landmarks: [] }))).status).toBe(503);
  expect((await createEarsRoutes().fetch(post({ landmarks: [], pcm: [0, 1] }))).status).toBe(400);
  expect((await createEarsRoutes().fetch(post({ landmarks: [{ hash: 1, timeSeconds: 9 }] }))).status).toBe(400);
  expect((await createEarsRoutes().fetch(new Request("http://localhost/identify"))).status).toBe(404);
});
