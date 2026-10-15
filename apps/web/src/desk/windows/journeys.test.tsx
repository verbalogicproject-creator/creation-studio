import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { director, useDirector } from "../../debug/director.ts";
import { COMMANDS } from "../registry.ts";
import { JourneysBody, JourneysConsole, JourneyLamp, RefusalList, refusalAge, visibleJourneys, JOURNEY_KINDS } from "./journeys.tsx";
import { WindowState } from "@creation-studio/synth";
beforeEach(() => director.clear());
afterEach(() => director.clear());
// The director's React hook serves the current state to server renders, so a render shows the journeys reported before it.
const render = (element: React.ReactNode) => renderToStaticMarkup(element);
describe("Journeys window", () => {
  it("has every filter, Clear, Copy and Copy report and a session count", () => {
    const html = render(<JourneysConsole />);
    for (const word of ["All", "Broken", ...JOURNEY_KINDS.map((s) => s[0].toUpperCase() + s.slice(1)), "Clear", "Copy", "Copy report", "Session", "kept"]) expect(html).toContain(word);
    expect(html).not.toContain("<select"); expect(html).not.toContain("·");
    expect(COMMANDS).toContainEqual({ id: "window.journeys", label: "Journeys", menu: "Windows" });
  });
  it("renders stages with fault marks and preserves chronological order and filters", () => {
    director.event("note", "first note", true); director.event("arm", "silent arm", false, "not armed");
    const rows = useDirector.getState().journeys;
    expect(visibleJourneys(rows, "broken").map((j) => j.kind)).toEqual(["arm"]);
    expect(visibleJourneys(rows, "note")).toHaveLength(1);
    const html = render(<JourneysConsole />);
    expect(html.indexOf("first note")).toBeLessThan(html.indexOf("silent arm"));
    expect(html).toContain('<details'); expect(html).toContain('data-broken="true">✗'); expect(html).toContain("not armed");
  });
  it("does not mount or render the console while minimised", () => {
    expect(render(<JourneysBody window={WindowState.parse({ id: "j", type: "journeys", x: 0, y: 0, w: 500, h: 400, minimised: true })} />)).toBe("");
  });
  it("shows the broken count in the lamp and resets it on Clear", () => {
    director.event("engine", "Live disarm", false, "guard");
    expect(render(<JourneyLamp />)).toContain('aria-label="Journeys: 1 broken"');
    expect(render(<JourneyLamp />)).toContain('data-tone="fault"');
    director.clear(); expect(render(<JourneyLamp />)).toContain("Journeys 0");
  });
  it("has a Refusals tab, and lists refusals with their count, words and age", () => {
    expect(render(<JourneysConsole />)).toContain("Refusals");
    expect(render(<RefusalList refusals={[]} now={0} />)).toContain("No refusals yet");
    const html = render(<RefusalList refusals={[{ id: "a", count: 3, first: 0, last: 10_000, words: "Select a clip first" }]} now={70_000} />);
    expect(html).toContain("3x"); expect(html).toContain("Select a clip first"); expect(html).toContain("1 min ago");
    expect(refusalAge(10_000, 22_000)).toBe("12 s ago");
  });
});
