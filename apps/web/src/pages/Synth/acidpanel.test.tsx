// The Acid as an instrument in the app: its layout held to the REAL descriptor (every visible parameter placed, plates and labels as the descriptor tags them),
// the Add track entry and its riff, the factory Sounds, the 303 feel's default, and that accent reaches the module through the notes. No measured numbers.
import { Sound, unroll } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import acidRaw from "../../../public/wam/acid/descriptor.json?raw";
import indexRaw from "../../../public/sounds/index.json?raw";
import { TRACK_MODULES, acidRiff, addTrackCommands } from "./addtrack.ts";
import { ACID_LAYOUT, buildPanel, panelParams, visibleParams } from "./layouts.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { moduleLabel } from "./params.ts";
import { InstrumentPanelView } from "./parts/InstrumentPanel.tsx";
import { feelDefault } from "./roll.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const raw = JSON.parse(acidRaw) as { parameters: { name: string; label?: string; plate?: string; min: number; max: number }[] };
const facts = parseDescriptor("acid", raw);
setModuleFacts(facts);
const panel = buildPanel(facts, ACID_LAYOUT);
const sounds = Object.keys(import.meta.glob("../../../public/sounds/acid/*.json")).sort();
const soundFiles = import.meta.glob("../../../public/sounds/acid/*.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const t = psyTemplate();

describe("the Acid's layout, held to its descriptor", () => {
  it("places every visible parameter, so More is empty", () => {
    expect(panel.hasMore).toBe(false);
    expect(panel.plates.some((p) => p.id === "more")).toBe(false);
    expect(panelParams(panel).sort()).toEqual(visibleParams(facts).map((p) => p.name).sort());
  });
  it("skips what the notes drive (freq, gain, gate)", () => {
    const shown = panelParams(panel);
    for (const n of ["freq", "gain", "gate"]) expect(shown).not.toContain(n);
  });
  it("has the plates the descriptor names, in order: Osc, Filter, Envelope, Accent and Slide, Drive, Output", () => {
    expect(panel.plates.map((p) => p.title)).toEqual(["Osc", "Filter", "Envelope", "Accent and Slide", "Drive", "Output"]);
  });
  it("puts each parameter on the plate its descriptor tag names, under the label the descriptor gives it", () => {
    for (const plate of panel.plates) {
      for (const c of plate.controls) {
        const p = raw.parameters.find((x) => x.name === c.param)!;
        expect(p.plate!.replace(/_/g, " "), c.param).toBe(plate.title);
        expect(c.label, c.param).toBe(p.label);
      }
    }
  });
  it("has a Quick plate of cutoff, resonance, env mod, decay, accent and drive", () => {
    expect(panel.quick.map((c) => c.param)).toEqual(["cutoff", "reso", "env_mod", "decay", "accent", "drive"]);
  });
  it("the wave is a two-key row (saw, square), the level is in dB, and the accent plate says where slide is", () => {
    const wave = panel.plates[0]!.controls[0]!;
    expect([wave.control, wave.choices]).toEqual(["steps", ["Saw", "Square"]]);
    const m = renderToStaticMarkup(<InstrumentPanelView channelId="bass" index={1} onBack={() => undefined} facts={facts} failed={undefined} />);
    expect(m).toContain("slide is a flag on the note, set in the Roll");
    expect(m).toContain("saw to square");
  });
  it("is named Acid", () => {
    expect(moduleLabel("acid")).toBe("Acid");
  });
});

describe("Add track: Acid", () => {
  it("is offered, as a mono bass with a blurb", () => {
    expect(TRACK_MODULES.map((m) => m.id)).toContain("acid");
    expect(TRACK_MODULES.find((m) => m.id === "acid")!.blurb).toMatch(/accent and slide/);
  });
  it("adds the track, an EQ, sends off, a lane and a one-bar riff in ONE envelope, and undo takes it all back", () => {
    const s = createSynthStore(t);
    const before = s.getState().song;
    expect(s.getState().edit("Add Acid track", addTrackCommands(before, "acid")!)).toBe(true);
    expect(s.getState().undoStack).toHaveLength(1);
    const ch = s.getState().song.channels.find((c) => c.id === "acid1")!;
    expect(ch).toMatchObject({ name: "Acid", kind: "instrument" });
    expect(ch.instrument!.nodes[0]).toMatchObject({ module: { id: "acid" }, state: { params: {} } });
    const pattern = s.getState().song.patterns.find((p) => p.id === "acid1")!;
    expect(pattern.kind === "midi" && pattern.notes.acid1).toHaveLength(16);
    s.getState().undo();
    expect(s.getState().song.channels.some((c) => c.id === "acid1")).toBe(false);
  });
  it("the riff has accents and slides, and a note that a slide goes into is held to reach it", () => {
    const r = acidRiff();
    expect(r.filter((n) => n.accent).length).toBeGreaterThan(0);
    expect(r.filter((n) => n.slide).length).toBeGreaterThan(0);
    r.forEach((n, i) => {
      if (r[i + 1]?.slide === true) expect(n.start + n.duration).toBeGreaterThan(r[i + 1]!.start);
      else expect(n.duration).toBeLessThan(0.25);
    });
  });
  it("accent reaches the module through the notes: the engine's timeline carries each note's accent, so no cables are needed", () => {
    const s = createSynthStore(t);
    s.getState().edit("Add Acid track", addTrackCommands(s.getState().song, "acid")!);
    const u = unroll(s.getState().song);
    const track = u.timeline.tracks.find((x) => x.id === "acid1")!;
    expect(track.notes.some((n) => n.accent === true)).toBe(true);
    expect(track.notes.some((n) => n.slide === true)).toBe(true);
  });
});

describe("the 303 feel's default", () => {
  it("is on for a track whose instrument is the Acid and off for every other", () => {
    const s = createSynthStore(t);
    s.getState().edit("Add Acid track", addTrackCommands(s.getState().song, "acid")!);
    const song = s.getState().song;
    expect(feelDefault(song, "acid1")).toBe(true);
    expect(feelDefault(song, "bass")).toBe(false);
    expect(feelDefault(song, "drums")).toBe(false);
    expect(feelDefault(song, "nope")).toBe(false);
  });
});

describe("the factory Sounds for the Acid", () => {
  it("are four to six, all validate, all name the module, and are in the index", () => {
    expect(sounds.length).toBeGreaterThanOrEqual(4);
    expect(sounds.length).toBeLessThanOrEqual(6);
    const index = JSON.parse(indexRaw) as { sounds: { id: string; module: string }[] };
    for (const file of Object.keys(soundFiles)) {
      const s = Sound.parse(JSON.parse(soundFiles[file]!));
      expect(s.module.id).toBe("acid");
      expect(index.sounds.some((x) => x.id === s.id && x.module === "acid"), s.id).toBe(true);
    }
  });
  it("only use parameters the module has, inside their ranges, and carry no cables (the engine feeds accent and slide)", () => {
    for (const file of Object.keys(soundFiles)) {
      const s = Sound.parse(JSON.parse(soundFiles[file]!));
      for (const [name, v] of Object.entries(s.params)) {
        const p = raw.parameters.find((x) => x.name === name);
        expect(p, `${s.id} ${name}`).toBeDefined();
        expect(v).toBeGreaterThanOrEqual(p!.min);
        expect(v).toBeLessThanOrEqual(p!.max);
      }
      expect(s.connections ?? []).toEqual([]);
    }
  });
  it("are clearly different from each other, and say they are not tuned by ear yet", () => {
    const all = Object.values(soundFiles).map((r) => Sound.parse(JSON.parse(r)));
    const keyOf = (s: Sound) => JSON.stringify(s.params);
    expect(new Set(all.map(keyOf)).size).toBe(all.length);
    expect(new Set(all.map((s) => s.params.wave)).size).toBeGreaterThan(1);
    for (const s of all) {
      expect(s.tags).toEqual(expect.arrayContaining(["acid", "bass", "untuned"]));
      expect(s.description).toContain("Not tuned by ear yet");
    }
  });
});
