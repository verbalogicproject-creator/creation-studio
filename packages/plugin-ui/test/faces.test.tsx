// K3: the face registry and AutoFace. Every module resolves to a face; every auto module renders through AutoFace with
// every parameter its layout places reachable by its data-port; the auto modules pass the state matrix, so only the
// five custom faces remain on STATE_MATRIX_NOT_YET.
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { ProEqFace } from "../src/proeq/index.ts";
import { ProFilterFace } from "../src/profilter/index.ts";
import { ProCompFace } from "../src/procomp/index.ts";
import { ProMbFace } from "../src/promb/index.ts";
import { PolishFace } from "../src/polish/index.ts";
import { WavetableFace } from "../src/instruments/wavetable/index.ts";
import { AcidFace } from "../src/instruments/acid/index.ts";
import { FmFace } from "../src/instruments/fm/index.ts";
import { DrumKitFace } from "../src/instruments/drumkit/index.ts";
import { PsyBassFace } from "../src/instruments/psybass/index.ts";
import { KickFace } from "../src/instruments/kick/index.ts";
import { OracleFace } from "../src/instruments/oracle/index.ts";
import { LiteSynthFace } from "../src/instruments/litesynth/index.ts";
import { AutoPanFace } from "../src/autopan/index.ts";
import { ChainCanvasFace } from "../src/chaincanvas/index.ts";
import { Delay3dFace } from "../src/delay3d/Delay3dFace.tsx";
import { AutoFace, FACES, faceFor, hasCustomFace, levelDbOf, mockBridge, platesFor, platesItems, portAnchor, registerFace, STATE_MATRIX_NOT_YET } from "../src/index.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const wam = path.join(root, "apps/web/public/wam");
const modules = fs.readdirSync(wam).filter((d) => fs.existsSync(path.join(wam, d, "descriptor.json"))).sort();
const specOf = (id: string) => {
  const metaF = path.join(wam, id, "dsp-meta.json");
  const meta = fs.existsSync(metaF) ? JSON.parse(fs.readFileSync(metaF, "utf8")) : undefined;
  return moduleSpec(id, JSON.parse(fs.readFileSync(path.join(wam, id, "descriptor.json"), "utf8")), meta && { inputs: meta.inputs, outputs: meta.outputs });
};
const autos = FACES.filter((f) => f.face === "auto").map((f) => f.module).sort();
const customs = FACES.filter((f) => f.face === "custom").map((f) => f.module).sort();

describe("the face registry", () => {
  it("resolves a face for every shipped module, AutoFace until a custom one is registered", () => {
    expect(FACES.map((f) => f.module).sort()).toEqual(modules);
    for (const id of modules) expect(faceFor(specOf(id)), id).toBe(id === "autopan" ? AutoPanFace : id === "delay3d" ? Delay3dFace : AutoFace);
  });
  it("returns a registered face, and AutoFace again when it is removed", () => {
    const Custom = () => null;
    const off = registerFace("proeq", Custom);
    expect(hasCustomFace("proeq")).toBe(true);
    expect(faceFor(specOf("proeq"))).toBe(Custom);
    expect(faceFor(specOf("comp"))).toBe(AutoFace);
    off();
    expect(faceFor(specOf("proeq"))).toBe(AutoFace);
  });
  it("splits the modules into auto and custom faces", () => {
    expect([...autos, ...customs].sort()).toEqual(modules);
    expect(customs).toContain("wavetable");
    expect(customs).toContain("psyfx");
    expect(customs).toEqual(["acid", "autopan", "chaincanvas", "delay3d", "drumkit", "fm", "oracle", "perc", "polish", "procomp", "proeq", "profilter", "progate", "promb", "psyfx", "wavetable"]);
  });
});

