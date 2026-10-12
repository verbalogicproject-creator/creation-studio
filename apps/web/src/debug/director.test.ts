// The console director's contract: journeys, breaks, the timeout, the cap, state providers and the collaborative report.
import { afterEach, describe, expect, it, vi } from "vitest";
import { collaborativeReport, director, JOURNEY_TIMEOUT_MS, journeyText, MAX_JOURNEYS, useDirector } from "./director.ts";

afterEach(() => { director.clear(); vi.useRealTimers(); });

describe("the console director", () => {
  it("stitches stages into one journey and marks the first failing stage as the break", () => {
    const id = director.begin("note", "Note 60 vel 92");
    director.stage(id, "router", true, "passes");
    director.stage(id, "worklet", false, "not armed (0 quanta)");
    director.stage(id, "output", false, "-120 dBFS");
    director.end(id);
    const j = useDirector.getState().journeys.at(-1)!;
    expect(j.stages.map((s) => s.name)).toEqual(["router", "worklet", "output"]);
    expect(j.broken).toBe("worklet");
    expect(j.done).toBe(true);
    expect(useDirector.getState().broken).toBe(1);
    expect(journeyText(j)).toContain("✗ note Note 60 vel 92  (broke at worklet)");
    expect(journeyText(j)).toMatch(/✗ worklet\s+\d+ ms {2}not armed/);
  });
  it("closes a journey that never ends as broken, after the timeout", () => {
    vi.useFakeTimers();
    const id = director.begin("gesture", "Cutoff drag");
    director.stage(id, "begin", true);
    vi.advanceTimersByTime(JOURNEY_TIMEOUT_MS + 1);
    const j = useDirector.getState().journeys.find((x) => x.id === id)!;
    expect(j.done).toBe(true); expect(j.broken).toBe("end");
  });
  it("keeps the history capped", () => {
    for (let i = 0; i < MAX_JOURNEYS + 15; i++) director.event("system", `e${i}`, true);
    expect(useDirector.getState().journeys).toHaveLength(MAX_JOURNEYS);
    expect(useDirector.getState().journeys.at(-1)!.title).toBe(`e${MAX_JOURNEYS + 14}`);
  });
  it("never throws from a reporter, and ignores stages for unknown ids", () => {
    expect(() => director.stage("nope", "x", false)).not.toThrow();
    expect(() => director.end("nope")).not.toThrow();
  });
  it("writes the collaborative report: state from providers, broken journeys first, then the last ones", () => {
    const off = director.registerState("live", () => ({ armed: "bass", mode: "light", workletArmed: false }));
    director.registerState("bad", () => { throw new Error("boom"); });
    const id = director.begin("note", "Note 48"); director.stage(id, "worklet", false, "not armed"); director.end(id);
    director.event("arm", "Armed Bass (light)", true);
    const r = collaborativeReport({ when: new Date("2026-10-12T05:00:00Z"), where: "desk" });
    expect(r).toContain("# Creation Studio journey report");
    expect(r).toContain('live: {"armed":"bass","mode":"light","workletArmed":false}');
    expect(r).toContain('bad: {"error":"boom"}');
    expect(r.indexOf("## Broken journeys (1)")).toBeLessThan(r.indexOf("## Last"));
    expect(r).toContain("✗ note Note 48  (broke at worklet)");
    off();
    expect(collaborativeReport()).not.toContain('"armed":"bass"');
  });
});
