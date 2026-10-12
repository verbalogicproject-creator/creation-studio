import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge } from "../src/bridge.ts";
import { lineClock } from "../src/instruments/acid/AcidFace.tsx";
import { auditionKey, EnvelopeGraph, envelopeKey, heldKeys, noteActionResult, StepLane } from "../src/kit/Instrument.tsx";

const spec = (id: string) => moduleSpec(id, JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, `../../../apps/web/public/wam/${id}/descriptor.json`), "utf8")));

it("DK4 #5: the next line tick uses the changed tempo and stops cleanly", () => {
  vi.useFakeTimers();
  try {
    let step = 0.125;
    const times: number[] = [];
    const start = Date.now();
    const stop = lineClock(() => times.push(Date.now() - start), () => step);
    vi.advanceTimersByTime(125);
    step = 0.25;
    vi.advanceTimersByTime(125);
    vi.advanceTimersByTime(249);
    expect(times).toEqual([0, 125, 250]);
    vi.advanceTimersByTime(1);
    expect(times).toEqual([0, 125, 250, 500]);
    stop();
    vi.advanceTimersByTime(1000);
    expect(times).toHaveLength(4);
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

it("DK4 #7: a one-beat pattern disables twelve steps with a hint and explains refused edits", async () => {
  const { bridge } = mockBridge(spec("acid"));
  bridge.context = { pattern: () => ({ id: "short", name: "Short", lengthBeats: 1, steps: 4, notes: [] }), subscribe: () => () => {} };
  const html = renderToStaticMarkup(<StepLane bridge={bridge} />);
  expect(html.match(/disabled=""/g)).toHaveLength(12);
  expect(html.match(/Past the pattern length/g)).toHaveLength(12);
  await expect(noteActionResult(false)).rejects.toThrow("pattern or note may no longer exist");
  await expect(noteActionResult(Promise.resolve(true))).resolves.toBeUndefined();
});

it("DK4 #10: Enter, Space and two fingers each release their held pitches, without repeat note-ons", () => {
  const mock = mockBridge(spec("acid"));
  const keys = heldKeys(mock.bridge.audition);
  expect(auditionKey(keys, 60, "Enter", true)).toBe(true);
  auditionKey(keys, 60, "Enter", true);
  auditionKey(keys, 64, " ", true);
  keys.press(67, "pointer:1");
  keys.press(69, "pointer:2");
  expect([...keys.held]).toEqual([60, 64, 67, 69]);
  auditionKey(keys, 60, "Enter", false);
  keys.release("pointer:1");
  expect([...keys.held]).toEqual([64, 69]);
  auditionKey(keys, 64, " ", false);
  keys.release("pointer:2");
  expect(mock.auditions.filter((n) => n.kind === "on").map((n) => n.note)).toEqual([60, 64, 67, 69]);
  expect(mock.auditions.filter((n) => n.kind === "off").map((n) => n.note)).toEqual([60, 67, 64, 69]);
  keys.press(72, "pointer:3");
  auditionKey(keys, 72, "Enter", true);
  keys.release("pointer:3");
  expect(keys.held.has(72)).toBe(true);
  keys.clear();
  expect(mock.auditions.filter((n) => n.kind === "off" && n.note === 72)).toHaveLength(1);
  expect(auditionKey(keys, 60, "Escape", true)).toBe(false);
});

it("DK4 #11: envelope handles are focusable sliders and each arrow is one clamped write, Shift finer", () => {
  const mock = mockBridge(spec("fm"));
  const params = { attack: "attack", decay: "decay", sustain: "sustain", release: "release" };
  const html = renderToStaticMarkup(<EnvelopeGraph bridge={mock.bridge} params={params} />);
  expect(html.match(/role="slider"/g)).toHaveLength(4);
  expect(html.match(/tabindex="0"/g)).toHaveLength(4);
  const before = mock.bridge.get("attack").base;
  envelopeKey(mock.bridge, params, "a", "ArrowRight");
  const normal = mock.bridge.get("attack").base - before;
  const next = mock.bridge.get("attack").base;
  envelopeKey(mock.bridge, params, "a", "ArrowRight", true);
  expect(mock.bridge.get("attack").base - next).toBeCloseTo(normal / 6);
  const sustain = mock.bridge.get("sustain").base;
  const decay = mock.bridge.get("decay").base;
  envelopeKey(mock.bridge, params, "d", "ArrowDown");
  expect(mock.bridge.get("decay").base).toBeLessThan(decay);
  expect(mock.bridge.get("sustain").base).toBe(sustain);
  envelopeKey(mock.bridge, params, "s", "ArrowDown", true);
  expect(mock.bridge.get("sustain").base).toBeCloseTo(sustain - 0.005);
  const updated = renderToStaticMarkup(<EnvelopeGraph bridge={mock.bridge} params={params} />);
  expect(updated).toContain(`aria-valuenow="${mock.bridge.get("decay").base}" aria-valuetext="Decay ${mock.bridge.get("decay").base.toFixed(3)} s"`);
  expect(updated).toContain(`aria-valuenow="${mock.bridge.get("sustain").base}" aria-valuetext="Sustain ${Math.round(mock.bridge.get("sustain").base * 100)} %"`);
  envelopeKey(mock.bridge, params, "r", "ArrowLeft");
  expect(mock.undoSteps()).toBe(5);
  expect(envelopeKey(mock.bridge, params, "a", "Enter")).toBe(false);
});
