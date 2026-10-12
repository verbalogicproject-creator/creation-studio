import { afterEach, describe, expect, it, vi } from "vitest";
import { director, useDirector } from "./director.ts";
import { gestureSensor } from "./gesture.ts";
afterEach(() => { director.clear(); vi.useRealTimers(); });
describe("panel gesture sensor", () => {
  it("joins many fader writes into one gesture, then reads a cabled value once", async () => {
    const read = vi.fn(async () => "gainDb: -3");
    const sensor = gestureSensor("Bass volume", "desk.mixer.channel:bass.volume");
    sensor.set(-12); sensor.set(-8); sensor.set(-6); await sensor.commit(true, "revision 9", read);
    expect(read).toHaveBeenCalledOnce();
    const j = useDirector.getState().journeys.at(-1)!;
    expect(j.stages.map((s) => s.name)).toEqual(["begin", "set", "commit", "engine"]);
    expect(j.stages[1]!.detail).toBe("-12 → -6"); expect(j.done).toBe(true);
    sensor.cancel(); expect(useDirector.getState().journeys).toHaveLength(1);
  });
  it("reports a refused command and cancels a lost pointer without inventing an undo step", () => {
    const refused = gestureSensor("Pan", "pan"); refused.set(0.5); refused.commit(false, "Track removed");
    expect(useDirector.getState().journeys.at(-1)!.broken).toBe("commit");
    const cancelled = gestureSensor("XY", "xy"); cancelled.set({ x: 0.2, y: 0.6 }); cancelled.cancel();
    expect(useDirector.getState().journeys.at(-1)!.stages.map((s) => s.name)).toEqual(["begin", "set", "cancel"]);
  });
});
