// The no-loose-ends gates the plugin family owns (DK1e): every module has a face entry that places every cablable
// parameter (or lists it as not yet); the bridge contract; the package boundary; the state-matrix and preset lists.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import {
  bridgeContract, COMP_MAIN_ITEMS, COMP_MORE_ITEMS, DELAY_ITEMS, DELAY_TIME_ITEM, EQ_FREQ_ITEMS, EQ_GAIN_ITEMS, FACES, LAYOUTS,
  LIMITER_ITEMS, MIN_PRESETS, MOD_ITEMS, mockBridge, padLayout, portAnchor, PRESETS_NOT_YET, REVERB_LAYOUTS, STATE_MATRIX_NOT_YET,
  type LayoutMap,
} from "../src/index.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const wam = path.join(root, "apps/web/public/wam");
const modules = fs.readdirSync(wam).filter((d) => fs.existsSync(path.join(wam, d, "descriptor.json"))).sort();
const specOf = (id: string) => {
  const metaF = path.join(wam, id, "dsp-meta.json");
  const meta = fs.existsSync(metaF) ? JSON.parse(fs.readFileSync(metaF, "utf8")) : undefined;
  return moduleSpec(id, JSON.parse(fs.readFileSync(path.join(wam, id, "descriptor.json"), "utf8")), meta && { inputs: meta.inputs, outputs: meta.outputs });
};
const fromMap = (m: LayoutMap) => [...(m.quick ?? []).map((i) => i.param), ...m.plates.flatMap((p) => [...(p.items ?? []).map((i) => i.param), ...(p.envelope ? Object.values(p.envelope) : []), ...(p.tabs ?? []).flatMap((t) => Object.values(t.envelope)), ...(p.link ? [p.link.param] : [])])];
const params = (items: { param: string }[]) => items.map((i) => i.param);
function placedBy(module: string, layout: string): string[] {
  if (layout === "pads") return [1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => fromMap(padLayout(n)));
  if (layout === "mod-items") return params((MOD_ITEMS as Record<string, { param: string }[]>)[module] ?? []);
  if (layout === "fx-items") {
    const fx: Record<string, { param: string }[]> = {
      eq3: [...EQ_GAIN_ITEMS, ...EQ_FREQ_ITEMS], comp: [...COMP_MAIN_ITEMS, ...COMP_MORE_ITEMS], delay: [...DELAY_ITEMS, DELAY_TIME_ITEM], limiter: LIMITER_ITEMS,
      ...Object.fromEntries(Object.entries(REVERB_LAYOUTS).map(([k, v]) => [k, [...v.main, ...v.more]])),
    };
    return params(fx[module] ?? []);
  }
  return LAYOUTS[module] ? fromMap(LAYOUTS[module]!) : [];
}

describe("gate 1: every module has a face", () => {
  it("lists every shipped module once, and nothing that isn't shipped", () => {
    expect(FACES.map((f) => f.module).sort()).toEqual(modules);
  });
  for (const id of modules) {
    it(`${id}: every cablable parameter is placed, or on its not-yet list (and the list is exact)`, () => {
      const face = FACES.find((f) => f.module === id)!;
      const placed = new Set(placedBy(id, face.layout));
      const spec = specOf(id);
      const unplaced = spec.params.filter((p) => p.caps.cablable && !placed.has(p.name)).map((p) => p.name).sort();
      expect(unplaced).toEqual([...face.notYet].sort());
      const names = new Set(spec.params.map((p) => p.name));
      expect([...placed].filter((p) => !names.has(p)), `${id}'s layout places parameters the module doesn't have`).toEqual([]);
    });
  }
});

describe("ParamBridge", () => {
  it("the mock adapter passes the contract every adapter must pass", async () => {
    for (const id of ["proeq", "acid", "lfo", "limiter"]) expect(await bridgeContract(() => mockBridge(specOf(id))), id).toEqual([]);
  });
  it("applies a preset in one undo step, resetting what it leaves out", async () => {
    const m = mockBridge(specOf("comp"), { presets: [{ id: "glue", name: "Glue", params: { ratio: 2 } }] });
    m.bridge.set("threshold", -30);
    expect(await m.bridge.presets.apply("glue")).toBe(true);
    expect(m.bridge.get("ratio").base).toBe(2);
    expect(m.bridge.get("threshold").base).toBe(specOf("comp").params.find((p) => p.name === "threshold")!.default);
    expect(m.undoSteps()).toBe(2);
  });
  it("names port anchors by address and parameter", () => {
    expect(portAnchor("channel:acid/inserts/pf", "cutoff")).toBe("channel:acid/inserts/pf#cutoff");
  });
});

describe("the package boundary", () => {
  const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : [path.join(d, e.name)]));
  it("never imports the web app, a store, or the browser engine", () => {
    for (const f of files(path.join(root, "packages/plugin-ui/src"))) {
      const src = fs.readFileSync(f, "utf8");
      for (const m of src.matchAll(/from\s+"([^"]+)"/g)) {
        const spec = m[1]!;
        expect(spec.includes("apps/web") || spec.startsWith("zustand") || spec.includes("/browser") || (spec.startsWith(".") && !path.resolve(path.dirname(f), spec).startsWith(path.join(root, "packages/plugin-ui/src") + path.sep)), `${path.relative(root, f)} imports ${spec}`).toBe(false);
      }
    }
  });
});

describe("gates 4 and 5: the state matrix and presets", () => {
  it("lists only real modules on the state-matrix not-yet list", () => {
    expect(STATE_MATRIX_NOT_YET.filter((m) => !modules.includes(m))).toEqual([]);
  });
  it(`every module has at least ${MIN_PRESETS} factory presets, or is on the not-yet list (and the list is exact)`, () => {
    const index = JSON.parse(fs.readFileSync(path.join(root, "apps/web/public/sounds/index.json"), "utf8")) as { sounds: { module: string }[] };
    const count = new Map<string, number>();
    for (const s of index.sounds) count.set(s.module, (count.get(s.module) ?? 0) + 1);
    const presetDir = path.join(root, "apps/web/public/presets");
    if (fs.existsSync(presetDir)) for (const m of fs.readdirSync(presetDir)) if (fs.statSync(path.join(presetDir, m)).isDirectory()) count.set(m, (count.get(m) ?? 0) + fs.readdirSync(path.join(presetDir, m)).filter((f) => f.endsWith(".json")).length);
    const short = modules.filter((m) => (count.get(m) ?? 0) < MIN_PRESETS).sort();
    expect(short).toEqual([...PRESETS_NOT_YET].sort());
  });
});
