// The live path's page side: which channel is armed (a pure state function, and the store that holds the wish before the audio has started), notes played
// through a fake transport (every note-on with a length has one note-off, an accent goes at full velocity), the lamp and the Dev panel's rows.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { releaseArm, useLive, wantArm } from "./audio.ts";
import { AUDITION_CAP_MS, LIVE_NOTICE, armNext, holdFor, playNote, type NoteSink } from "./arming.ts";
import { DevContent } from "./parts/DevPanel.tsx";
import { LiveLamp } from "./parts/LiveLamp.tsx";

describe("which channel is armed", () => {
  it("a view that plays a channel arms it, and the next view takes its place (only one is armed)", () => {
    let wanted: string | null = null;
    wanted = armNext(wanted, { kind: "want", channel: "bass" });
    expect(wanted).toBe("bass");
    wanted = armNext(wanted, { kind: "want", channel: "drums" });
    expect(wanted).toBe("drums");
  });
  it("a view lets go only if it is still the one: the Roll leaving after the Drums arrived does not disarm the Drums", () => {
    expect(armNext("drums", { kind: "release", channel: "bass" })).toBe("drums");
    expect(armNext("bass", { kind: "release", channel: "bass" })).toBeNull();
  });
  it("opening the Roll, switching its track, then leaving for the Mixer ends disarmed", () => {
    let w: string | null = null;
    const step = (e: Parameters<typeof armNext>[1]) => (w = armNext(w, e));
    step({ kind: "want", channel: "bass" }); // the Roll opens
    step({ kind: "release", channel: "bass" }); // the track picker changes: the effect lets go of the old one...
    step({ kind: "want", channel: "kick" }); // ...and wants the new one
    expect(w).toBe("kick");
    step({ kind: "release", channel: "kick" }); // the Roll leaves (the Mixer has nothing to play)
    expect(w).toBeNull();
    expect(armNext("x", { kind: "clear" })).toBeNull();
  });
});

describe("the store keeps the wish before the audio has started", () => {
  beforeEach(() => useLive.setState({ wanted: null, armed: null, notice: undefined }));
  it("wantArm and releaseArm change what is wanted, and a new want clears an old notice", () => {
    useLive.setState({ notice: LIVE_NOTICE });
    wantArm("bass");
    expect(useLive.getState().wanted).toBe("bass");
    expect(useLive.getState().notice).toBeUndefined();
    wantArm("drums");
    releaseArm("bass");
    expect(useLive.getState().wanted).toBe("drums");
    releaseArm("drums");
    expect(useLive.getState().wanted).toBeNull();
    expect(useLive.getState().armed).toBeNull(); // no engine: nothing is armed
  });
});

describe("notes through a transport", () => {
  const rig = (takes = true) => {
    const calls: string[] = [];
    const later: { fn: () => void; ms: number }[] = [];
    const sink: NoteSink = { noteOn: (c, n, v, a) => (calls.push(`on ${c} ${n} ${v} ${a === true}`), takes), noteOff: (c, n) => void calls.push(`off ${c} ${n}`) };
    return { calls, later, sink, schedule: (fn: () => void, ms: number) => void later.push({ fn, ms }) };
  };
  it("a note with a length is a note-on now and one note-off after it", () => {
    const r = rig();
    expect(playNote(r.sink, "bass", 45, 100, { holdMs: 200, schedule: r.schedule })).toBe(true);
    expect(r.calls).toEqual(["on bass 45 100 false"]);
    expect(r.later.map((l) => l.ms)).toEqual([200]);
    r.later[0]!.fn();
    expect(r.calls).toEqual(["on bass 45 100 false", "off bass 45"]);
  });
  it("an audition is let go after at most half a second", () => {
    const r = rig();
    playNote(r.sink, "bass", 45, 100, { holdMs: 4000, schedule: r.schedule });
    expect(r.later[0]!.ms).toBe(AUDITION_CAP_MS);
    expect(holdFor(120)).toBe(120);
    expect(holdFor(-5)).toBe(0);
  });
  it("a pad held by a finger has no timed note-off (the page sends it when the finger lifts)", () => {
    const r = rig();
    playNote(r.sink, "drums", 36, 90, { schedule: r.schedule });
    expect(r.later).toEqual([]);
    expect(r.calls).toEqual(["on drums 36 90 false"]);
  });
  it("an accented note goes at full velocity with the accent flag", () => {
    const r = rig();
    playNote(r.sink, "bass", 40, 60, { accent: true, holdMs: 100, schedule: r.schedule });
    expect(r.calls[0]).toBe("on bass 40 127 true");
  });
  it("velocity stays inside 1 to 127, and a note the engine did not take gets no note-off", () => {
    const r = rig();
    playNote(r.sink, "bass", 40, 400, { holdMs: 100, schedule: r.schedule });
    playNote(r.sink, "bass", 40, -3, { holdMs: 100, schedule: r.schedule });
    expect(r.calls.filter((c) => c.startsWith("on")).map((c) => c.split(" ")[3])).toEqual(["127", "1"]);
    const refused = rig(false);
    expect(playNote(refused.sink, "nobody", 40, 100, { holdMs: 100, schedule: refused.schedule })).toBe(false);
    expect(refused.later).toEqual([]);
  });
  it("every note-on that has a length ends with exactly one note-off, however many are played", () => {
    const r = rig();
    for (let n = 40; n < 50; n++) playNote(r.sink, "bass", n, 100, { holdMs: 150, schedule: r.schedule });
    r.later.forEach((l) => l.fn());
    expect(r.calls.filter((c) => c.startsWith("on")).length).toBe(10);
    expect(r.calls.filter((c) => c.startsWith("off")).length).toBe(10);
  });
});

describe("the lamp and the Dev panel", () => {
  beforeEach(() => useLive.setState({ wanted: null, armed: null, notice: undefined, overruns: 0, disarms: 0, lastDisarmReason: "" }));
  it("shows nothing while nothing is armed", () => {
    expect(renderToStaticMarkup(<LiveLamp />)).toBe("");
  });
  it("the Dev panel lists live armed, overruns and disarms", () => {
    const m = renderToStaticMarkup(<DevContent />);
    for (const id of ["dev.live.armed", "dev.live.overruns", "dev.live.disarms"]) expect(m).toContain(`data-ctl="${id}"`);
  });
  it("the notice is the plain sentence the brief gave", () => {
    expect(LIVE_NOTICE).toBe("The phone could not keep up; live playing is off. Tap to try again.");
  });
});
