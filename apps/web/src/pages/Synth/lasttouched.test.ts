import { describe, expect, it } from "vitest";
import { clearLastTouched, touchTarget, useLastTouched } from "./lasttouched.ts";
import { armMidi, cancelMidiLearn, linkLastTouched, useMidiLearn, acceptLearn, installMidiLearn } from "./midilearn.ts";
describe("last touched and learn", () => {
  it("copies targets, follows the latest gesture and clears on song change", () => {
    const target = { kind: "strip" as const, owner: "lead", param: "volDb" as const };
    touchTarget(target, "Lead volume"); target.owner = "other";
    expect(useLastTouched.getState().target).toEqual({ kind: "strip", owner: "lead", param: "volDb" });
    touchTarget({ kind: "control", ref: "slider" }); expect(useLastTouched.getState().target?.kind).toBe("control");
    expect(linkLastTouched()).toBe(true); expect(useMidiLearn.getState().learning?.target).toEqual({ kind: "control", ref: "slider" });
    cancelMidiLearn(); clearLastTouched(); expect(linkLastTouched()).toBe(false);
  });
  it("learns exactly the next CC with its device; cancel prevents capture", () => {
    const calls: unknown[] = [], off = installMidiLearn((...args) => { calls.push(args); return true; }, () => {});
    armMidi({ kind: "control", ref: "slider" }); expect(acceptLearn(2, 74, "Box (2)", 97)).toBe(true);
    expect(calls[0]).toMatchObject([expect.objectContaining({ target: { kind: "control", ref: "slider" } }), "Box (2)", 2, 74, 97]);
    expect(acceptLearn(2, 75, "Keys", 12)).toBe(false);
    armMidi({ kind: "control", ref: "slider" }); cancelMidiLearn(); expect(acceptLearn(2, 74)).toBe(false); off();
  });
});
