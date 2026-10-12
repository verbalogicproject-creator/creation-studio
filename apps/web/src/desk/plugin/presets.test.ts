import { expect, it } from "vitest";
import { forgetFacePresets, loadFacePresets } from "./presets.ts";
it("loads through injected fetch, caches and forgets both module and instrument libraries", async () => {
  const urls: string[] = [];
  const request: typeof fetch = async (url) => { urls.push(String(url)); return Response.json({ presets: [], sounds: [] }); };
  forgetFacePresets("test-module");
  await loadFacePresets("test-module", false, request);
  await loadFacePresets("test-module", true, request);
  await loadFacePresets("test-module", true, request);
  expect(urls).toHaveLength(3);
  forgetFacePresets("test-module");
  await loadFacePresets("test-module", true, request);
  expect(urls).toHaveLength(5);
  expect(urls).toContain("/api/sounds?module=test-module");
  forgetFacePresets("test-module");
});
