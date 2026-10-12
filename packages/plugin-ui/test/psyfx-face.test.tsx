import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { moduleSpec, parsePsyfxSeq } from "@creation-studio/synth";
import { mockBridge } from "../src/bridge.ts";
import { seqAt } from "@creation-studio/synth";
import { PsyFxFace, beginCurveDrag, beginSeqPaint, curveValue, bendAt, readSeq, auditionStep, CURVES, LANES } from "../src/instruments/psyfx/index.ts";
import { switchSeqLane } from "../src/instruments/psyfx/model.ts";
import { Sequencer, Choices } from "../src/instruments/psyfx/PsyFxFace.tsx";
import { PSYFX_LAYOUT } from "../src/layouts/instruments.ts";
import { STATES } from "../src/kit/state.ts";

const spec = moduleSpec("psyfx", JSON.parse(readFileSync(new URL("../../../apps/web/public/wam/psyfx/descriptor.json", import.meta.url), "utf8")));
const make = () => mockBridge(spec, { address: "a" });
const render = (bridge = make().bridge) => renderToStaticMarkup(<PsyFxFace bridge={bridge} />);
afterEach(() => vi.unstubAllGlobals());

describe("the compact Psy FX face", () => {
  for (const tab of ["sources", "filter", "effects", "seq", "mod"]) it(`renders ${tab} with every real port and a fixed deck height`, () => {
    vi.stubGlobal("localStorage", { getItem: () => tab, setItem() {} });
    const html = render();
    expect(html).toContain('data-face="psyfx"');
    expect(html).toMatch(new RegExp(`role="tabpanel"[^>]*data-panel="${tab}" tabindex="0" style="height:350px"`));
    const ports = [...new Set([...html.matchAll(/data-port="a#([^"]+)"/g)].map((m) => m[1]!))].sort();
    expect(ports).toEqual(spec.params.filter((p) => p.caps.editable && !p.caps.noteDriven && !p.caps.hostOwned && !p.caps.readOnly).map((p) => p.name).sort());
    expect(ports).toEqual([...new Set(PSYFX_LAYOUT.plates.flatMap((p) => p.items?.map((i) => i.param) ?? []))].sort());
    expect(html).not.toContain("<select"); expect(html).not.toContain("·");
    expect(html.replace(/<[^>]*>/g, " ")).not.toMatch(/\b[A-Z]{4,}\b/);
    expect(html).toContain('aria-label="Audition keys"');
    expect(html).toContain('aria-label="Time and output"');
    expect([...html.matchAll(/data-stage="([^"]+)"/g)].map((m) => m[1])).toEqual(["phaser", "flanger", "chorus", "shifter", "comb_vox"]);

    expect(html.match(/class="pf-fx-handle-place/g)).toHaveLength(15);
  });
  for (const state of STATES) it(`passes the state matrix in ${state}`, () => {
    const html = renderToStaticMarkup(<PsyFxFace bridge={make().bridge} state={state} />);
    expect(html).toContain(`data-state="${state}"`); expect(html).toContain(`is-${state}`);
    if (state === "disabled") { expect(html).toContain('aria-disabled="true"'); expect(html).toContain('pf-fx-handle" role="slider" disabled=""'); }
  });
  it("draws cable-applied sweeps separately and keeps the set readout", () => {
    const m = make(); m.moveApplied("pitch_start", 5); m.moveModulation("pitch_start", { cables: 1 });
    const html = render(m.bridge);
    expect(html).toContain("Set Pitch 0 st to 24 st"); expect(html).toContain(", applied 5 st to 24 st");
    expect(html).toContain('class="pf-fx-applied"');
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(render(m.bridge)).not.toContain('class="pf-fx-applied"');
  });
  it("disables pattern painting in a host without context and disables audition without support", () => {
    const b = make().bridge; delete b.context; delete b.audition; b.capabilities.audition = false;
    const html = render(b); expect(html).toContain("Pattern editing is unavailable in this host"); expect(html).toContain("Audition keys: start the audio to play them");
  });
  it("does not claim a preset Length is selected when the host supplies another legal length", async () => {
    const m = make(); await m.bridge.set("length", 0.5);
    const html = renderToStaticMarkup(<Choices bridge={m.bridge} param="length" label="Length" options={["1 bar", "2 bars"]} values={[1, 2]} />);
    expect(html).not.toContain('aria-checked="true"'); expect(html).toContain('tabindex="0"');
    expect(html).toMatch(/role="radiogroup"[^>]*aria-label="Length"/);
    expect(html).toContain('data-sag-id="p:a#length"');
  });
  it("exposes FX2 sequencer sources on real route IDs", async () => {
    const m = make(); await m.bridge.set("mod1_source", 5); await m.bridge.set("mod2_source", 6); await m.bridge.set("mod3_source", 7);
    const html = render(m.bridge);
    for (const lane of ["pitch", "filter", "FX depth"]) expect(html.includes(`Step sequencer ${lane}`)).toBe(true);
  });
  it("uses real, non-contiguous Steps values and whole tone-shape values", async () => {
    const m = make(); await m.bridge.set("seq_steps", 32); await m.bridge.set("tone_shape", 2);
    expect(renderToStaticMarkup(<Choices bridge={m.bridge} param="seq_steps" label="Steps" options={["16", "32", "64"]} values={[16, 32, 64]} />)).toMatch(/aria-checked="true"[^>]*>32</);
    expect(renderToStaticMarkup(<Choices bridge={m.bridge} param="tone_shape" label="Shape" options={["Sine", "Triangle", "Saw"]} values={[0, 1, 2]} />)).toMatch(/aria-checked="true"[^>]*>Saw</);
  });
});

describe("curve gestures and DSP meaning", () => {
  for (const c of CURVES) for (const handle of ["start", "end", "bend"] as const) it(`${c.id} ${handle}: several moves are one undo, cancel/click are none`, async () => {
    const m = make(), begin = vi.spyOn(m.bridge, "begin"), param = `${c.id}_${handle}`;
    const before = m.bridge.get(param).base, drag = beginCurveDrag(m.bridge, c.id, handle);
    drag.move(-12); drag.move(24); drag.move(-8);
    expect(begin).toHaveBeenCalledTimes(1); expect(begin).toHaveBeenCalledWith([param]);
    expect(m.undoSteps()).toBe(0); expect(await drag.end()).toBe(true); expect(m.undoSteps()).toBe(1);
    expect(m.bridge.get(param).base).not.toBe(before);
    const value = m.bridge.get(param).base, cancel = beginCurveDrag(m.bridge, c.id, handle); cancel.move(30); cancel.cancel();
    expect(m.bridge.get(param).base).toBe(value); expect(m.bridge.get(param).gesture).toBeUndefined();
    expect(await beginCurveDrag(m.bridge, c.id, handle).end()).toBe(false); expect(m.undoSteps()).toBe(1);
  });
  it("uses the rational Faust bend and linear Hz interpolation, reverses untouched Downlifter endpoints and loops Texture", async () => {
    const m = make();
    expect(bendAt(0, 1)).toBe(0); expect(bendAt(1, -1)).toBe(1); expect(bendAt(0.5, 0)).toBe(0.5);
    expect(curveValue(m.bridge, "cutoff", 0.5)).toBe(6100);
    await m.bridge.set("cutoff_bend", 0.6); expect(curveValue(m.bridge, "cutoff", 0.5)).toBeCloseTo(200 + 11800 * 0.5 / (1 - 0.6 * 0.475));
    await m.bridge.set("mode", 1); expect(curveValue(m.bridge, "pitch", 0)).toBe(24); expect(curveValue(m.bridge, "pitch", 1)).toBe(0);
    await m.bridge.set("pitch_start", 3); expect(curveValue(m.bridge, "pitch", 0)).toBe(3);
    await m.bridge.set("mode", 4); expect(curveValue(m.bridge, "pitch", 0)).toBe(3); expect(curveValue(m.bridge, "pitch", 0.5)).toBe(24); expect(curveValue(m.bridge, "pitch", 1)).toBe(3);
  });
});

describe("sequencer lanes", () => {
  it("switches every lane as view state and cancels the previous unfinished paint", async () => {
    const m = make();
    for (let i = 0; i < LANES.length; i++) {
      const previous = beginSeqPaint(m.bridge, "pitch"); previous.move(0, 1);
      expect(switchSeqLane(i, previous)).toBe(LANES[i]!.id);
      expect(await previous.end()).toBe(false);
    }
    expect(m.seqActions).toHaveLength(0); expect(m.undoSteps()).toBe(0);
  });
  for (const lane of LANES) it(`${lane.label}: selected lane renders and paints only that lane, once per drag`, async () => {
    const m = make(), before = readSeq(m.bridge), action = vi.spyOn(m.bridge, "action"), listener = vi.fn(); m.bridge.context!.subscribe(listener);
    const html = renderToStaticMarkup(<Sequencer bridge={m.bridge} disabled={false} initialLane={lane.id} fault={() => {}} />);
    expect(html).toContain(`aria-label="${lane.label} steps: drag across to draw"`);
    expect(html.match(new RegExp(`aria-label="${lane.label} step [0-9]+"`, "g"))).toHaveLength(16);
    const drag = beginSeqPaint(m.bridge, lane.id); drag.move(1, 0.8); drag.move(5, 0.2); drag.move(6, 0.4);
    expect(action).not.toHaveBeenCalled(); expect(readSeq(m.bridge)).toEqual(before);
    expect(await drag.end()).toBe(true); expect(await drag.end()).toBe(false);
    expect(action).toHaveBeenCalledTimes(1); expect(action.mock.calls[0]![0]).toBe("seq"); expect(m.undoSteps()).toBe(1); expect(listener).toHaveBeenCalledTimes(1);
    const after = readSeq(m.bridge);
    for (const other of LANES.filter((l) => l.id !== lane.id)) expect(after.lanes[other.id]).toEqual(before.lanes[other.id]);
    expect(after.lanes[lane.id][3]).toBeCloseTo(lane.id === "pitch" ? 0 : 0.5);
    expect(Object.isFrozen(m.bridge.context!.seq!())).toBe(true);
  });
  it("cancel and an unchanged click leave no action; 64-step edits and timing survive", async () => {
    const m = make(), action = vi.spyOn(m.bridge, "action");
    const cancel = beginSeqPaint(m.bridge, "gate"); cancel.move(2, 0.9); cancel.cancel(); expect(await cancel.end()).toBe(false);
    const click = beginSeqPaint(m.bridge, "pitch"); click.move(0, 0.5); expect(await click.end()).toBe(false); expect(action).not.toHaveBeenCalled();
    await m.bridge.set("seq_steps", 64); await m.bridge.set("seq_rate", 4); await m.bridge.set("seq_swing", 0.3);
    const p = beginSeqPaint(m.bridge, "gate"); p.move(63, 1); expect(await p.end()).toBe(true);
    expect(readSeq(m.bridge)).toMatchObject({ steps: 64, rate: "1/16T", swing: 0.3 });
    expect(readSeq(m.bridge).lanes.prob).toEqual(Array(64).fill(1));
    const html = render(m.bridge); expect(html.match(/class="pf-fx-cell/g)).toHaveLength(64); expect(html).toContain("is-rest");
  });
  it("refused seq actions return false and never mutate the supplied context", async () => {
    const m = make(), before = readSeq(m.bridge); m.bridge.action = () => false;
    const p = beginSeqPaint(m.bridge, "fx"); p.move(1, 1); expect(await p.end()).toBe(false); expect(readSeq(m.bridge)).toEqual(before);
  });
  it("the held-key visual phase starts at zero, respects swing, rate and wrap", () => {
    const p = parsePsyfxSeq({ steps: 16, rate: "1/16", swing: 0.5 });
    expect(auditionStep(p, 0, 120)).toBe(0); expect(auditionStep(p, 0.15, 120)).toBe(0); expect(auditionStep(p, 0.2, 120)).toBe(1);
    expect(auditionStep(p, 0.25, 120)).toBe(2); expect(auditionStep(p, 2, 120)).toBe(0);
  });
  it("the visual phase is the engine's seqAt, including its beat bias at a step edge", () => {
    const p = parsePsyfxSeq({ steps: 16, rate: "1/8", swing: 0.3 });
    for (const beat of [0, 0.5 - 5e-11, 0.5, 0.65, 0.8, 1 - 5e-11, 1.75, 7.9999999999]) expect(auditionStep(p, beat * 60 / 145, 145)).toBe(seqAt(p, beat, 145, 0).step);
  });
});
