// The session (P2.1): views read it field by field, and the rest of the app sees its playback through the dock's lamp.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { useSessionLamp } from "../../sessionLamp.ts";
import { useAudio } from "./audio.ts";
import { session } from "./session.ts";

describe("the session", () => {
  it("drives the dock's lamp from the transport, with a Stop that reaches the session", () => {
    useAudio.setState({ playing: true });
    expect(useSessionLamp.getState().playing).toBe(true);
    expect(typeof useSessionLamp.getState().stop).toBe("function");
    useAudio.setState({ playing: false });
    expect(useSessionLamp.getState()).toMatchObject({ playing: false, stop: undefined });
  });
  it("is not torn down when the Synth page unmounts (the session owns the engine)", () => {
    const page = readFileSync(new URL("./index.tsx", import.meta.url), "utf8");
    expect(page).not.toMatch(/disposeAudio|session\.close/);
  });
  it("offers transport, song and stats calls without an engine (before the first tap)", () => {
    expect(session.position()).toBe(0);
    expect(session.stats()).toMatchObject({ underruns: 0, state: "off" });
    expect(() => { session.play(); session.pause(); session.stop(); session.panic(); }).not.toThrow();
    expect(() => session.seek(4)).toThrow(/audio has not started/);
  });
});
