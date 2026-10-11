import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Project, render } from "@creation-studio/edit";
import { encodeWav } from "../../synth/src/core/wav.ts";
import { addAsset, assetPath, assetReferences, dataDir, deleteAsset, type Asset } from "../src/index.ts";

const assets: Asset[] = [];
const renders: string[] = [];
beforeEach(() => vi.stubEnv("STUDIO_PARENTS_DIR", path.join(dataDir, "absent-parents-render-fixture")));
afterEach(() => {
  for (const file of renders.splice(0)) fs.rmSync(file, { force: true });
  for (const asset of assets.splice(0).reverse()) deleteAsset(asset.id);
  vi.unstubAllEnvs();
});

it("an actual edit render keeps every source and licence in provenance and blocks source deletion", async () => {
  const tone = Float32Array.from({ length: 12000 }, (_, i) => Math.sin(2 * Math.PI * 440 * i / 48000) * 0.1);
  const audio = Buffer.from(encodeWav([tone], 48000));
  for (const licence of ["CC0", "CC-BY-4.0"]) {
    assets.push(await addAsset({ source: "upload", licence, model: "fixture", kind: "derived", title: licence, prompt: "", audio, ext: "wav", mime: "audio/wav" }));
  }
  const sources = assets.map((a) => a.id);
  const project = Project.parse({ id: "provenance-mix", title: "Provenance mix", sampleRate: 48000, master: { lufs: null }, tracks: sources.map((sourceId, i) => ({ id: `t${i}`, name: `Track ${i}`, clips: [{ id: `c${i}`, sourceId, srcOut: 0.25 }] })) });
  const result = await render(project, { toLibrary: true });
  renders.push(result.file);
  expect(result.asset).toBeDefined();
  const mix = result.asset!;
  assets.push(mix);
  expect(fs.existsSync(result.file)).toBe(true);
  const provenance = JSON.parse(fs.readFileSync(path.join(path.dirname(assetPath(mix)), "provenance.json"), "utf8"));
  expect(provenance).toMatchObject({ source: "render", source_status: "derived", parent_id: sources[0], parent_ids: sources, licence: "per source" });
  expect(provenance).not.toHaveProperty("watermark");
  for (const id of sources) expect(assetReferences(id)).toContainEqual({ kind: "asset", id: mix.id, label: "Provenance mix" });
});
