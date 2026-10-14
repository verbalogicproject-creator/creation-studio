import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ChainCanvasData, ModulePreset, moduleSpec } from "@creation-studio/synth";

// The "Polish (prototype)" Chain Canvas factory chain is built from existing modules only: every node, port, parameter and
// macro target is checked against the shipped descriptors.
const pub = path.resolve(import.meta.dirname, "../../../apps/web/public");
const preset = ModulePreset.parse(JSON.parse(fs.readFileSync(path.join(pub, "presets/chaincanvas/polish-prototype.json"), "utf8")));
const data = ChainCanvasData.parse(preset.data);
const specOf = (id: string) => {
  const dir = path.join(pub, "wam", id), meta = path.join(dir, "dsp-meta.json");
  const m = fs.existsSync(meta) ? JSON.parse(fs.readFileSync(meta, "utf8")) : undefined;
  return moduleSpec(id, JSON.parse(fs.readFileSync(path.join(dir, "descriptor.json"), "utf8")), m && { inputs: m.inputs, outputs: m.outputs });
};
const node = (id: string) => data.graph.nodes.find((n) => n.id === id)!;

describe("the Polish (prototype) chain", () => {
  it("is the factory chain the index lists", () => {
    expect(preset.module.id).toBe("chaincanvas");
    expect(preset.origin).toBe("factory");
    const row = JSON.parse(fs.readFileSync(path.join(pub, "presets/index.json"), "utf8")).presets.find((p: { id: string }) => p.id === preset.id);
    expect(row).toEqual({ file: "chaincanvas/polish-prototype.json", id: preset.id, name: preset.name, module: "chaincanvas", tags: preset.tags, description: preset.description });
  });
  it("runs trim, multiband, gentle Eco drive, a mono-low stereo stage and the limiter", () => {
    const mods = data.graph.nodes.map((n) => n.module.id);
    for (const m of ["utility", "promb", "drive", "crossover", "mix", "limiter"]) expect(mods).toContain(m);
    expect(node("drv").state.params.quality).toBe(0);
    expect(node("mono").state.params.width).toBe(0);
    expect(node("ott").state.params.mode).toBe(1);
  });
  it("uses only real nodes, ports and parameters in range", () => {
    for (const n of data.graph.nodes) {
      const spec = specOf(n.module.id);
      expect(n.module.version === spec.version || n.module.version === "0.1.0" || n.module.version === "0.2.0", n.id).toBe(true);
      for (const [name, v] of Object.entries(n.state.params)) {
        const p = spec.params.find((q) => q.name === name);
        expect(p, `${n.id}.${name}`).toBeDefined();
        expect(v, `${n.id}.${name}`).toBeGreaterThanOrEqual(p!.min);
        expect(v, `${n.id}.${name}`).toBeLessThanOrEqual(p!.max);
      }
    }
    const ends = { in: "in", out: "out" };
    for (const e of data.graph.edges) {
      const from = e.from.node === ends.in ? undefined : specOf(node(e.from.node).module.id), to = e.to.node === ends.out ? undefined : specOf(node(e.to.node).module.id);
      if (from) expect(from.ports.some((p) => p.name === e.from.port && p.direction === "out"), `${e.id} from`).toBe(true);
      if (to) expect(to.ports.some((p) => p.name === e.to.port && p.direction === "in"), `${e.id} to`).toBe(true);
    }
  });
  it("has the Amount macro first, no two macros on one parameter, and targets that exist and stay in range", () => {
    expect(data.macros[0]).toMatchObject({ slot: 1, name: "Amount" });
    const seen = new Set<string>();
    for (const m of data.macros) for (const t of m.targets) {
      const p = specOf(node(t.node).module.id).params.find((q) => q.name === t.param);
      expect(p, `${t.node}.${t.param}`).toBeDefined();
      for (const v of [t.min, t.max]) { expect(v).toBeGreaterThanOrEqual(p!.min); expect(v).toBeLessThanOrEqual(p!.max); }
      expect(seen.has(`${t.node}.${t.param}`), `${t.node}.${t.param} twice`).toBe(false);
      seen.add(`${t.node}.${t.param}`);
    }
    const amount = data.macros[0]!.targets.map((t) => `${t.node}.${t.param}`);
    expect(amount).toEqual(expect.arrayContaining(["ott.mix", "ott.depth", "drv.mix", "drv.drive"]));
    for (const t of data.macros[0]!.targets) expect(t.min).toBe(0);
  });
});
