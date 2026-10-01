// A person never sees a bare module id where a name exists: panel titles, rows, the Sound sheet's subtitle and the default name of a saved Sound.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { addTrackCommands } from "./addtrack.ts";
import { SoundContent } from "./parts/SoundSheet.tsx";
import { instrumentLabel, moduleLabel } from "./params.ts";
import { setModuleFacts } from "./modules.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

describe("module names", () => {
  it("our own names first, then the descriptor's display name, then the id with its words apart", () => {
    expect(moduleLabel("litesynth")).toBe("Lite Synth");
    expect(moduleLabel("samplesynth")).toBe("Sample Synth");
    expect(moduleLabel("drumkit")).toBe("Drum Kit");
    expect(moduleLabel("psybass")).toBe("Psy Bass");
    expect(moduleLabel("some_new-module")).toBe("Some new module");
    setModuleFacts({ id: "newmod", name: "New Mod", voices: undefined, cpuPerVoice: undefined, cpuPerInstance: undefined, licence: undefined, parameters: [] });
    expect(moduleLabel("newmod")).toBe("New Mod");
  });
  it("a Lite Synth track's row and panel title read Lite Synth, not litesynth", () => {
    const s = createSynthStore(psyTemplate());
    s.getState().edit("Add", addTrackCommands(s.getState().song, "litesynth")!);
    const ch = s.getState().song.channels.find((c) => c.id === "litesynth1")!;
    expect(instrumentLabel(ch)).toBe("Lite Synth");
    expect(instrumentLabel({ ...ch, instrument: undefined })).toBe("Empty");
  });
  it("the Sound sheet's save form offers 'My Lite Synth', never 'My litesynth'", () => {
    const m = renderToStaticMarkup(<SoundContent channelId="bass" moduleId="litesynth" given={{ song: psyTemplate(), list: [] }} view="save" />);
    expect(m).toContain('value="My Lite Synth"');
    expect(m).not.toContain("litesynth");
  });
});
