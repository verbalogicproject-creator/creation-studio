import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { WindowState } from "@creation-studio/synth";
import { EarsBody } from "./EarsBody.tsx";
import { liveReadings, useEars } from "./state.ts";
import { AGENT_SAFE_WINDOWS } from "../sag/windows.ts";
import { buildSurface } from "../sag/surface.ts";
import { knownIdentity } from "../sag/known.ts";
import { EARS_CONTROLS } from "./ids.ts";
import { MICROPHONE_EXPLANATION, startEars, stopEars } from "./controller.ts";
import { director } from "../../debug/director.ts";

const win = { id: "ears-test", type: "ears", ref: { kind: "song" }, minimised: false } as WindowState;
afterEach(() => { stopEars(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it("renders the window without opening a microphone or an AudioContext", () => {
  const getUserMedia = vi.fn(() => { throw new Error("No microphone in tests"); });
  const Context = vi.fn(() => { throw new Error("No sound in tests"); });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } }); vi.stubGlobal("AudioContext", Context);
  useEars.setState({ source: "track", status: "off", readings: null });
  const html = renderToStaticMarkup(<EarsBody window={win} />);
  for (const text of ["Track", "Master", "Microphone", "No note", "Momentary", "Short-term", "Integrated since reset", "-14 LUFS", "-9 LUFS", "Identify", "Song"]) expect(html).toContain(text);
  expect(getUserMedia).not.toHaveBeenCalled(); expect(Context).not.toHaveBeenCalled(); expect(html).not.toContain("<select");
  expect(MICROPHONE_EXPLANATION).toContain("Chrome will ask");
  expect(MICROPHONE_EXPLANATION).toContain("Nothing is recorded");
});
it("declares exact SAG controls and an agent-safe window", () => {
  const surface = buildSurface();
  expect(AGENT_SAFE_WINDOWS.has("ears")).toBe(true);
  for (const c of EARS_CONTROLS) expect(knownIdentity(surface, c.id, [])).toBe(true);
  expect(knownIdentity(surface, "c:ears.invented", [])).toBe(false);
});
it("reading MCP state and an agent microphone request cannot open the microphone", async () => {
  const getUserMedia = vi.fn(); vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  expect(liveReadings()).toMatchObject({ readings: null, stale: true });
  await startEars("microphone");
  expect(getUserMedia).not.toHaveBeenCalled(); expect(useEars.getState().message).toMatch(/yourself/);
});
it("handles master-off as a plain failed system journey without opening audio", async () => {
  await startEars("master");
  expect(useEars.getState()).toMatchObject({ status: "error", readings: null });
  const journey = director.getState().journeys.at(-1)!;
  expect(journey).toMatchObject({ kind: "system", done: true, broken: "stream" });
});
it("marks measurements stale without returning or retaining an excerpt", () => {
  useEars.setState({ status: "running", receivedAt: Date.now() - 2000 });
  expect(liveReadings().stale).toBe(true); expect(liveReadings()).not.toHaveProperty("pcm");
  stopEars(); expect(liveReadings()).toMatchObject({ status: "off", readings: null });
});
