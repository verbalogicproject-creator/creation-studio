import { afterEach, describe, expect, it } from "vitest";
import { collaborativeReport, director } from "./director.ts";
import { synthStore } from "../pages/Synth/store.ts";
import { useAudio } from "../pages/Synth/audio.ts";
import { configure, usePerformance } from "../desk/performance/controller.ts";
import { workspaceStore } from "../desk/workspace.ts";
import { rememberProblem } from "./reporters.ts";
afterEach(() => director.clear());
describe("studio report providers", () => {
  it("includes every provider with the current song, engine, MIDI, windows and recent problems", () => {
    configure({ input: "launchkey", channel: "2", keys: true, octave: 5 });
    usePerformance.setState({ inputs: [{ id: "launchkey", name: "Launchkey" }] });
    useAudio.setState({ status: "off", playing: false });
    const id = workspaceStore.getState().open("journeys");
    synthStore.getState().setNotice("Test notice");
    for (const text of ["old problem", "problem 1", "problem 2", "problem 3"]) rememberProblem(text);
    const report = collaborativeReport();
    for (const provider of ["engine", "live", "midi", "song", "workspace", "notices"]) expect(report).toContain(`\n${provider}: `);
    const state = director.state();
    expect(state.engine).toMatchObject({ status: "off", playing: false, underruns: 0 });
    expect(state.live).toMatchObject({ workletArmed: false, quanta: 0 });
    expect(state.midi).toMatchObject({ inputs: [{ id: "launchkey", name: "Launchkey" }], input: "launchkey", channel: "2", keys: true, octave: 5 });
    expect(state.song).toMatchObject({ id: synthStore.getState().song.id, revision: synthStore.getState().song.revision, savedRevision: null });
    expect(state.workspace?.focused).toBe(id);
    expect(state.notices).toEqual({ last: "Test notice", problems: ["problem 1", "problem 2", "problem 3"] });
    expect(report).toContain('"module":"psybass"');
  });
});
