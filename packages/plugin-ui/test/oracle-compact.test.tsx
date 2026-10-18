import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { moduleSpec } from "@creation-studio/synth";
import { describe, expect, it, vi } from "vitest";
import { mockBridge } from "../src/bridge.ts";
import { ParamMenu } from "../src/kit/ParamMenu.tsx";
import type { ParamBridge } from "../src/bridge.ts";
import { CompactSlider, compactSliderGesture, STATES } from "../src/kit/index.ts";
import { OracleFace, ORACLE_FIXTURE, ORACLE_FIXTURE_PLAY, EMPTY_PLAY, type OracleGridView } from "../src/instruments/oracle/index.ts";

// Capture the actual React event props while rendering with the server renderer: no browser or extra DOM dependency.
const { elements } = vi.hoisted(() => ({ elements: [] as { type: unknown; props: Record<string, unknown> }[] }));
vi.mock("react/jsx-runtime", async (original) => {
  const runtime = await original<typeof import("react/jsx-runtime")>();
  const capture = (factory: typeof runtime.jsx): typeof runtime.jsx => (type, props, key) => {
    elements.push({ type, props: props as Record<string, unknown> });
    return factory(type, props, key);
  };
  return { ...runtime, jsx: capture(runtime.jsx), jsxs: capture(runtime.jsxs) };
});
vi.mock("react/jsx-dev-runtime", async (original) => {
  const runtime = await original<typeof import("react/jsx-dev-runtime")>();
  return { ...runtime, jsxDEV: (...args: Parameters<typeof runtime.jsxDEV>) => {
    elements.push({ type: args[0], props: args[1] as Record<string, unknown> });
    return runtime.jsxDEV(...args);
  } };
});
const spec = moduleSpec("oracle", JSON.parse(readFileSync(new URL("../../../apps/web/public/wam/oracle/descriptor.json", import.meta.url), "utf8")));
function render(grid: OracleGridView = ORACLE_FIXTURE, play = ORACLE_FIXTURE_PLAY) {
  elements.length = 0;
  const mock = mockBridge(spec), action = vi.fn(() => true);
  mock.bridge.action = action;
  const html = renderToStaticMarkup(<OracleFace bridge={mock.bridge} oracle={{ grid: () => grid, play: () => play, subscribe: () => () => {} }} />);
  return { html, action };
}
function event(props: Record<string, unknown>, name: string, value?: unknown) {
  const handler = props[name];
  expect(handler, name).toBeTypeOf("function");
  (handler as (value?: unknown) => void)(value);
}

