import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { WindowState } from "@creation-studio/synth";
import { useAudio } from "../../pages/Synth/audio.ts";
import { synthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { MixerContent, MixerWindow } from "../windows/mixer.tsx";
import { bodyFor } from "../bodies.ts";
import { WINDOWS } from "../registry.ts";
import { actionCommands } from "./model.ts";

const initial = synthStore.getState();
const initialAudio = useAudio.getState();
afterEach(() => { synthStore.setState(initial, true); useAudio.setState(initialAudio, true); });
const win = WindowState.parse({ id: "mixer", type: "mixer", x: 0, y: 0, w: 1280, h: 560 });

describe("Mixer window markup", () => {
  it("registers a built window and renders the template without DOM, audio or throws", () => {
    synthStore.setState({ song: psyTemplate() });
    expect(bodyFor("mixer")).toBe(MixerWindow);
    expect(WINDOWS.find((w) => w.type === "mixer")!.status).toBe("built");
    const html = renderToStaticMarkup(<MixerWindow window={win} />);
    for (const id of ["channel:kick", "channel:bass", "channel:drums", "bus:verb", "bus:delay", "master"]) expect(html).toContain(`data-strip="${id}"`);
    expect(html.match(/role="meter"/g)).toHaveLength(6);
    expect(html.match(/aria-label="Solo /g)).toHaveLength(3);
    expect(html).not.toContain('aria-label="Solo Master"');
    expect(html).not.toContain('aria-label="Solo Reverb"');
    expect(html).toContain('aria-label="Mute Master"');
    expect(html).toContain('aria-label="Output true-peak guard ready"');
    expect(html).toContain('data-ctl="desk.mixer.master.pan"');
    expect(html).toContain("Send matrix");
    expect(html).toContain('aria-label="Bass Comp key source"');
    expect(html).not.toContain("<select");
    expect(html).not.toContain("·");
  });

  it("shows groups and pad strips with controls, and renders a minimised window", () => {
    const store = synthStore.getState();
    synthStore.setState({ song: psyTemplate() });
    for (const action of [{ type: "add-bus", kind: "group", name: "Drum group" }, { type: "pad", kit: "drums", pad: 1 }] as const) {
      expect(store.edit("Mixer test", actionCommands(synthStore.getState().song, action))).toBe(true);
    }
    const html = renderToStaticMarkup(<MixerContent song={synthStore.getState().song} visible={false} />);
    expect(html).toContain('data-strip="bus:group"');
    expect(html).toContain('data-strip="channel:drums-pad1"');
    expect(html).toContain("Pad 1");
  });

  it("renders an empty song with its master as the only strip", () => {
    const song = psyTemplate();
    synthStore.setState({ song: { ...song, channels: [], buses: [], patterns: [], lanes: [] } });
    const html = renderToStaticMarkup(<MixerContent song={synthStore.getState().song} />);
    expect(html.match(/data-strip=/g)).toHaveLength(1);
    expect(html).toContain('data-strip="master"');
  });
});
