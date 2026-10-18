import { describe, expect, it, vi } from "vitest";
import { createMeterLoop } from "./meters.ts";
import type { MeterSource } from "../../pages/Synth/meters.ts";

function rig() {
  let next = 0;
  const frames = new Map<number, (now: number) => void>();
  const sample = vi.fn(() => ({ left: 0.5, right: 0.25 }));
  const push = vi.fn();
  const sources = ["kick", "bass", "drums"].map((id) => ({ key: id, source: { kind: "strip", target: { kind: "strip", channel: id, param: "gainDb" } } as MeterSource }));
  const loop = createMeterLoop(sources, { request: (fn) => { frames.set(++next, fn); return next; }, cancel: (id) => { frames.delete(id); }, sample, push });
  const tick = (now: number) => { const [id, fn] = [...frames][0]!; frames.delete(id); fn(now); };
  return { loop, frames, sample, push, tick };
}

describe("one mixer animation loop", () => {
  it("reads all strips once per frame, caps updates, and never creates a loop per strip", () => {
    const r = rig();
    expect(r.frames.size).toBe(0);
    r.loop.setActive(true);
    r.loop.setActive(true);
    expect(r.frames.size).toBe(1);
    r.tick(0);
    expect(r.sample).toHaveBeenCalledTimes(3);
    expect(Object.keys(r.push.mock.calls[0]![0])).toEqual(["kick", "bass", "drums"]);
    r.tick(16);
    expect(r.sample).toHaveBeenCalledTimes(3);
    r.tick(34);
    expect(r.sample).toHaveBeenCalledTimes(6);
    expect(r.frames.size).toBe(1);
    r.loop.setActive(false);
  });

  it("stops and clears readings on hide/audio stop/unmount, then resumes with fresh peaks", () => {
    const r = rig();
    r.loop.setActive(true);
    r.tick(0);
    r.loop.setActive(false);
    expect(r.frames.size).toBe(0);
    expect(r.push).toHaveBeenLastCalledWith({});
    const count = r.sample.mock.calls.length;
    r.loop.setActive(false);
    expect(r.sample).toHaveBeenCalledTimes(count);
    r.sample.mockReturnValue({ left: 0.01, right: 0.01 });
    r.loop.setActive(true);
    r.tick(1);
    expect(r.push.mock.calls.at(-1)![0].kick.db).toBeLessThan(-30);
    r.loop.setActive(false);
    expect(r.frames.size).toBe(0);
  });
});

describe("the meter store (Wave 3, the frame budget)", () => {
  it("wakes only the meters whose reading changed", async () => {
    const { createMeterStore } = await import("./meters.ts");
    const store = createMeterStore(), woke: string[] = [];
    store.subscribe("a", () => woke.push("a")); store.subscribe("b", () => woke.push("b"));
    store.push({ a: { kind: "level", db: -6, fill: 0.5, clip: false }, b: undefined });
    store.push({ a: { kind: "level", db: -6, fill: 0.5, clip: false }, b: undefined }); // the same numbers: nobody wakes
    store.push({ a: { kind: "level", db: -3, fill: 0.6, clip: false }, b: undefined });
    expect(woke).toEqual(["a", "a"]);
    expect(store.get("a")).toMatchObject({ db: -3 });
  });
});
