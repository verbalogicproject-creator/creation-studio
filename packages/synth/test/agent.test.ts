vi.hoisted(async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "studio-agent-test-"));
});
import fs from "node:fs";
import path from "node:path";
import Ajv from "ajv";
import { afterAll, describe, expect, it, vi } from "vitest";
import { dataDir } from "@creation-studio/core";
import { Command } from "../src/commands.ts";
import { applyToSong, branchSong, commandCatalog, commandSchema, createSong, getSong, listModules, listVersions, moduleInfo, restoreVersion, saveVersion, wamDir } from "../src/node/index.ts";

afterAll(() => fs.rmSync(dataDir, { recursive: true, force: true }));

describe("agent discovery", () => {
  it("catalogues every op exactly once and preserves source doc comments", () => {
    const ops = Command.options.map((group) => group.options.map((c) => c.shape.op.value)).flat().sort();
    expect(commandCatalog().map((c) => c.op).sort()).toEqual(ops);
    for (const file of ["commands.ts", "routing.ts"]) {
      const source = fs.readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
      for (const match of source.matchAll(/\/\*\* ([^\n]*?) \*\/\s*z\.object\(\{ op: z\.literal\("([^"]+)"\)/g)) {
        expect(commandCatalog().find((c) => c.op === match[2])?.description).toBe(match[1]);
      }
    }
  });
  it("validates real routing input and rejects made-up ops and invalid fields", () => {
    const schema = commandSchema();
    expect(commandSchema()).toBe(schema);
    const validate = new Ajv({ strict: false }).compile(schema);
    expect(validate({ op: "set_output", owner: { kind: "channel", id: "kick" }, to: null })).toBe(true);
    expect(validate({ op: "made_up" })).toBe(false);
    expect(validate({ op: "set_output", owner: { kind: "channel", id: "kick" }, to: 42 })).toBe(false);
    const narrowed = new Ajv({ strict: false }).compile(commandSchema("set_output"));
    expect(narrowed({ op: "set_output", owner: { kind: "bus", id: "return" }, to: null })).toBe(true);
    expect(narrowed({ op: "set", field: "title", value: "new" })).toBe(false);
    expect(commandSchema("set_output")).toBe(commandSchema("set_output"));
    expect(() => commandSchema("made_up")).toThrow("Unknown command op");
    expect(() => commandSchema("*")).toThrow("Unknown command op");
  });
  it("lists every committed module and their normalized metadata", () => {
    const modules = listModules();
    expect(modules).toHaveLength(fs.readdirSync(new URL("../../../apps/web/public/wam/", import.meta.url)).filter((d) => fs.existsSync(new URL(`../../../apps/web/public/wam/${d}/descriptor.json`, import.meta.url))).length);
    const ids = fs.readdirSync(wamDir).filter((id) => fs.existsSync(path.join(wamDir, id, "descriptor.json"))).sort();
    expect(modules.map((m) => m.id).sort()).toEqual(ids);
    expect(modules.every((m) => m.name && m.category && m.version && m.licence)).toBe(true);
  });
  it("includes the compressor key port and only cablable parameters", () => {
    const spec = moduleInfo("comp");
    expect(spec.ports).toContainEqual(expect.objectContaining({ name: "key", role: "key", direction: "in" }));
    expect(spec.params).toContainEqual(expect.objectContaining({ name: "threshold", caps: expect.any(Object) }));
    expect(spec.cablableParams.length).toBeGreaterThan(0);
    expect(spec.cablableParams.every((p) => p.caps.cablable)).toBe(true);
    expect(() => moduleInfo("../comp")).toThrow("Invalid module id");
  });
});

describe("version persistence", () => {
  it("saves, lists, restores and branches in disposable data", async () => {
    const song = createSong("Original", { template: "empty" });
    saveVersion(song, "Before edit");
    await applyToSong(song.id, { baseRevision: 0, idempotencyKey: "agent-version-test", commands: [{ op: "set", field: "title", value: "Changed" }] });
    saveVersion(getSong(song.id), "After edit");
    expect(listVersions(song.id).find((v) => v.revision === 0)?.label).toBe("Before edit");
    const restored = restoreVersion(song.id, 0);
    expect(restored.id).toBe(song.id);
    expect(restored.revision).toBe(2);
    expect(getSong(song.id).title).toBe("Original");
    const branch = branchSong(song.id, 0, "Alternate", true);
    expect(branch.id).not.toBe(song.id);
    expect(branch.revision).toBe(0);
    expect(getSong(branch.id).title).toBe("Alternate");
    expect(branch.channels).toEqual(song.channels);
    expect(listVersions(song.id).map((v) => v.revision)).toEqual([2, 1, 0]);
    expect(() => branchSong(song.id, 999, undefined, true)).toThrow("no version");
    expect(() => restoreVersion(song.id, 999)).toThrow("no version");
  });
});
