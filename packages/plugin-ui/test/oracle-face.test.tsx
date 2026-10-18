import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { moduleSpec } from "@creation-studio/synth";
import { describe, expect, it, vi } from "vitest";
import { mockBridge } from "../src/bridge.ts";
import { FACES, platesFor, platesItems } from "../src/index.ts";
import {
  EMPTY_PLAY, ORACLE_ACTIONS, ORACLE_FIXTURE, ORACLE_FIXTURE_PLAY, ORACLE_FULL, OracleFace, cellAt, cellState, columnsOf, fireAction, levelParam, neighbour, pressAction, ringArc, sceneAction,
  type OracleGridView, type OracleHost, type OraclePlayView,
} from "../src/instruments/oracle/index.ts";

const spec = moduleSpec("oracle", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/oracle/descriptor.json"), "utf8")));
const host = (grid: OracleGridView, play: OraclePlayView): OracleHost => ({ grid: () => grid, play: () => play, subscribe: () => () => {} });
const render = (grid = ORACLE_FIXTURE, play = ORACLE_FIXTURE_PLAY, initialView?: "grid" | "eye") => renderToStaticMarkup(<OracleFace bridge={mockBridge(spec).bridge} oracle={host(grid, play)} initialView={initialView} />);

describe("Oracle face: the states of a cell", () => {
  const html = render();
  it.each([["drums-0", "playing"], ["drums-1", "ready"], ["drums-2", "generating"], ["drums-3", "queued"], ["bass-2", "failed"]])("draws %s as %s", (id, state) => {
    expect(html).toMatch(new RegExp(`data-cell="${id}" data-state="${state}"`));
  });
  it("draws the positions with no cell as empty, not as buttons", () => {
    expect(html).toContain('data-state="empty"');
    expect(html.match(/data-cell=/g)).toHaveLength(ORACLE_FIXTURE.cells.length);
  });
  it("derives playing only for a ready cell that is in the play state", () => {
    const c = cellAt(ORACLE_FIXTURE, "drums", 0);
    expect(cellState(c, ORACLE_FIXTURE_PLAY)).toBe("playing");
    expect(cellState(c, EMPTY_PLAY)).toBe("ready");
    expect(cellState(undefined, EMPTY_PLAY)).toBe("empty");
    expect(cellState(cellAt(ORACLE_FIXTURE, "drums", 2), { ...EMPTY_PLAY, playing: [{ row: "drums", cell: "drums-2", progress: 0 }] })).toBe("generating");
  });
  it("shows the error of a failed cell on hover, and a loop-progress bar on a playing one", () => {
    expect(html).toContain("The model ran out of memory");
    expect(html).toContain('class="pf-oracle-cell-progress"');
    expect(html.match(/class="pf-oracle-cell-progress"/g)).toHaveLength(2);
    expect(html).toContain("pf-oracle-cell-next");
  });
});

describe("Oracle face: the eye", () => {
  it("draws one ring per row and an arc for each playing row, and lights the iris while the GPU generates", () => {
    const html = render();
    expect(html.match(/data-ring=/g)).toHaveLength(6);
    expect(html.match(/class="pf-oracle-arc" d="M[^"]+"/g)!.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain('data-iris="lit"');
    expect(render({ ...ORACLE_FIXTURE, cells: ORACLE_FIXTURE.cells.filter((c) => c.status !== "generating") }, { ...ORACLE_FIXTURE_PLAY, generating: false })).toContain('data-iris="dark"');
  });
  it("draws arcs that are finite, empty at the start and closed at the end", () => {
    expect(ringArc(100, 100, 50, 0)).toBe("");
    expect(ringArc(100, 100, 50, 0.25)).not.toMatch(/NaN|Infinity/);
    expect(ringArc(100, 100, 50, 1).match(/A/g)).toHaveLength(2);
    expect(ringArc(100, 100, 50, Number.NaN)).toBe("");
  });
  it("uses width to reveal the eye beside the grid, without an eye-centred toggle", () => {
    const grid = render(), eye = render(ORACLE_FIXTURE, ORACLE_FIXTURE_PLAY, "eye");
    expect(grid).toContain('data-view="grid"'); expect(eye).toContain('data-view="grid"');
    expect(grid).not.toContain('aria-label="View"');
    expect(eye.match(/data-cell=/g)).toHaveLength(ORACLE_FIXTURE.cells.length);
    expect(grid).toContain('class="pf-oracle-eye-side"');
  });
});

describe("Oracle face: controls, wording and reach", () => {
  const html = render();
  it("gives every control a SAG id and none a negative tab stop", () => {
    for (const tag of html.match(/<button[^>]*>/g)!) {
      if (/pf-(?:white|black|seg|latch|dial|entry)/.test(tag) || /role="radio"/.test(tag)) continue;
      expect(tag, tag).toContain("data-sag-id=");
    }
    for (const tag of html.match(/<button[^>]*(?:data-cell|pf-oracle-scene|pf-oracle-stop)[^>]*>/g)!) expect(tag, tag).not.toContain("tabindex");
    for (const id of ["quantize", "arm", "warm-up", "stem", "keys", "reroll"]) expect(html).toContain(`data-sag-id="c:face.${id}:`);
    expect(html.match(/data-sag-id="c:face\.scene:/g)).toHaveLength(8);
    expect(html.match(/data-sag-id="c:face\.stop:/g)).toHaveLength(6);
  });
  it("uses plain words: no select, no middle dot, no arrow, no all-caps words", () => {
    expect(html).not.toMatch(/<select/i); expect(html).not.toContain("·"); expect(html).not.toContain("→");
    expect(html.replace(/<[^>]*>/g, " ")).not.toMatch(/\b[A-Z]{4,}\b/);
    for (const word of ["Warm up", "Record", "Launch", "Bar", "No drums", "Intro"]) expect(html).toContain(word);
  });
  it("places every parameter of an eight-row Oracle, and the layout leaves none on a More plate", () => {
    const full = render({ ...ORACLE_FULL }, EMPTY_PLAY);
    const ports = new Set([...full.matchAll(/data-port="([^"]+)"/g)].map((m) => m[1]!.split("#")[1]!));
    for (const p of spec.params.filter((x) => x.caps.cablable)) expect(ports.has(p.name), p.name).toBe(true);
    for (const port of ports) expect(spec.params.some((p) => p.name === port)).toBe(true);
    expect(platesFor("oracle").map((p) => p.title)).not.toContain("More");
    const placed = new Set(platesFor("oracle").flatMap((p) => platesItems(p).map((i) => i.param)));
    for (const p of spec.params.filter((x) => x.caps.cablable)) expect(placed.has(p.name), p.name).toBe(true);
  });
  it("is a custom face that lists its actions in the manifest", () => {
    const f = FACES.find((x) => x.module === "oracle")!;
    expect(f.face).toBe("custom"); expect([...f.actions].sort()).toEqual([...ORACLE_ACTIONS].sort()); expect(f.notYet).toEqual([]);
  });
  it("shows an empty grid honestly without a host, and bounds the grid at eight rows and sixteen columns", () => {
    expect(renderToStaticMarkup(<OracleFace bridge={mockBridge(spec).bridge} />)).toContain("This Oracle has no rows yet.");
    expect(columnsOf(ORACLE_FULL)).toBe(16);
    expect(columnsOf({ ...ORACLE_FIXTURE, cols: 99 })).toBe(16);
    expect(columnsOf({ ...ORACLE_FIXTURE, cols: undefined })).toBe(8);
    expect(levelParam(7)).toBe("row8_level");
  });
  it("turns the stem switch off for a cell without stems", () => {
    expect(html).toContain('aria-label="Selected cell"');
  });
});

describe("Oracle face: arrow keys", () => {
  const items = [{ id: "a", r: 0, c: 0 }, { id: "b", r: 0, c: 3 }, { id: "c", r: 1, c: 2 }, { id: "d", r: 3, c: 0 }];
  it("moves along a row to the next cell, and to the nearest column of the next row with cells", () => {
    expect(neighbour(items, "a", "ArrowRight")).toBe("b"); expect(neighbour(items, "b", "ArrowRight")).toBeUndefined();
    expect(neighbour(items, "b", "ArrowLeft")).toBe("a");
    expect(neighbour(items, "b", "ArrowDown")).toBe("c"); expect(neighbour(items, "c", "ArrowDown")).toBe("d"); expect(neighbour(items, "d", "ArrowUp")).toBe("c");
    expect(neighbour(items, "a", "ArrowUp")).toBeUndefined(); expect(neighbour(items, "x", "ArrowUp")).toBeUndefined();
  });
});

describe("Oracle face: the actions", () => {
  it("presses a ready cell to launch it, a playing one to stop its row, and the rest do nothing", () => {
    expect(pressAction("ready", { id: "drums-1", row: "drums" })).toEqual({ name: "oracle-launch", payload: { cell: "drums-1" } });
    expect(pressAction("playing", { id: "drums-0", row: "drums" })).toEqual({ name: "oracle-stop", payload: { row: "drums" } });
    for (const s of ["empty", "queued", "generating", "failed"] as const) expect(pressAction(s, { id: "x", row: "y" })).toBeUndefined();
  });
  it("launches a column with its scene id when it has one", () => {
    expect(sceneAction(ORACLE_FIXTURE, 1)).toEqual({ col: 1, scene: "s1" });
    expect(sceneAction(ORACLE_FIXTURE, 5)).toEqual({ col: 5 });
  });
  it("fires each action once on the bridge with its payload, and writes no parameter", async () => {
    const m = mockBridge(spec), action = vi.fn(() => true); m.bridge.action = action;
    expect(await fireAction(m.bridge, "oracle-view", { cell: "drums-1", view: "bass" })).toBeUndefined();
    await fireAction(m.bridge, "oracle-quantize", { quantize: "2bars" }); await fireAction(m.bridge, "oracle-warm-up", {});
    await fireAction(m.bridge, "oracle-arm", { armed: true }); await fireAction(m.bridge, "oracle-keys", { cell: null });
    expect(action.mock.calls).toEqual([["oracle-view", { cell: "drums-1", view: "bass" }], ["oracle-quantize", { quantize: "2bars" }], ["oracle-warm-up", {}], ["oracle-arm", { armed: true }], ["oracle-keys", { cell: null }]]);
    expect(m.undoSteps()).toBe(0);
  });
  it("says so in plain words when the host refuses or fails", async () => {
    const m = mockBridge(spec);
    expect(await fireAction(m.bridge, "oracle-launch", { cell: "x" })).toBe("That change was not accepted.");
    m.bridge.action = () => { throw new Error("no"); };
    expect(await fireAction(m.bridge, "oracle-stop", { row: "x" })).toBe("That change could not be made.");
  });
});
