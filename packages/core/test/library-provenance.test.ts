import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addAsset, assetPath, dataDir, deleteAsset, type Asset, type AssetSource, type NewAsset } from "../src/index.ts";

const assets: Asset[] = [];
const input: NewAsset = { source: "upload", model: "fixture", kind: "image", title: "Provenance fixture", prompt: "", audio: Buffer.from("fixture"), ext: "png", mime: "image/png" };
async function add(patch: Partial<NewAsset> = {}) {
  const a = await addAsset({ ...input, ...patch });
  assets.push(a);
  return a;
}
const provenance = (a: Asset) => JSON.parse(fs.readFileSync(path.join(path.dirname(assetPath(a)), "provenance.json"), "utf8"));
beforeEach(() => vi.stubEnv("STUDIO_PARENTS_DIR", path.join(dataDir, "absent-parents-provenance-fixture")));
afterEach(() => {
  for (const a of assets.splice(0).reverse()) deleteAsset(a.id);
  vi.unstubAllEnvs();
});

describe("ingest provenance", () => {
  it.each([
    ["lyria", "model-generated", true],
    ["realtime", "model-generated", true],
    ["upload", "user-supplied", false],
    ["pack", "third-party", false],
    ["render", "derived", false],
    ["recording", "user-supplied", false],
    ["slice", "derived", false],
    ["process", "derived", false],
    ["sfx", "third-party", false],
    ["voice", "model-generated", false],
    ["image", "model-generated", false],
  ] satisfies [AssetSource, string, boolean][])("records %s truthfully", async (source, status, marked) => {
    const parent = ["render", "slice", "process"].includes(source) ? await add({ licence: "CC0" }) : null;
    const a = await add({ source, parentId: parent?.id, licence: "CC-BY-4.0", meta: { source_status: "incorrect", watermark: "incorrect", source: "https://example.test/original", parent_id: "incorrect" } });
    expect(provenance(a)).toMatchObject({ id: a.id, source, source_status: status, parent_id: parent?.id ?? null, licence: "CC-BY-4.0", source_url: "https://example.test/original" });
    if (marked) expect(provenance(a).watermark).toBe("SynthID (Google)");
    else expect(provenance(a)).not.toHaveProperty("watermark");
  });

  it("inherits a parent's known licence and preserves all mix parents", async () => {
    const first = await add({ meta: { license: "CC0" } });
    const second = await add({ licence: "CC0" });
    const mix = await add({ source: "render", parentId: first.id, parentIds: [first.id, second.id] });
    expect(provenance(mix)).toMatchObject({ source_status: "derived", parent_id: first.id, parent_ids: [first.id, second.id], licence: "CC0" });
    expect(mix.meta).toMatchObject({ licence: "CC0", parentAssets: [first.id, second.id] });
  });

  it("does not rewrite an existing provenance file when another asset is added", async () => {
    const old = await add();
    const file = path.join(path.dirname(assetPath(old)), "provenance.json");
    const original = '{"source_status":"legacy","watermark":"legacy"}\n';
    fs.writeFileSync(file, original);
    await add({ source: "pack" });
    expect(fs.readFileSync(file, "utf8")).toBe(original);
  });

  it("keeps the licences of mixed sources instead of claiming the first source's licence", async () => {
    const first = await add({ licence: "CC0" });
    const second = await add({ licence: "CC-BY-4.0" });
    const mix = await add({ source: "render", parentId: first.id, parentIds: [first.id, second.id] });
    expect(provenance(mix)).toMatchObject({ licence: "per source", parent_licences: [{ id: first.id, licence: "CC0" }, { id: second.id, licence: "CC-BY-4.0" }] });
  });

  it.each(["voice", "image"] as const)("preserves provenance for the legacy JavaScript %s pipeline", async (kind) => {
    const a = await add({ source: undefined, kind });
    expect(provenance(a)).toMatchObject({ source: kind, source_status: "model-generated" });
    expect(provenance(a)).not.toHaveProperty("watermark");
  });

  it("does not claim a source for an untyped legacy caller with no known operation", async () => {
    const a = await add({ source: undefined, kind: "derived" });
    expect(provenance(a)).toMatchObject({ source: "unknown", source_status: "unknown" });
    expect(provenance(a)).not.toHaveProperty("watermark");
  });
});
