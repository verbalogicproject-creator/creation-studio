import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clippedControls, contactSheet, faceModules, facePassed, facesReport, gestureTarget, heightsEqual, newWindows, registeredFaces, shotFile, type FaceResult, type FaceSurface } from "./faces-check.ts";

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const surface: FaceSurface = {
  modules: [{ id: "acid", name: "Acid", category: "instrument" }, { id: "delay", name: "Delay", category: "effect" }, { id: "lfo", name: "LFO", category: "modulator" }, { id: "mix", name: "Mix", category: "utility" }],
  windows: [{ id: "w:glassbox", status: "built" }, { id: "w:ears", status: "hidden" }, { id: "w:copilot", status: "built" }, { id: "w:mixer", status: "built" }],
};

describe("module list", () => {
  it("reads registerFace ids from the registry source", () => {
    expect(registeredFaces(`registerFace("proeq", A);\nregisterFace( 'fm', B);\n// registerBody("plugin", C)`)).toEqual(["proeq", "fm"]);
  });
  it("takes instruments and effects, and marks the hand-made faces", () => {
    expect(faceModules(surface, ["acid"])).toEqual([{ id: "acid", name: "Acid", category: "instrument", handMade: true }, { id: "delay", name: "Delay", category: "effect", handMade: false }]);
  });
  it("lists only the built new windows", () => { expect(newWindows(surface)).toEqual(["w:glassbox", "w:copilot"]); });
  it("agrees with the real surface and registry", () => {
    const real = JSON.parse(readFileSync(new URL("../../../public/sag-surface.json", import.meta.url), "utf8"));
    const ids = registeredFaces(readFileSync(new URL("../windows/plugins.tsx", import.meta.url), "utf8"));
    const mods = faceModules(real, ids);
    expect(mods.length).toBeGreaterThan(10);
    for (const id of ids) expect(real.modules.some((m: { id: string }) => m.id === id)).toBe(true);
    expect(mods.filter((m) => m.handMade).map((m) => m.id).sort()).toEqual([...ids].filter((i) => mods.some((m) => m.id === i)).sort());
  });
});

describe("judgements", () => {
  it("accepts equal heights within the tolerance and rejects a jump", () => {
    expect(heightsEqual([236, 236.3, 236])).toBe(true);
    expect(heightsEqual([236, 260])).toBe(false);
    expect(heightsEqual([])).toBe(true);
  });
  it("finds zero-size and clipped controls, ignoring undrawn ones", () => {
    const face = rect(100, 100, 400, 300);
    const rows = [
      { id: "p:ok", drawn: true, rect: rect(110, 110, 30, 30) },
      { id: "p:zero", drawn: true, rect: rect(120, 120, 0, 20) },
      { id: "p:right", drawn: true, rect: rect(480, 120, 40, 20) },
      { id: "p:below", drawn: true, rect: rect(120, 390, 20, 30) },
      { id: "p:hidden", drawn: false, rect: rect(0, 0, 0, 0) },
    ];
    expect(clippedControls(rows, face)).toEqual(["zero size p:zero", "clipped p:right", "clipped p:below"]);
  });
  it("picks a gesture target that differs from the current value and stays in range", () => {
    expect(gestureTarget([0, 1], 0.01, 0.5)).toBeCloseTo(0.75);
    expect(gestureTarget([0, 1], 0.01, 0.9)).toBeCloseTo(0.65);
    expect(gestureTarget([0, 1], 1, 1)).toBe(0);
    expect(gestureTarget([-40, 6], 0.1, -12)).toBeGreaterThan(-12);
  });
});

describe("report and contact sheet", () => {
  const face = (over: Partial<FaceResult> = {}): FaceResult => ({ module: "acid", name: "Acid", handMade: true, address: "a", tabs: [{ tab: "Osc", height: 236, clipped: [], shots: [] }, { tab: "Filter", height: 236, clipped: [], shots: [] }], errors: [], gesture: { ok: true, detail: "" }, failures: [], ...over });
  it("fails on a height change, a clipped control, an error or a second undo step", () => {
    expect(facePassed(face())).toBe(true);
    expect(facePassed(face({ tabs: [{ tab: "a", height: 200, clipped: [], shots: [] }, { tab: "b", height: 240, clipped: [], shots: [] }] }))).toBe(false);
    expect(facePassed(face({ tabs: [{ tab: "a", height: 200, clipped: ["clipped p:x"], shots: [] }] }))).toBe(false);
    expect(facePassed(face({ errors: ["console: boom"] }))).toBe(false);
    expect(facePassed(face({ gesture: { ok: false, detail: "2 steps" } }))).toBe(false);
    expect(facePassed(face({ tabs: [] }))).toBe(false);
  });
  it("builds the report verdict from faces, windows and failures", () => {
    expect(facesReport("u", "s", [face()], [{ id: "w:copilot", file: "x", errors: [], failures: [] }], []).passed).toBe(true);
    expect(facesReport("u", "s", [face()], [{ id: "w:copilot", file: "x", errors: ["e"], failures: [] }], []).passed).toBe(false);
    expect(facesReport("u", "s", [], [], []).passed).toBe(false);
  });
  it("names screenshot files safely", () => { expect(shotFile("acid", "Amp env / Filter", 2)).toBe("acid/Amp_env_Filter@2x.png"); });
  it("renders every entry in a static page, escaped, with no script or network reference", () => {
    const html = contactSheet([
      { module: "acid", tab: "Osc", scale: 1, file: "acid/Osc@1x.png" },
      { module: "acid", tab: "Osc", scale: 2, file: "acid/Osc@2x.png" },
      { module: "d<e>lay", tab: "face", scale: 1, file: "delay/face@1x.png" },
    ]);
    expect(html.match(/<img /g)).toHaveLength(3);
    expect(html).toContain("<h2>acid</h2>");
    expect(html).toContain("d&lt;e&gt;lay");
    expect(html).not.toMatch(/<script|https?:\/\//);
  });
});
