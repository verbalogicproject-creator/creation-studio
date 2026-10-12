import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Sound, WindowState } from "@creation-studio/synth";
vi.mock("../../pages/Synth/store.ts", async (actual) => {
  const module = await actual<typeof import("../../pages/Synth/store.ts")>();
  return { ...module, useSynth: (select: Parameters<typeof module.useSynth>[0]) => select(module.synthStore.getState()) };
});
import { synthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { loadSoundCommands, soundFromChannel } from "../../pages/Synth/sounds.ts";
import { bodyFor } from "../bodies.ts";
import { WINDOWS } from "../registry.ts";
import { devLamps, toolChannel, toolChannels } from "./model.ts";
import "../windows/tools.tsx";
const initial = synthStore.getState();
beforeEach(() => synthStore.getState().loadSong(psyTemplate(), { sync: "memory" }));
afterEach(() => synthStore.setState(initial, true));

describe("tool windows", () => {
  for (const type of ["sounds", "samples", "magic", "export", "dev"] as const) {
    it(`renders ${type} with the psy template inside its frame`, () => {
      const Body = bodyFor(type)!;
      const window = WindowState.parse({ id: type, type, x: 0, y: 0, w: 520, h: 560 });
      const html = renderToStaticMarkup(<Body window={window} />);
      expect(WINDOWS.find((item) => item.type === type)?.status).toBe("built");
      expect(html).toContain('class="desk-tool-content"');
      expect(html).not.toContain("<select");
      expect(html).not.toContain("·");
      expect(html).not.toContain('role="dialog"');
      const marker = { sounds: "sound.sheet", samples: "picker.sheet", magic: "magic.sheet", export: "export.view", dev: "dev.state" }[type];
      expect(html).toContain(`data-ctl="${marker}"`);
    });
  }
  it("respects a selected channel, handles removal, and limits pad tools to Drum Kits", () => {
    const song = synthStore.getState().song;
    expect(toolChannel(song, "bass")?.id).toBe("bass");
    expect(toolChannels(song, true).map((channel) => channel.id)).toEqual(["drums"]);
    expect(toolChannel(song, "missing")?.id).toBe(toolChannels(song)[0]?.id);
    expect(toolChannel({ ...song, channels: [] }, "drums", true)).toBeUndefined();
  });
  it("applies a Sound through apply_sound in one undo step and restores it", () => {
    const before = synthStore.getState().song;
    const sound = soundFromChannel(before, "bass", { name: "Desk test", tags: [], withEffects: true })!;
    const commands = loadSoundCommands(before, "bass", Sound.parse({ ...sound, id: "desk-test", origin: "user", created: "now" }))!;
    expect(commands.filter((command) => command.op === "apply_sound")).toHaveLength(1);
    expect(synthStore.getState().edit("Load Sound Desk test", commands)).toBe(true);
    expect(synthStore.getState().undoStack).toHaveLength(1);
    expect(synthStore.getState().undo()).toBe(true);
    expect(synthStore.getState().song.channels).toEqual(before.channels);
  });
});

const bridge = { enabled: false, connected: false, available: "yes" as const, handled: 0, note: undefined };
const engine = { state: "stopped", audio: "off", underruns: 0, lost: 0 };
describe("Dev lamps", () => {
  it("reports an off engine and disabled bridge", () => {
    expect(devLamps(engine, bridge)).toEqual({ engine: { tone: "off", label: "Engine off, stopped, 0 underruns, 0 new" }, agent: { tone: "off", label: "Agent bridge: Off." } });
  });
  it("reports ready, starting and failed engines, and new underruns", () => {
    expect(devLamps({ ...engine, audio: "ready" }, bridge).engine.tone).toBe("on");
    expect(devLamps({ ...engine, audio: "starting" }, bridge).engine.tone).toBe("warning");
    expect(devLamps({ ...engine, audio: "error", lost: 2 }, bridge).engine.tone).toBe("error");
    expect(devLamps({ ...engine, audio: "ready", underruns: 3, lost: 1 }, bridge).engine.tone).toBe("warning");
    expect(devLamps({ ...engine, audio: "ready", underruns: 3 }, bridge).engine.tone).toBe("on");
  });
  it("reports bridge connecting, connected and unavailable using agentStatus", () => {
    expect(devLamps(engine, { ...bridge, enabled: true }).agent.tone).toBe("warning");
    expect(devLamps(engine, { ...bridge, enabled: true, connected: true, handled: 1 }).agent).toEqual({ tone: "on", label: "Agent bridge: On, connected. 1 command answered." });
    expect(devLamps(engine, { ...bridge, available: "no" }).agent.label).toContain("STUDIO_DEV_BRIDGE=1");
    expect(devLamps(engine, { ...bridge, note: "Connection closed" }).agent.label).toContain("Connection closed");
  });
});

describe("Wavetables section of the Samples window", () => {
  it("is part of the window, offers the tracks and oscillators without a native select, and says what to do with no Wavetable track", () => {
    const Body = bodyFor("samples")!;
    const window = WindowState.parse({ id: "samples", type: "samples", x: 0, y: 0, w: 520, h: 560 });
    const html = renderToStaticMarkup(<Body window={window} />);
    expect(html).toContain('data-ctl="wavetables.section"');
    expect(html).toContain("Add a Wavetable track in the rack");
    expect(html).toContain('data-ctl="wavetables.import"');
    expect(html).toContain("Make a table from");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("·");
  });
  it("lists the generated tables, the AKWF set and yours as groups, with a track and oscillator choice once a Wavetable track exists", async () => {
    const { addTrackCommands } = await import("../../pages/Synth/addtrack.ts");
    synthStore.getState().edit("add", addTrackCommands(synthStore.getState().song, "wavetable")!);
    const Body = bodyFor("samples")!;
    const html = renderToStaticMarkup(<Body window={WindowState.parse({ id: "samples", type: "samples", x: 0, y: 0, w: 520, h: 560 })} />);
    expect(html).toContain('aria-label="Wavetable track"');
    expect(html).toContain('aria-label="Oscillator"');
    expect(html).toContain("Built in (");
    expect(html).toContain("AKWF, free to use (CC0) (0)");
    expect(html).toContain("Yours (0)");
  });
});
