import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { moduleSpec } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { mockBridge } from "../src/bridge.ts";
import { KickFace, ampAt, createKickGesture, curvePath, handlePoint, KICK_FIELDS, nudgeKick, pitchAt, pitchY, PLOT, timeX, valueAt, xTime, yPitch, type KickField, type KickShape } from "../src/instruments/kick/index.ts";
import { createGestureScope } from "../src/instruments/kick/gesture-scope.ts";

const spec = moduleSpec("kick", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/kick/descriptor.json"), "utf8")));
const make = () => mockBridge(spec);
const shapeOf = (m: ReturnType<typeof make>) => Object.fromEntries(KICK_FIELDS.map((f) => [f, m.bridge.get(f).base])) as KickShape;

describe("Kick face", () => {
  it("puts both curves and five accessible handles on one glass", () => {
    const html = renderToStaticMarkup(<KickFace bridge={make().bridge} />);
    expect(html).toContain('data-face="kick"');
    expect(html).toContain('aria-label="Kick pitch sweep and amp curve"');
    expect(html.match(/data-curve=/g)).toHaveLength(2);
    expect(html.match(/data-handle=/g)).toHaveLength(5);
    expect(html).toContain("Audition keys");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("·");
    const words = html.replace(/<[^>]*>/g, " ").match(/\b[A-Z]{2,}\b/g) ?? [];
    expect(words).toEqual([]);
  });
  it("uses only editable descriptor ports and covers every visible parameter", () => {
    const m = make(), html = renderToStaticMarkup(<KickFace bridge={m.bridge} />);
    const ports = [...html.matchAll(/data-port="([^"]+)"/g)].map((p) => p[1]!.split("#")[1]!);
    expect(new Set(ports)).toEqual(new Set(["tune", "pitch_amount", "pitch_decay", "hold", "decay", "click", "click_tone", "drive", "clip", "level", "accent_gain"]));
    for (const port of ports) expect(spec.params.find((p) => p.name === port)?.caps.editable).toBe(true);
    for (const port of ["gate", "gain", "freq", "retrig", "bpm", "accent_on"]) expect(ports).not.toContain(port);
  });
  it("keeps set values and shows cable-applied values in the readout and curves", () => {
    const m = make();
    m.moveApplied("pitch_decay", 0.1);
    const html = renderToStaticMarkup(<KickFace bridge={m.bridge} />);
    expect(html).toContain("Set 0.04 s");
    expect(html).toContain(", applied 0.1 s");
    expect(html.match(/class="pf-kick-curve[^\"]*is-applied/g)).toHaveLength(2);
    expect(m.bridge.get("pitch_decay").base).toBe(0.04);
    expect(m.undoSteps()).toBe(0);
  });
  it("degrades to disabled audition keys without the audition capability", () => {
    const m = make(); m.bridge.capabilities.audition = false; m.bridge.audition = undefined;
    const html = renderToStaticMarkup(<KickFace bridge={m.bridge} />);
    expect(html).toContain("Audition keys: start the audio to play them");
  });
});

describe("Kick graph maths", () => {
  it("round trips the square-root time and logarithmic frequency axes", () => {
    for (const t of [0, 0.003, 0.04, 0.1, 0.3, 1, 2.1]) expect(xTime(timeX(t))).toBeCloseTo(t, 12);
    for (const hz of [30, 55, 90, 1000, 5760]) expect(yPitch(pitchY(hz))).toBeCloseTo(hz, 9);
    expect(xTime(-100)).toBe(0); expect(xTime(10000)).toBe(PLOT.seconds);
    expect(yPitch(-10000)).toBe(5760); expect(yPitch(10000)).toBe(30);
  });
  it("maps each handle back to its own value, including held amp decays", () => {
    const shape = { ...shapeOf(make()), hold: 0.05 };
    for (const field of KICK_FIELDS) expect(valueAt(field, handlePoint(field, shape), shape)).toBeCloseTo(shape[field], 10);
  });
  it("draws a monotonic pitch fall and an amp plateau followed by a decay", () => {
    const shape = { ...shapeOf(make()), hold: 0.025 };
    expect(pitchAt(shape, 0)).toBeCloseTo(shape.tune * 2 ** (shape.pitch_amount / 12));
    expect(pitchAt(shape, PLOT.seconds)).toBeCloseTo(shape.tune);
    expect(ampAt(shape, shape.hold)).toBe(1);
    expect(ampAt(shape, shape.hold + shape.decay)).toBeCloseTo(Math.exp(-1));
    for (let i = 1; i <= 100; i++) {
      expect(pitchAt(shape, i / 100)).toBeLessThanOrEqual(pitchAt(shape, (i - 1) / 100));
      expect(ampAt(shape, i / 100)).toBeLessThanOrEqual(ampAt(shape, (i - 1) / 100));
    }
    for (const kind of ["amp", "pitch"] as const) { const curve = curvePath(shape, kind); expect(curve).not.toMatch(/NaN|Infinity/); expect(curve.match(/[ML]/g)).toHaveLength(241); }
  });
});

describe("Kick gestures", () => {
  const direction = (field: KickField) => field === "tune" || field === "pitch_amount" ? { x: 0, y: -12 } : { x: 30, y: 0 };
  it.each(KICK_FIELDS)("commits a many-move %s drag as exactly one undo", async (field) => {
    const m = make(), shape = shapeOf(m), at = handlePoint(field, shape), delta = direction(field);
    const g = createKickGesture(m.bridge, field, shape, at);
    g.move({ x: at.x + delta.x, y: at.y + delta.y });
    g.move({ x: at.x + delta.x * 2, y: at.y + delta.y * 2 });
    expect(m.undoSteps()).toBe(0); expect(m.bridge.get(field).base).toBe(shape[field]);
    expect(m.bridge.get(field).gesture).not.toBe(shape[field]);
    expect(await g.commit()).toBe(true); expect(m.undoSteps()).toBe(1);
    expect(m.bridge.get(field).gesture).toBeUndefined();
    expect(await g.commit()).toBe(false); expect(m.undoSteps()).toBe(1);
  });
  it.each(KICK_FIELDS)("cancels %s previews, taps and a return to the starting value without undo", async (field) => {
    const m = make(), shape = shapeOf(m), at = handlePoint(field, shape), delta = direction(field);
    const g = createKickGesture(m.bridge, field, shape, at);
    g.move({ x: at.x + delta.x, y: at.y + delta.y }); g.cancel();
    g.move({ x: at.x + 100, y: at.y - 100 }); expect(await g.commit()).toBe(false);
    expect(m.bridge.get(field).base).toBe(shape[field]); expect(m.bridge.get(field).gesture).toBeUndefined();
    const tap = createKickGesture(m.bridge, field, shape, at); expect(await tap.commit()).toBe(false);
    const back = createKickGesture(m.bridge, field, shape, at); back.move({ x: at.x + delta.x, y: at.y + delta.y }); back.move(at); expect(await back.commit()).toBe(false);
    expect(m.undoSteps()).toBe(0);
  });
  it("fine dragging changes less, clamps to descriptor limits, and arrows make one undo", async () => {
    const normal = make(), fine = make(), shape = shapeOf(normal), at = handlePoint("pitch_amount", shape);
    const g = createKickGesture(normal.bridge, "pitch_amount", shape, at), f = createKickGesture(fine.bridge, "pitch_amount", shape, at);
    g.move({ x: at.x, y: at.y - 30 }); f.move({ x: at.x, y: at.y - 30 }, true);
    await g.commit(); await f.commit();
    expect(fine.bridge.get("pitch_amount").base - shape.pitch_amount).toBeLessThan(normal.bridge.get("pitch_amount").base - shape.pitch_amount);
    const m = make();
    expect(await nudgeKick(m.bridge, "pitch_decay", shapeOf(m), 6, 0)).toBe(true);
    expect(m.undoSteps()).toBe(1);
    for (const field of KICK_FIELDS) {
      const s = shapeOf(m), p = handlePoint(field, s), drag = createKickGesture(m.bridge, field, s, p);
      drag.move({ x: 10000, y: -10000 }); await drag.commit();
      const descriptor = spec.params.find((param) => param.name === field)!;
      expect(m.bridge.get(field).base).toBeGreaterThanOrEqual(descriptor.min);
      expect(m.bridge.get(field).base).toBeLessThanOrEqual(descriptor.max);
    }
  });
  it("cancels open kit and glass previews when the face closes without committing stale events", async () => {
    const m = make(), scope = createGestureScope(m.bridge);
    const g = scope.bridge.begin(["tune"]); g.set("tune", 60);
    const shape = shapeOf(m), at = handlePoint("decay", shape), glass = createKickGesture(scope.bridge, "decay", shape, at);
    glass.move({ x: at.x + 20, y: at.y });
    scope.cancel(); scope.cancel();
    expect(m.bridge.get("tune").gesture).toBeUndefined(); expect(m.bridge.get("decay").gesture).toBeUndefined();
    expect(await g.commit()).toBe(false); expect(await glass.commit()).toBe(false); expect(m.undoSteps()).toBe(0);
    const next = scope.bridge.begin(["tune"]); next.set("tune", 60); expect(await next.commit()).toBe(true); scope.cancel(); expect(m.undoSteps()).toBe(1);
  });
});
