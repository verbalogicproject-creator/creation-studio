import { describe, expect, it } from "vitest";
import { cableGeometry, cableOpacity, cablePath, portShape } from "./geometry.ts";

describe("desk cable geometry", () => {
  it("joins anchors with a deterministic curved path", () => {
    expect(cablePath({ x: 20, y: 30 }, { x: 80, y: 30 })).toBe("M 20 30 C 20 50, 80 50, 80 30");
    const g = cableGeometry({ x: 20, y: 30, window: "a" }, { x: 80, y: 30, window: "b" }, 200, 100)!;
    expect(g.ends).toEqual(["a", "b"]); expect(g.stub).toBe(false);
  });
  for (const mode of ["full", "dim", "focused", "off"] as const) {
    for (const focus of [undefined, "a", "other"]) for (const hover of [false, true]) it(`${mode}: focus ${focus}, hover ${hover}`, () => {
      const expected = mode === "off" ? 0 : hover || mode === "full" || (mode === "focused" && focus === "a") ? 1 : .45;
      expect(cableOpacity(mode, ["a", "b"], focus, hover)).toBe(expected);
    });
  }
  it("bench focus does not brighten a dangling cable", () => expect(cableOpacity("focused", [undefined, "a"])).toBe(.45));
  it("makes named-tail geometry in either direction, but none for two missing endpoints", () => {
    const a = { x: 150, y: 70, window: "a" };
    expect(cableGeometry(a, undefined, 200, 100)).toMatchObject({ a, b: { x: 98, y: 46 }, stub: true, labelAt: { x: 98, y: 46 } });
    expect(cableGeometry(undefined, a, 200, 100)).toMatchObject({ a: { x: 98, y: 46 }, b: a, stub: true, labelAt: { x: 98, y: 46 } });
    expect(cableGeometry(undefined, undefined, 200, 100)).toBeUndefined();
  });
  it("distinguishes meter, modulation and note ports", () => {
    expect(portShape("meter")).toBe("round"); expect(portShape("modulator")).toBe("hex"); expect(portShape("note")).toBe("square");
  });
});
