import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ModulePreset } from "@creation-studio/synth";
import { MODULE_CATALOG } from "../../desk/catalog.ts";
const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../public");
const dir = path.join(publicDir, "presets");
const files = fs.readdirSync(dir).filter((m) => fs.statSync(path.join(dir, m)).isDirectory()).flatMap((m) => fs.readdirSync(path.join(dir, m)).filter((f) => f.endsWith(".json")).map((f) => `${m}/${f}`));
describe("factory module presets", () => {
  it("Drive is an effect in the desk's descriptor-driven catalogue and has six factory presets", () => {
    expect(MODULE_CATALOG.find((m) => m.id === "drive")).toEqual({ id: "drive", name: "Drive", version: "0.1.0", category: "effect" });
    expect(files.filter((file) => file.startsWith("drive/"))).toHaveLength(6);
  });
  for (const file of files) it(`${file} parses and uses descriptor parameters within range`, () => {
    const preset = ModulePreset.parse(JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")));
    expect(file).toBe(`${preset.module.id}/${preset.id}.json`);
    expect(preset.origin).toBe("factory");
    expect(preset.created).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(preset.description).toBeTruthy();
    const descriptor = JSON.parse(fs.readFileSync(path.join(publicDir, "wam", preset.module.id, "descriptor.json"), "utf8"));
    expect([descriptor.version, ...(descriptor.compatibleVersions ?? [])]).toContain(preset.module.version);
    for (const [name, value] of Object.entries(preset.params)) {
      const spec = descriptor.parameters.find((p: { name: string }) => p.name === name);
      expect(spec, name).toBeDefined();
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(spec.min);
      expect(value).toBeLessThanOrEqual(spec.max);
    }
  });
  it("the index exactly matches all files and their metadata", () => {
    const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")).presets;
    expect(index.map((p: { file: string }) => p.file).sort()).toEqual(files.sort());
    for (const entry of index) {
      const p = JSON.parse(fs.readFileSync(path.join(dir, entry.file), "utf8"));
      expect(entry).toEqual({ file: entry.file, id: p.id, name: p.name, module: p.module.id, tags: p.tags, description: p.description });
    }
  });
});