describe("AutoFace", () => {
  it("labels Bit mode's intentional aliasing on the Drive face", () => {
    const html = renderToStaticMarkup(<AutoFace bridge={mockBridge(specOf("drive")).bridge} />);
    expect(html).toContain("Aliasing is intentional in Bit mode");
  });
  for (const id of autos) {
    it(`${id}: renders every placed parameter by its data-port, and nothing else`, () => {
      const spec = specOf(id);
      const m = mockBridge(spec);
      const html = renderToStaticMarkup(<AutoFace bridge={m.bridge} />);
      const ports = [...html.matchAll(/data-port="([^"]+)"/g)].map((x) => x[1]!);
      const names = new Set(spec.params.map((p) => p.name));
      const expected = new Set<string>();
      for (const def of platesFor(id)) for (const i of platesItems(def)) {
        const p = spec.params.find((x) => x.name === i.param);
        if (p && !p.caps.hostOwned && !p.caps.noteDriven && !p.caps.readOnly) expected.add(i.param);
      }
      expect(expected.size, `${id} places something`).toBeGreaterThan(0);
      for (const name of expected) expect(ports, `${id}/${name}`).toContain(portAnchor(m.bridge.address, name));
      // No control without a parameter, and no hidden (host-written, note-driven or read-only) parameter.
      for (const port of ports) {
        const name = port.slice(m.bridge.address.length + 1);
        expect(names.has(name), `${id}: ${name} is not a parameter`).toBe(true);
        expect(expected.has(name), `${id}: ${name} is not placeable`).toBe(true);
      }
      expect(new Set(ports).size, `${id}: one port per parameter`).toBe(ports.length);
    });

    it(`${id}: passes the state matrix through AutoFace`, () => {
      const html = renderToStaticMarkup(<AutoFace bridge={mockBridge(specOf(id)).bridge} />);
      expect(html).toContain(`data-module="${id}"`);
      expect(html).toContain("pf-presets");
      expect(html).not.toMatch(/<select/i);
      expect(html).not.toContain("·");
      expect(html).not.toContain("→");
      expect(html.replace(/<[^>]*>/g, " ")).not.toMatch(/\b[A-Z]{4,}\b/);
      // Every control is in the rest state with its legend; none is disabled by default except a folded one.
      for (const m of html.matchAll(/class="(pf-(?:knob|segments|latch) [^"]*)"/g)) expect(m[1], id).toMatch(/is-(rest|modulated|disabled)/);
    });
  }

  it("uses the module's tint on the bezel and the wordmark", () => {
    const html = renderToStaticMarkup(<AutoFace bridge={mockBridge(specOf("kick")).bridge} />);
    expect(html).toContain("--pf-tint:#4E4A5E");
    expect(renderToStaticMarkup(<AutoFace bridge={mockBridge(specOf("comp")).bridge} />)).toContain("--pf-tint:#45484C");
  });
  it("draws the generic glass of each kind: the output spectrum and meter for effects and instruments, a trace for modulators", () => {
    for (const m of ["comp", "kick"]) {
      const html = renderToStaticMarkup(<AutoFace bridge={mockBridge(specOf(m)).bridge} />);
      expect(html).toContain('role="meter"');
      expect(html).toContain("pf-spectrum");
      // The mock has no analysis feed, so the glass says how to get one rather than drawing nothing.
      expect(html).toContain("Start the audio to see the output");
    }
    const lfo = renderToStaticMarkup(<AutoFace bridge={mockBridge(specOf("lfo")).bridge} />);
    expect(lfo).toContain("pf-trace");
    expect(lfo).not.toContain('role="meter"');
  });

  it("totals a band spectrum's power", () => {
    expect(levelDbOf([-6, -6])).toBeCloseTo(-2.99, 1);
    expect(levelDbOf([])).toBe(-Infinity);
  });
  it("hides the port anchors in a VST host", () => {
    expect(renderToStaticMarkup(<AutoFace host="vst" bridge={mockBridge(specOf("comp")).bridge} />)).toContain('data-host="vst"');
  });
  it("puts the preset strip first", () => {
    const html = renderToStaticMarkup(<AutoFace bridge={mockBridge(specOf("comp")).bridge} />);
    expect(html.indexOf("pf-presets")).toBeLessThan(html.indexOf("pf-plate"));
  });
  it("keeps stepped layout items as segments (the LFO shape) and switches as latches", () => {
    const html = renderToStaticMarkup(<AutoFace bridge={mockBridge(specOf("lfo")).bridge} />);
    expect(html).toContain("radiogroup");
    expect(html).toContain('role="switch"');
  });
});

describe("gate 4 again: the state-matrix list after K3", () => {
  it("has no face left on STATE_MATRIX_NOT_YET: the custom faces pass it too (DK5)", () => {
    expect([...STATE_MATRIX_NOT_YET]).toEqual([]);
  });
  it("did not grow any face's notYet list", () => {
    const total = FACES.reduce((n, f) => n + f.notYet.length, 0);
    expect(total).toBeLessThanOrEqual(14);
  });
});

// DK5: every hand-made face passes the same state matrix as AutoFace (rest legends, no select, no middle dots, no all-caps).
const CUSTOM: Record<string, React.ComponentType<{ bridge: ReturnType<typeof mockBridge>["bridge"] }>> = {
  autopan: AutoPanFace, chaincanvas: ChainCanvasFace, polish: PolishFace,
  procomp: ProCompFace, promb: ProMbFace,
  proeq: ProEqFace, profilter: ProFilterFace, acid: AcidFace, fm: FmFace, drumkit: DrumKitFace, psybass: PsyBassFace, kick: KickFace, litesynth: LiteSynthFace, wavetable: WavetableFace, oracle: OracleFace,
};
describe("the custom faces' state matrix", () => {
  for (const [id, Face] of Object.entries(CUSTOM)) {
    it(`${id}: passes the state matrix`, () => {
      const html = renderToStaticMarkup(<Face bridge={mockBridge(specOf(id)).bridge} />);
      expect(html).toContain("pf-presets");
      expect(html).not.toMatch(/<select/i);
      expect(html).not.toContain("·");
      expect(html).not.toContain("→");
      expect(html.replace(/<[^>]*>/g, " ")).not.toMatch(/\b[A-Z]{4,}\b/);
      for (const m of html.matchAll(/class="(pf-(?:knob|segments|latch) [^"]*)"/g)) expect(m[1], id).toMatch(/is-(rest|modulated|disabled)/);
    });
  }
});