describe("Oracle compact face", () => {
  it("draws every cell state with full labels and loop progress along the bottom", () => {
    const { html } = render();
    for (const state of ["empty", "ready", "playing", "queued", "generating", "failed"]) expect(html).toContain(`data-state="${state}"`);
    expect(html).toContain('class="pf-oracle-cell-progress" style="width:25%"');
    expect(html).toContain("waiting for the GPU");
    expect(html).toContain("launch queued for the next boundary");
    expect(html).toContain('aria-label="Drums, column 8: empty"');
    expect(html).not.toContain('class="pf-oracle-cell-arc"');
  });
  it("shows measured BPM/key and recipe in the selected strip; its re-roll dispatches the cell id", () => {
    const bass = ORACLE_FIXTURE.cells.find((c) => c.id === "bass-0")!;
    const { html, action } = render({ ...ORACLE_FIXTURE, cells: [bass] });
    expect(html).toContain("145.1 BPM, A minor, ace-turbo, 8 bars");
    const button = elements.find((e) => String(e.props["data-sag-id"]).startsWith("c:face.reroll:"))!;
    event(button.props, "onClick");
    expect(action.mock.calls).toEqual([["oracle-reroll", { cell: "bass-0" }]]);
  });
  it("shows the selected failure reason and keeps re-roll available", () => {
    const failed = ORACLE_FIXTURE.cells.find((c) => c.status === "failed")!;
    const { html, action } = render({ ...ORACLE_FIXTURE, cells: [failed] });
    expect(html).toContain(`title="${failed.error}" role="status"`);
    expect(html).toContain("pf-oracle-inspector is-failed");
    const button = elements.find((e) => String(e.props["data-sag-id"]).startsWith("c:face.reroll:"))!;
    expect(button.props.disabled).toBe(false);
    event(button.props, "onClick");
    expect(action).toHaveBeenCalledWith("oracle-reroll", { cell: failed.id });
  });
  it("draws the key strip only while keys mode is enabled, and hides re-roll while a cell generates", () => {
    expect(render().html).not.toContain('class="pf-keys');
    expect(render({ ...ORACLE_FIXTURE, keysCell: "bass-0" }).html).toContain('class="pf-keys');
    render({ ...ORACLE_FIXTURE, cells: [ORACLE_FIXTURE.cells.find((c) => c.status === "generating")!] });
    expect(elements.find((e) => String(e.props["data-sag-id"]).startsWith("c:face.reroll:"))!.props.disabled).toBe(true);
  });
  it("disables re-roll during a take so its snapshotted cell audio cannot be replaced", () => {
    const { html } = render(ORACLE_FIXTURE, { ...ORACLE_FIXTURE_PLAY, armed: true });
    expect(html).toContain("Stop recording before re-rolling a cell");
    expect(elements.find((e) => String(e.props["data-sag-id"]).startsWith("c:face.reroll:"))!.props.disabled).toBe(true);
  });
  it("declares the 420 px compact geometry and reveals the eye beside sixteen columns at 960 px", () => {
    const css = readFileSync(new URL("../src/instruments/oracle/oracle-face.css", import.meta.url), "utf8");
    expect(css).toContain("min-width: 420px");
    expect(css).toContain("max-width: 960px");
    expect(css).toContain("container-type: inline-size");
    expect(css).toContain("@container (min-width: 940px)"); // 960 minus the face's horizontal padding.
    expect(css).toContain(".pf-oracle-eye-side { display: none;");
    expect(css).toContain("grid-template-columns: minmax(0, 1fr) 200px");
    expect(css).toContain("height: 26px");
    expect(css).toContain("border: 1px dashed");
    expect(css).toContain("prefers-reduced-motion");
    expect(renderToStaticMarkup(<OracleFace bridge={mockBridge(spec).bridge} oracle={{ grid: () => ({ ...ORACLE_FIXTURE, cells: ORACLE_FIXTURE.cells.filter((c) => c.status !== "generating") }), play: () => EMPTY_PLAY, subscribe: () => () => {} }} />)).not.toContain("pf-oracle-head-iris is-lit");
  });
});

function slider() {
  const m = mockBridge(spec), original = m.bridge.begin, begin = vi.spyOn(m.bridge, "begin");
  const gestures: { set: ReturnType<typeof vi.spyOn>; commit: ReturnType<typeof vi.spyOn>; cancel: ReturnType<typeof vi.spyOn> }[] = [];
  begin.mockImplementation((...args) => {
    const g = original(...args);
    gestures.push({ set: vi.spyOn(g, "set"), commit: vi.spyOn(g, "commit"), cancel: vi.spyOn(g, "cancel") });
    return g;
  });
  return { m, begin, gestures, controller: compactSliderGesture(m.bridge, "row1_level") };
}

