// The director on its own: journeys, breaks, the timeout, the cap, listeners, providers and the report, with an app's own kinds.
import { afterEach, describe, expect, it, vi } from "vitest";
import { collaborativeReport, createDirector, journeyText } from "../src/index.ts";

type Kind = "narration" | "image" | "system";
afterEach(() => { vi.useRealTimers(); });

describe("createDirector", () => {
  it("stitches stages into a journey and marks the first failure as the break", () => {
    const d = createDirector<Kind>();
    const id = d.begin("narration", "Scene 3, take 2");
    d.stage(id, "script", true); d.stage(id, "tts", false, "quota"); d.stage(id, "save", false);
    d.end(id);
    const j = d.getState().journeys[0]!;
    expect(j.broken).toBe("tts"); expect(j.done).toBe(true); expect(d.getState().broken).toBe(1);
    expect(journeyText(j)).toContain("✗ narration Scene 3, take 2  (broke at tts)");
  });
  it("closes a journey that never ends as broken, and the timeout can be turned off", () => {
    vi.useFakeTimers();
    const d = createDirector<Kind>({ timeoutMs: 100 });
    const id = d.begin("image", "Cover");
    vi.advanceTimersByTime(101);
    expect(d.getState().journeys[0]).toMatchObject({ id, done: true, broken: "end" });
    const off = createDirector<Kind>({ timeoutMs: 0 }); off.begin("image", "x"); vi.advanceTimersByTime(10_000);
    expect(off.getState().journeys[0]!.done).toBe(false);
  });
  it("keeps a capped history and tells listeners about every change", () => {
    const d = createDirector<Kind>({ maxJourneys: 5 }), seen = vi.fn();
    const un = d.subscribe(seen);
    for (let i = 0; i < 8; i++) d.event("system", `e${i}`, true);
    expect(d.getState().journeys.map((j) => j.title)).toEqual(["e3", "e4", "e5", "e6", "e7"]);
    expect(seen).toHaveBeenCalled(); un(); seen.mockClear(); d.event("system", "late", true); expect(seen).not.toHaveBeenCalled();
  });
  it("lets a permission journey wait without disabling ordinary journey deadlines", () => {
    vi.useFakeTimers();
    const d = createDirector<Kind>({ timeoutMs: 100 });
    const permission = d.begin("system", "Chrome permission", { timeoutMs: 0 });
    const ordinary = d.begin("image", "Cover");
    vi.advanceTimersByTime(30_000);
    expect(d.getState().journeys.find((j) => j.id === permission)!.done).toBe(false);
    expect(d.getState().journeys.find((j) => j.id === ordinary)!.broken).toBe("end");
    d.stage(permission, "permission", true, "Allowed"); d.end(permission);
    expect(d.getState().journeys.find((j) => j.id === permission)!.broken).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("never throws, even from a listener or for unknown ids", () => {
    const d = createDirector<Kind>(); d.subscribe(() => { throw new Error("bad listener"); });
    expect(() => d.event("system", "ok", true)).not.toThrow();
    expect(() => { d.stage("nope", "x", false); d.end("nope"); }).not.toThrow();
  });
  it("writes the collaborative report with the app's title, state, broken journeys first, then the last ones", () => {
    const d = createDirector<Kind>({ timeoutMs: 0 });
    d.registerState("story", () => ({ scene: 3 })); d.registerState("bad", () => { throw new Error("boom"); });
    const id = d.begin("narration", "Scene 3"); d.stage(id, "tts", false, "quota"); d.end(id);
    d.event("system", "saved", true);
    const r = collaborativeReport(d, { title: "Arrivals", when: new Date("2026-10-12T05:00:00Z") });
    expect(r).toContain("# Arrivals journey report");
    expect(r).toContain('story: {"scene":3}'); expect(r).toContain('bad: {"error":"boom"}');
    expect(r.indexOf("## Broken journeys (1)")).toBeLessThan(r.indexOf("## Last 2 journeys"));
  });
});

it("requires a positive safe integer history cap", () => {
  for (const maxJourneys of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) expect(() => createDirector({ maxJourneys })).toThrow(/positive safe integer/);
});
it("does not schedule a journey removed or closed by a synchronous listener", () => {
  vi.useFakeTimers();
  const d = createDirector({ maxJourneys: 1 });
  const off = d.subscribe(() => { if (d.getState().journeys.length) d.clear(); });
  d.begin("test", "removed by subscriber");
  expect(vi.getTimerCount()).toBe(0);
  off(); d.clear();
});
