// Design rule R3 for lane D2's windows: what follows the selected channel.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WindowState } from "@creation-studio/synth";
vi.mock("../pages/Synth/session.ts", () => ({ session: { armSelected: () => {} } }));
// Static rendering reads a store's initial state; these windows must see the state the test sets.
vi.mock("./workspace.ts", async (importActual) => {
  const actual = await importActual<typeof import("./workspace.ts")>();
  return { ...actual, useWorkspace: (selector: (s: ReturnType<typeof actual.workspaceStore.getState>) => unknown) => selector(actual.workspaceStore.getState()) };
});
vi.mock("../pages/Synth/store.ts", async (importActual) => {
  const actual = await importActual<typeof import("../pages/Synth/store.ts")>();
  return { ...actual, useSynth: (selector: (s: ReturnType<typeof actual.synthStore.getState>) => unknown) => selector(actual.synthStore.getState()) };
});
import { synthStore } from "../pages/Synth/store.ts";
import { psyTemplate } from "../pages/Synth/template.ts";
import { MixerContent } from "./windows/mixer.tsx";
import { SelectionMarks } from "./SelectionMarks.tsx";
import { ThisTrack } from "./ThisTrack.tsx";
import { channelFirst, selectOnBus, selectedChannelName, selectionCss } from "./followSelection.ts";
import { cableSourceChoices } from "./panels/model.ts";
import { CopilotContent } from "./windows/copilot.tsx";
import { selectedTrackIdentities, useCopilot, workspaceCopilotContext } from "./copilot/model.ts";
import { START_LOCAL } from "./copilot/localModel.ts";
import { EarsBody } from "./ears/EarsBody.tsx";
import { workspaceStore } from "./workspace.ts";

const initial = synthStore.getState();
const song = psyTemplate();
// The desk selects the first instrument after a song change (a microtask); these tests start from no selection.
beforeEach(async () => { synthStore.setState({ song }); await Promise.resolve(); workspaceStore.setState({ selection: {} }); });
afterEach(() => { synthStore.setState(initial, true); workspaceStore.setState({ selection: {} }); });

const selectedStrips = (html: string) => [...html.matchAll(/<article class="desk-mixer-strip is-selected[^"]*"[^>]*data-strip="([^"]+)"/g)].map((m) => m[1]);

describe("the selected channel", () => {
  it("is the mixer's selected strip, and a strip click sets it", () => {
    expect(selectedStrips(renderToStaticMarkup(<MixerContent song={song} />))).toEqual(["channel:kick"]);
    selectOnBus({ channel: "bass" });
    expect(workspaceStore.getState().selection.channel).toBe("bass");
    expect(selectedStrips(renderToStaticMarkup(<MixerContent song={song} />))).toEqual(["channel:bass"]);
    const lane = song.lanes[0]!.id;
    selectOnBus({ lane });
    expect(workspaceStore.getState().selection.lane).toBe(lane);
  });

  it("marks its rack row and mixer strip wherever they are drawn", () => {
    expect(renderToStaticMarkup(<SelectionMarks root={{ current: null }} />)).toBe("");
    selectOnBus({ channel: "bass" });
    const html = renderToStaticMarkup(<SelectionMarks root={{ current: null }} />);
    expect(html).toContain('[data-ctl="channel.bass"]');
    expect(html).toContain('[data-strip="channel:bass"]');
    expect(selectionCss('we"ird')).toContain('channel.we\\"ird');
  });

  it("puts its modulators and cables first", () => {
    const choices = cableSourceChoices(song);
    const ordered = channelFirst(choices, "bass", (c) => c.home);
    const own = choices.filter((c) => c.home === "bass").length;
    expect(own).toBeGreaterThan(0);
    expect(ordered.slice(0, own).every((c) => c.home === "bass")).toBe(true);
    expect(ordered.slice(own).some((c) => c.home === "bass")).toBe(false);
    expect(ordered).toHaveLength(choices.length);
    expect(channelFirst(choices, undefined, (c) => c.home)).toEqual(choices);
  });

  it("is the Copilot's and Ears' default target, shown in their headers", () => {
    const copilot = () => renderToStaticMarkup(<CopilotContent health={{ state: "on", start: START_LOCAL }} state={useCopilot.getState()} song={song} saved />);
    expect(copilot()).toContain("none selected");
    expect(workspaceCopilotContext().selection).toBeUndefined();
    selectOnBus({ channel: "bass" });
    expect(copilot()).toContain("This track: Bass.");
    const context = workspaceCopilotContext();
    expect(context.selection).toEqual(selectedTrackIdentities(song, "bass"));
    expect(context.selection).toContain("s:channel:bass/volDb");
    expect(context.selection?.some((id) => id.startsWith("w:plugin:"))).toBe(true);
    const ears = vi.fn(() => renderToStaticMarkup(<EarsBody window={{ id: "e", type: "ears", ref: { kind: "song" }, minimised: true } as WindowState} />));
    expect(ears()).toContain("This track: Bass.");
    workspaceStore.setState({ selection: { channel: "gone" } }); // a track deleted while selected
    expect(selectedChannelName(song, "gone")).toBeUndefined();
    expect(renderToStaticMarkup(<ThisTrack />)).toContain("none selected");
  });
});
