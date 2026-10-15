import { beforeEach, describe, expect, it } from "vitest";
import { clearRefusals, MAX_REFUSALS, refusalId, refusalList, rememberRefusal } from "./reporters.ts";
import { collaborativeReport } from "./director.ts";
import { createSynthStore } from "../pages/Synth/store.ts";

beforeEach(() => clearRefusals());

describe("refusal ids", () => {
  it("fold digits and quoted names, so one refusal keeps one id", () => {
    expect(refusalId("Track 3 has no clip.")).toBe(refusalId("Track 4 has no clip."));
    expect(refusalId("Cannot rename \"Kick\" here")).toBe(refusalId("Cannot rename \"Bass\" here"));
    expect(refusalId("Select an instrument track")).not.toBe(refusalId("Select a clip"));
  });
  it("counts repeats with first and last time and keeps the latest words", () => {
    rememberRefusal("Track 3 has no clip.", undefined, 1000);
    rememberRefusal("Track 4 has no clip.", undefined, 2000);
    rememberRefusal("Select a clip", "pick", 1500);
    const [top, other] = refusalList();
    expect(top).toMatchObject({ count: 2, first: 1000, last: 2000, words: "Track 4 has no clip." });
    expect(other).toMatchObject({ id: "pick", count: 1 });
  });
  it("keeps a ring: the oldest id goes first", () => {
    for (let i = 0; i < MAX_REFUSALS + 5; i++) rememberRefusal(`word${"x".repeat(i)}`, `id${i}`, i);
    const ids = refusalList().map((r) => r.id);
    expect(ids).toHaveLength(MAX_REFUSALS);
    expect(ids).not.toContain("id0");
    expect(ids).toContain(`id${MAX_REFUSALS + 4}`);
  });
  it("is fed by setNotice (every repeat counts), and clearing does not count", () => {
    const store = createSynthStore();
    store.getState().setNotice("Select an instrument track before making a clip");
    store.getState().setNotice(undefined);
    store.getState().setNotice("Select an instrument track before making a clip");
    expect(store.getState().notice).toBe("Select an instrument track before making a clip");
    expect(refusalList()).toHaveLength(1);
    expect(refusalList()[0]!.count).toBe(2);
  });
  it("goes into the pasted report", () => {
    rememberRefusal("Select a clip first", undefined, Date.parse("2026-10-15T10:00:00Z"));
    const report = collaborativeReport();
    expect(report).toContain("refusals:");
    expect(report).toContain("Select a clip first");
  });
});
