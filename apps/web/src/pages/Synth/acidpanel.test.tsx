// The Acid as an instrument in the app: its layout held to the REAL descriptor (every visible parameter placed, plates and labels as the descriptor tags them),
// the Add track entry and its riff, the factory Sounds, the 303 feel's default, and that accent reaches the module through the notes. No measured numbers.
import { Sound, unroll } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import acidRaw from "../../../public/wam/acid/descriptor.json?raw";
import indexRaw from "../../../public/sounds/index.json?raw";
import { ACID_VOL_DB, TRACK_MODULES, acidRiff, addTrackCommands } from "./addtrack.ts";
import { ACID_LAYOUT, buildPanel, panelParams, visibleParams } from "./layouts.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { moduleLabel } from "./params.ts";
import { InstrumentPanelView } from "./parts/InstrumentPanel.tsx";
import { FEEL_GATE_SHARE, feelDefault } from "./roll.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const raw = JSON.parse(acidRaw) as { parameters: { name: string; label?: string; plate?: string; min: number; max: number }[] };
const facts = parseDescriptor("acid", raw);
setModuleFacts(facts);
const panel = buildPanel(facts, ACID_LAYOUT);
// The Acid's own eight (acid-*.json); the psychedelic pack adds more Acid Sounds with their own tests (soundspsy.test.ts).
const sounds = Object.keys(import.meta.glob("../../../public/sounds/acid/acid-*.json")).sort();
const soundFiles = import.meta.glob("../../../public/sounds/acid/acid-*.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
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
  it("has the plates: Osc, Filter, Filter envelope, Decay sync, Amp envelope, Accent and Slide, Distortion, Output", () => {
    expect(panel.plates.map((p) => p.title)).toEqual(["Osc", "Filter", "Filter envelope", "Decay sync", "Amp envelope", "Accent and Slide", "Distortion", "Output"]);
  });
  it("puts the parameters on the plates the brief names", () => {
    const on = (id: string) => panel.plates.find((p) => p.id === id)!.controls.map((c) => c.param);
    expect(on("osc")).toEqual(["wave", "tune"]);
    expect(on("filter")).toEqual(["cutoff", "reso", "env_mod"]);
    expect(on("fsync")).toEqual(["decay_sync"]);
    expect(on("amp")).toEqual(["amp_attack", "amp_sustain", "amp_release"]);
    expect(on("accent")).toEqual(["accent", "slide_time"]);
    expect(on("dist")).toEqual(["dist_type", "drive", "dist_tone"]);
    expect(on("output")).toEqual(["level"]);
  });
  it("draws the filter envelope as the envelope editor (attack, decay, sustain, release are four parameters); the amp envelope has no decay, so it is knobs", () => {
    const fenv = panel.plates.find((p) => p.id === "fenv")!;
    expect(fenv.envelope).toBeDefined();
    expect(Object.values(fenv.envelope!.params).map((c) => c.param)).toEqual(["fenv_attack", "decay", "fenv_sustain", "fenv_release"]);
    expect(panel.plates.find((p) => p.id === "amp")!.envelope).toBeUndefined();
  });
  it("has a Quick plate: cutoff, resonance, env mod, decay, the filter envelope's attack, sustain and release, then drive", () => {
    expect(panel.quick.map((c) => c.param)).toEqual(["cutoff", "reso", "env_mod", "decay", "fenv_attack", "fenv_sustain", "fenv_release", "drive"]);
  });
  it("the distortion type is a four-key row (Off, Overdrive, Distortion, Fuzz) over the descriptor's 0 to 3", () => {
    const type = panel.plates.find((p) => p.id === "dist")!.controls[0]!;
    expect([type.control, type.choices]).toEqual(["steps", ["Off", "Overdrive", "Distortion", "Fuzz"]]);
    const d = raw.parameters.find((p) => p.name === "dist_type")!;
    expect([d.min, d.max]).toEqual([0, 3]);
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
  it("is offered as an acid line synth (never a bass), with a blurb", () => {
    expect(TRACK_MODULES.map((m) => m.id)).toContain("acid");
    const acid = TRACK_MODULES.find((m) => m.id === "acid")!;
    expect(acid.blurb).toMatch(/accent and slide/);
    expect(acid.blurb).not.toMatch(/bass/i);
    expect(acid.version).toBe("0.2.0");
  });
  it("adds the track, an EQ, sends on, a lane and a one-bar riff in ONE envelope, and undo takes it all back", () => {
    const s = createSynthStore(t);
    const before = s.getState().song;
    expect(s.getState().edit("Add Acid track", addTrackCommands(before, "acid")!)).toBe(true);
    expect(s.getState().undoStack).toHaveLength(1);
    const ch = s.getState().song.channels.find((c) => c.id === "acid1")!;
    expect(ch).toMatchObject({ name: "Acid", kind: "instrument" });
    expect(ch.instrument!.nodes[0]).toMatchObject({ module: { id: "acid", version: "0.2.0" }, state: { params: { dist_type: 0 } } });
    // The fader starts below 0 dB: alone at 0 dB a new Acid track sat at the limiter's ceiling and over (apps/web/scripts/acid-level.ts).
    expect(ch.volDb).toBe(ACID_VOL_DB);
    expect(ch.volDb).toBeLessThan(0);
    // Sends ON from the start: reverb at -14 dB and delay at -16 dB (the user asked for them).
    expect(ch.sends.find((x) => x.bus === "verb")).toMatchObject({ levelDb: -14, on: true });
    expect(ch.sends.find((x) => x.bus === "delay")).toMatchObject({ levelDb: -16, on: true });
    // The EQ is a low shelf taken down, so the track stays clear of the kick and bass.
    expect(ch.inserts.nodes.find((n) => n.module.id === "eq3")!.state.params).toEqual({ low_freq: 150, low_gain: -12 });
    const pattern = s.getState().song.patterns.find((p) => p.id === "acid1")!;
    expect(pattern.kind === "midi" && pattern.notes.acid1).toHaveLength(16);
    s.getState().undo();
    expect(s.getState().song.channels.some((c) => c.id === "acid1")).toBe(false);
  });
  it("the riff is in the lead range (A2 to A4 and a little above), keeping its accents and slides", () => {
    const r = acidRiff();
    for (const n of r) {
      expect(n.pitch).toBeGreaterThanOrEqual(45);
      expect(n.pitch).toBeLessThanOrEqual(72);
    }
    expect(Math.min(...r.map((n) => n.pitch))).toBeGreaterThanOrEqual(55);
    expect(r.filter((n) => n.accent).map((n) => n.id)).toEqual(["n1", "n7", "n13", "n16"]);
    expect(r.filter((n) => n.slide).map((n) => n.id)).toEqual(["n5", "n10", "n14"]);
  });
  it("a note that is not tied has a gate of 58 percent of a step", () => {
    const r = acidRiff();
    const plain = r.filter((n, i) => r[i + 1]?.slide !== true);
    expect(plain.length).toBeGreaterThan(0);
    for (const n of plain) expect(n.duration).toBeCloseTo(0.25 * FEEL_GATE_SHARE, 3);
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
  it("are the eight for 0.2.0 (Classic, Squelch, Hollow, Screamer, Fuzz line, Soft pluck, Slow open, Tempo decay), all validate, all name the module, and are in the index", () => {
    expect(sounds.length).toBe(8);
    const names = Object.values(soundFiles).map((r) => (JSON.parse(r) as { name: string }).name).sort();
    expect(names).toEqual(["Classic", "Fuzz line", "Hollow", "Screamer", "Slow open", "Soft pluck", "Squelch", "Tempo decay"]);
    const index = JSON.parse(indexRaw) as { sounds: { id: string; module: string }[] };
    for (const file of Object.keys(soundFiles)) {
      const s = Sound.parse(JSON.parse(soundFiles[file]!));
      expect(s.module).toEqual({ id: "acid", version: "0.2.0" });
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
      expect(s.tags).toEqual(expect.arrayContaining(["acid", "lead", "untuned"]));
      // The Acid is a melody synth, never a bass: not in a name, a tag or a blurb.
      expect(JSON.stringify([s.name, s.tags, s.description])).not.toMatch(/bass/i);
      expect(s.description).toContain("Not tuned by ear yet");
      // The type and the level are explicit in every Sound (the module's defaults are moving).
      expect(s.params.dist_type, s.id).toBeDefined();
      expect(Number.isInteger(s.params.dist_type)).toBe(true);
      expect(s.params.level, s.id).toBeDefined();
    }
    const by = (id: string) => all.find((x) => x.id === id)!.params;
    expect(by("acid-screamer").dist_type).toBe(2);
    expect(by("acid-fuzz").dist_type).toBe(3);
    expect(by("acid-hollow").wave).toBe(1);
    expect(by("acid-slowopen").fenv_attack).toBeGreaterThan(0);
    expect(by("acid-tempo").decay_sync).toBeGreaterThan(0);
    expect(by("acid-pluck").fenv_sustain).toBe(0);
  });
});