describe("CompactSlider gestures and accessibility", () => {
  it("supports a 0 dB detent at 75 percent while retaining the full parameter range", async () => {
    const m = mockBridge(spec), controller = compactSliderGesture(m.bridge, "row1_level", .75);
    const html = renderToStaticMarkup(<CompactSlider bridge={m.bridge} param="row1_level" defaultPosition={.75} />);
    expect(html).toContain('class="pf-compact-detent" style="left:75%"');
    const up = controller.drag(100); up.move(25); await up.end();
    expect(m.bridge.get("row1_level").base).toBe(6);
    await controller.reset(); const down = controller.drag(100); down.move(-75); await down.end();
    expect(m.bridge.get("row1_level").base).toBe(-60);
  });
  it("all six kit states preserve ARIA, the parameter port and legends", () => {
    for (const state of STATES) {
      const html = renderToStaticMarkup(<CompactSlider bridge={mockBridge(spec).bridge} param="row1_level" label="Drums level" state={state} width={38} />);
      expect(html).toContain(`data-state="${state}"`);
      expect(html).toContain('role="slider"'); expect(html).toContain('aria-orientation="horizontal"');
      expect(html).toContain('aria-label="Drums level"'); expect(html).toContain('aria-valuetext="0 dB"');
      expect(html).toContain('data-port=');
      if (state === "disabled") expect(html).toContain('aria-disabled="true"');
    }
  });
  it("one horizontal drag has one begin/commit; Shift is ten times finer", async () => {
    const { m, begin, gestures, controller } = slider();
    const drag = controller.drag(100); drag.move(-10); await drag.end(); await drag.end();
    expect(begin).toHaveBeenCalledTimes(1); expect(gestures[0]!.set).toHaveBeenCalledTimes(1); expect(gestures[0]!.commit).toHaveBeenCalledTimes(1);
    const coarse = m.bridge.get("row1_level").base;
    await controller.reset(); const fine = controller.drag(100); fine.move(-10, true); await fine.end();
    expect(Math.abs(m.bridge.get("row1_level").base)).toBeCloseTo(Math.abs(coarse) / 10);
  });
  it("wheel, reset and keyboard gestures each begin, set and commit once", async () => {
    const { controller, begin, gestures, m } = slider();
    await controller.step(-1); await controller.reset(); await controller.key("ArrowLeft"); await controller.key("ArrowRight", true);
    await controller.key("PageDown"); await controller.key("PageUp"); await controller.key("Home"); await controller.key("End");
    expect(begin).toHaveBeenCalledTimes(8);
    for (const g of gestures) { expect(g.set).toHaveBeenCalledTimes(1); expect(g.commit).toHaveBeenCalledTimes(1); }
    expect(m.bridge.get("row1_level").base).toBe(spec.params.find((p) => p.name === "row1_level")!.max);
    expect(controller.key("Tab")).toBeUndefined();
    await controller.key("End"); expect(begin).toHaveBeenCalledTimes(8);
  });
  it("cancels a drag without a commit, and shows set versus applied in the hover chip", () => {
    const { controller, m, gestures } = slider(), drag = controller.drag(38);
    drag.move(-10); drag.cancel(); expect(m.bridge.get("row1_level").base).toBe(0);
    expect(gestures[0]!.commit).not.toHaveBeenCalled(); expect(gestures[0]!.cancel).toHaveBeenCalledTimes(1);
    m.moveApplied("row1_level", -6);
    expect(renderToStaticMarkup(<CompactSlider bridge={m.bridge} param="row1_level" />)).toContain("applied −6 dB");
  });
  it("wires actual pointer, keyboard and reset handlers to the gesture controller", async () => {
    const { m, begin, gestures } = slider(); elements.length = 0;
    renderToStaticMarkup(<CompactSlider bridge={m.bridge} param="row1_level" />);
    const props = elements.find((e) => e.props.role === "slider")!.props;
    const target = { focus: vi.fn(), getBoundingClientRect: () => ({ width: 38 }), setPointerCapture: vi.fn() };
    event(props, "onPointerDown", { button: 0, clientX: 100, currentTarget: target, preventDefault() {} });
    event(props, "onPointerMove", { clientX: 95, shiftKey: true }); event(props, "onPointerUp"); event(props, "onLostPointerCapture");
    event(props, "onDoubleClick");
    event(props, "onKeyDown", { key: "Home", preventDefault() {}, stopPropagation() {} });
    await Promise.resolve();
    expect(begin).toHaveBeenCalledTimes(3);
    for (const g of gestures) expect(g.commit).toHaveBeenCalledTimes(1);
  });
  it("offers exact values through the actual ParamMenu bridge, alongside host link/automation entries", async () => {
    const mock = mockBridge(spec), run = vi.fn(async () => true);
    mock.bridge.menu = { items: () => [{ id: "link", label: "Link" }], run };
    elements.length = 0;
    renderToStaticMarkup(<CompactSlider bridge={mock.bridge} param="row1_level" />);
    const bridge = elements.find((e) => e.type === ParamMenu)!.props.bridge as ParamBridge;
    expect(bridge.menu!.items("row1_level").map((i) => i.label)).toEqual(["Type a value", "Link"]);
    expect(await bridge.menu!.run("row1_level", "compact-value")).toBe(true);
    expect(run).not.toHaveBeenCalled();
    await bridge.menu!.run("row1_level", "link"); expect(run).toHaveBeenCalledWith("row1_level", "link");
    const context = elements.find((e) => e.props["data-param-port"])!.props;
    const preventDefault = vi.fn(), stopPropagation = vi.fn();
    event(context, "onContextMenu", { clientX: 10, clientY: 20, target: {}, preventDefault, stopPropagation });
    expect(preventDefault).toHaveBeenCalledOnce(); expect(stopPropagation).toHaveBeenCalledOnce();
  });
});
