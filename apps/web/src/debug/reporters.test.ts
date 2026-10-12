import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { director, journeyText, useDirector } from "./director.ts";
import { cableJourney, completeTake, noteInput, noteTail } from "./reporters.ts";
const last = () => useDirector.getState().journeys.at(-1)!;
beforeEach(() => { director.clear(); vi.useFakeTimers(); });
afterEach(() => { director.clear(); vi.useRealTimers(); });
describe("signal path sensors", () => {
  it("finds a silent light worklet even when noteOn was accepted, and silence stays informational", async () => {
    const id = noteInput("Launchkey, channel 1, note 60, velocity 100");
    director.stage(id, "track", true, "Acid, light, auto-armed");
    director.stage(id, "engine", true); director.stage(id, "transport", true);
    const live = { armed: "acid", mode: "light" as const, workletArmed: false, quanta: 0 };
    const pending = noteTail(id, live, () => live, async () => "Master peak -∞ dBFS");
    await vi.advanceTimersByTimeAsync(100); await pending;
    expect(last().stages.map((s) => s.name)).toEqual(["input", "router", "track", "engine", "transport", "worklet", "output"]);
    expect(last().broken).toBe("worklet"); expect(journeyText(last())).toMatch(/✗ worklet.*not armed, 0 quanta/);
    expect(last().stages.at(-1)?.ok).toBeNull();
  });
  it("requires rising quanta and checks shared monitoring separately", async () => {
    for (const mode of ["light", "shared"] as const) {
      const before = { armed: "bass", mode, workletArmed: true, quanta: 10 };
      const id = noteInput(mode);
      const pending = noteTail(id, before, () => ({ ...before, quanta: 11, monitoring: true }), async () => "quiet");
      await vi.advanceTimersByTimeAsync(100); await pending;
      expect(last().broken).toBeUndefined();
    }
    const live = { armed: "bass", mode: "light" as const, workletArmed: true, quanta: 10 };
    const pending = noteTail(noteInput("stalled"), live, () => live, async () => "quiet");
    await vi.advanceTimersByTimeAsync(100); await pending; expect(last().broken).toBe("worklet");
  });
  it("checks the intended light path after arming failed instead of calling it shared monitoring", async () => {
    const before = { armed: null, mode: "shared" as const, workletArmed: false, quanta: 0 };
    const pending = noteTail(noteInput("auto-arm failed"), before, () => before, async () => "quiet", { channel: "bass", mode: "light" });
    await vi.advanceTimersByTimeAsync(100); await pending;
    expect(last().broken).toBe("worklet");
    expect(last().stages.at(-2)?.detail).toContain("not armed, 0 quanta");
  });
  it("records the router refusal before any engine work", () => {
    noteInput("other keyboard", false, "Input filter refused this device");
    expect(last()).toMatchObject({ done: true, broken: "router" });
    expect(last().stages.map((s) => s.name)).toEqual(["input", "router"]);
  });
  it("preserves cable legality refusal and the two endpoints", () => {
    cableJourney("LFO", "Cutoff", false, "A cable cannot target itself");
    expect(last().stages.map((s) => s.name)).toEqual(["source", "target", "legal", "commit"]);
    expect(last().broken).toBe("legal"); expect(journeyText(last())).toContain("A cable cannot target itself");
  });
  it("reports a long take on completion without a lost-stage timeout", () => {
    const take = { channel: "acid", arm: "shared", countIn: "4 beats", notes: 12, started: Date.now() };
    vi.advanceTimersByTime(10000); completeTake(take, true, "One envelope accepted, revision 8");
    expect(last().kind).toBe("record"); expect(last().done).toBe(true); expect(last().broken).toBeUndefined();
    expect(last().stages.map((s) => s.name)).toEqual(["arm", "count-in", "notes", "write"]);
    expect(last().stages[2]?.detail).toContain("12 note-ons in 10000 ms");
  });
});
