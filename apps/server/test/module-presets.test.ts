vi.hoisted(async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "studio-module-presets-"));
});
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { dataDir } from "@creation-studio/core";
import { modulePresetRoutes as routes } from "../src/module-presets.ts";
import { factoryPresets, userPresets, listSounds } from "@creation-studio/synth/node";
const request = (url: string, method = "GET", body?: unknown) => routes.request(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });
const base = { name: "My carve", module: { id: "eq3", version: "0.1.1" }, params: { low_gain: -3 }, tags: ["bass"] };
afterAll(() => { fs.rmSync(dataDir, { recursive: true, force: true }); });
describe("module preset routes and shared readers", () => {
  it("saves with server metadata, lists factory first, renames, retags and deletes", async () => {
    const saved = await request("/", "POST", { ...base, id: "forged", origin: "factory", created: "forged" });
    expect(saved.status).toBe(201);
    const { preset } = await saved.json();
    expect(preset.id).toMatch(/^user-my-carve-/);
    expect(preset.origin).toBe("user"); expect(preset.created).not.toBe("forged");
    expect(fs.existsSync(path.join(dataDir, "presets", "eq3", `${preset.id}.json`))).toBe(true);
    const list = await (await request("/?module=eq3")).json();
    expect(list.presets).toHaveLength(5);
    expect(list.presets.slice(0, 4).every((p: { origin: string }) => p.origin === "factory")).toBe(true);
    const edited = await request(`/eq3/${preset.id}`, "PATCH", { name: "Renamed", tags: ["warm"] });
    expect(edited.status).toBe(200);
    expect(userPresets("eq3")[0]).toMatchObject({ name: "Renamed", tags: ["warm"], params: base.params });
    expect((await request(`/eq3/${preset.id}`, "DELETE")).status).toBe(200);
    expect(userPresets("eq3")).toEqual([]);
  });
  it("factory presets are read only and modules are isolated", async () => {
    const factory = factoryPresets("eq3")[0]!;
    for (const method of ["PATCH", "DELETE"]) expect((await request(`/eq3/${factory.id}`, method, { name: "No" })).status).toBe(403);
    expect((await request(`/comp/${factory.id}`, "DELETE")).status).toBe(404);
  });
  it("rejects unchecked paths, malformed JSON, invalid tags and empty edits", async () => {
    expect((await request("/?module=..%2Feq3")).status).toBe(400);
    expect((await request("/", "POST", { ...base, module: { id: "../escape", version: "1" } })).status).toBe(400);
    expect((await request("/", "POST", { ...base, tags: ["psy"] })).status).toBe(400);
    expect((await routes.request("/", { method: "POST", body: "{" })).status).toBe(400);
    const { preset } = await (await request("/", "POST", base)).json();
    expect((await request(`/eq3/${preset.id}`, "PATCH", {})).status).toBe(400);
    expect((await request(`/eq3/${preset.id}`, "PATCH", { params: {} })).status).toBe(400);
    expect((await request(`/eq3/${preset.id}`, "PATCH", { tags: ["invented"] })).status).toBe(400);
    await request(`/eq3/${preset.id}`, "DELETE");
  });
  it("skips corrupt files individually and honours factory overrides safely", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "studio-factory-presets-"));
    const original = factoryPresets("eq3")[0]!;
    fs.mkdirSync(path.join(root, "eq3"));
    fs.writeFileSync(path.join(root, "eq3", "bad.json"), "{");
    fs.writeFileSync(path.join(root, "eq3", `${original.id}.json`), JSON.stringify(original));
    fs.writeFileSync(path.join(root, "index.json"), JSON.stringify({ presets: [{ file: "eq3/bad.json" }, { file: `/etc/passwd` }, { file: "../escape.json" }, { file: `eq3/${original.id}.json` }] }));
    const before = process.env.STUDIO_PRESETS_DIR;
    try { process.env.STUDIO_PRESETS_DIR = root; expect(factoryPresets("eq3")).toEqual([original]); expect(factoryPresets("../")).toEqual([]); }
    finally { if (before === undefined) delete process.env.STUDIO_PRESETS_DIR; else process.env.STUDIO_PRESETS_DIR = before; fs.rmSync(root, { recursive: true, force: true }); }
    expect(listSounds("kick")).toHaveLength(4);
    expect(listSounds("samplesynth")).toHaveLength(4);
    expect(listSounds("drumkit")).toHaveLength(4);
    expect(listSounds("../")).toEqual([]);
  });
  it("refuses symlink user destinations", async () => {
    const target = fs.mkdtempSync(path.join(os.tmpdir(), "studio-symlink-presets-"));
    const link = path.join(dataDir, "presets", "unsafe");
    fs.mkdirSync(path.dirname(link), { recursive: true }); fs.symlinkSync(target, link);
    try { expect((await request("/", "POST", { ...base, module: { id: "unsafe", version: "1" } })).status).toBe(400); expect(userPresets("unsafe")).toEqual([]); }
    finally { fs.unlinkSync(link); fs.rmSync(target, { recursive: true, force: true }); }
  });
});
