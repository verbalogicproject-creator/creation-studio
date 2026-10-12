// The Lite Synth panel and Add track: the layout held to the REAL descriptor (every parameter placed, plates and labels as the descriptor tags them, the host's
// parameters skipped, More empty), stepped parameters as segmented keys, the add-track envelope and its undo, and the two factory Sounds.
import { Sound } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import liteRaw from "../../../public/wam/litesynth/descriptor.json?raw";
import padRaw from "../../../public/sounds/litesynth/lite-soft-pad.json?raw";
import stabRaw from "../../../public/sounds/litesynth/lite-psy-stab.json?raw";
import { TRACK_MODULES, addTrackCommands } from "./addtrack.ts";
import { HOST_WRITTEN, LITESYNTH_LAYOUT, LITE_LFO_SYNC, LITE_OCTAVES, LITE_WAVES, buildPanel, panelParams, visibleParams } from "./layouts.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { AddTrackList } from "./parts/AddTrackSheet.tsx";
import { ParamControl } from "./parts/ParamControl.tsx";
import { createSynthStore } from "./store.ts";
import { loadSoundCommands, matchSound } from "./sounds.ts";
import { psyTemplate } from "./template.ts";

const facts = parseDescriptor("litesynth", JSON.parse(liteRaw));
setModuleFacts(facts);
const t = psyTemplate();
const panel = buildPanel(facts);
const html = (e: React.ReactElement) => renderToStaticMarkup(e);
const tag = (m: string, ctl: string) => {
  const at = m.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return m.slice(m.lastIndexOf("<", at), m.indexOf(">", at) + 1);
};

describe("the Lite Synth's layout, held to its descriptor", () => {
  it("is the layout buildPanel picks for the module, and places every visible parameter so More is empty", () => {
    expect(buildPanel(facts, LITESYNTH_LAYOUT)).toEqual(panel);
    expect(panel.hasMore).toBe(false);
    expect(panel.plates.some((p) => p.id === "more")).toBe(false);
    expect(panelParams(panel).sort()).toEqual(visibleParams(facts).map((p) => p.name).sort());
  });
  it("skips the parameters the host writes (bpm, retrig, song_time) and the note-driven ones, by name and by the descriptor's hidden tag", () => {
    expect(HOST_WRITTEN).toEqual(expect.arrayContaining(["bpm", "retrig", "song_time"]));
    const shown = panelParams(panel);
    for (const n of ["bpm", "retrig", "song_time", "gate", "gain", "freq"]) expect(shown).not.toContain(n);
    const hidden = facts.parameters.filter((p) => p.hidden === true).map((p) => p.name).sort();
    expect(hidden).toEqual(["bpm", "retrig", "song_time"]);
    expect(visibleParams(facts).some((p) => p.hidden === true)).toBe(false);
  });
  it("has the plates the descriptor names, in order: Osc, Filter, Envelope (the AHDSR editor in sync mode), LFO, Output", () => {
    expect(panel.plates.map((p) => p.title)).toEqual(["Osc", "Filter", "Envelope", "LFO", "Output"]);
    const env = panel.plates.find((p) => p.id === "env")!.envelope!;
    expect(Object.keys(env.params).sort()).toEqual(["attack", "decay", "hold", "release", "sustain"]);
    expect(env.sync).toBeDefined();
    expect(env.sync!.on.param).toBe("sync");
  });
  it("puts each parameter on the plate its descriptor tag names, under the label the descriptor gives it", () => {
    for (const plate of panel.plates) {
      const names = [...(plate.envelope === undefined ? [] : [...Object.values(plate.envelope.params).map((c) => c.param), plate.envelope.sync!.on.param, plate.envelope.sync!.decay.param, plate.envelope.sync!.release.param]), ...plate.controls.map((c) => c.param)];
      for (const n of names) expect(facts.parameters.find((p) => p.name === n)!.plate, `${n} is on ${plate.title}`).toBe(plate.title);
      for (const c of plate.controls) expect(c.label, `the label of ${c.param}`).toBe(c.native.label);
    }
  });
  it("has a Quick plate of cutoff, resonance, env amount, osc mix, LFO amount and level", () => {
    expect(panel.quick.map((c) => c.param)).toEqual(["cutoff", "reso", "env_amount", "osc_mix", "lfo_amount", "level"]);
  });
  it("shows every stepped parameter as segmented keys, with one word for each value", () => {
    const steps = panel.plates.flatMap((p) => p.controls).filter((c) => c.control === "steps");
    expect(steps.map((c) => c.param).sort()).toEqual(["filter_type", "lfo_shape", "lfo_target", "osc1_wave", "osc2_octave", "osc2_wave"]);
    const stepper = panel.plates.flatMap((p) => p.controls).find((c) => c.control === "stepper")!;
    expect(stepper.param).toBe("lfo_sync");
    expect(stepper.choices).toHaveLength(11);
    for (const c of steps) expect(c.choices!.length, c.param).toBe(c.native.max - c.native.min + 1);
    expect(LITE_WAVES).toEqual(["Saw", "Pulse", "Triangle", "Sine"]);
    expect(LITE_OCTAVES).toHaveLength(5);
    expect(LITE_LFO_SYNC[0]).toBe("Free");
    // Every other stepped parameter of the descriptor is a switch (env_link, sync, lfo_retrig).
    const stepped = facts.parameters.filter((p) => p.step === 1 && p.type === "slider" && !p.hidden && p.max <= 10);
    const switches = panel.plates.flatMap((p) => p.controls).filter((c) => c.control === "switch").map((c) => c.param);
    for (const p of stepped) if (!steps.some((c) => c.param === p.name)) expect([...switches, "sync", "lfo_sync"], p.name).toContain(p.name);
  });
  it("shows the LFO's note value as a stepper: one line with the name and a minus and a plus key, not eleven keys", () => {
    const sync = panel.plates.flatMap((p) => p.controls).find((c) => c.param === "lfo_sync")!;
    const m = html(<ParamControl channelId="bass" model={sync} cap="red" />);
    expect(m).toMatch(/data-ctl="panel.bass.lfo_sync.value"[^>]*>Free</);
    expect(tag(m, "panel.bass.lfo_sync.minus")).toContain("disabled"); // at Free there is nothing before
    expect(tag(m, "panel.bass.lfo_sync.plus")).not.toContain("disabled");
    expect(m.match(/<button/g)).toHaveLength(2);
    expect(m).toContain("−");
  });
  it("collapses the filter envelope while Env link follows the amp envelope", () => {
    const filter = panel.plates.find((p) => p.id === "filter")!;
    expect(filter.link).toMatchObject({ param: "env_link" });
    expect(filter.link!.hides).toEqual(["fenv_attack", "fenv_decay", "fenv_sustain", "fenv_release"]);
  });
  it("draws a stepped parameter as keys with the current one pressed", () => {
    const wave = panel.plates[0]!.controls.find((c) => c.param === "osc1_wave")!;
    const m = html(<ParamControl channelId="bass" model={wave} cap="red" />);
    expect(tag(m, "panel.bass.osc1_wave")).toContain('role="group"');
    for (let i = 0; i < 4; i++) expect(m).toContain(`data-ctl="panel.bass.osc1_wave.${i}"`);
    expect(tag(m, "panel.bass.osc1_wave.0")).toContain('aria-pressed="true"'); // the default, Saw
    expect(tag(m, "panel.bass.osc1_wave.2")).toContain('aria-pressed="false"');
    expect(m).toContain("Triangle");
    const octave = panel.plates[0]!.controls.find((c) => c.param === "osc2_octave")!;
    const o = html(<ParamControl channelId="bass" model={octave} cap="red" />);
    expect(tag(o, "panel.bass.osc2_octave.2")).toContain('aria-pressed="true"'); // 0 is the third key of -2..+2
  });
});

describe("Add track", () => {
  it("lists the instrument modules, with the descriptors' names where loaded", () => {
    expect(TRACK_MODULES.map((m) => m.id)).toEqual(["litesynth", "wavetable", "fm", "psyfx", "samplesynth", "psybass", "acid", "perc", "kick", "drumkit"]);
    const m = html(<AddTrackList names={{ litesynth: "Lite Synth" }} onPick={() => undefined} />);
    for (const id of TRACK_MODULES.map((x) => x.id)) expect(tag(m, `addtrack.${id}`)).toContain("<button");
    expect(m).toContain("Sample Synth");
    expect(m).toContain("You choose the sample first");
  });
  it("adds a Lite Synth track in ONE envelope: the module's defaults, an EQ, sends off, a colour, and a one-bar line of sixteenths on C3 on a lane of its own; undo takes it all back", () => {
    const s = createSynthStore(t);
    const before = s.getState().song;
    expect(s.getState().edit("Add Lite Synth track", addTrackCommands(before, "litesynth")!)).toBe(true);
    const st = s.getState();
    expect(st.undoStack).toHaveLength(1);
    expect(st.song.revision).toBe(before.revision + 1);
    const ch = st.song.channels.find((c) => c.id === "litesynth1")!;
    expect(ch).toMatchObject({ name: "Lite Synth", kind: "instrument" });
    expect(ch.colour).toBeTruthy();
    expect(ch.instrument!.nodes[0]).toMatchObject({ module: { id: "litesynth" }, state: { params: {}, data: {} } });
    expect(ch.inserts.nodes.map((n) => n.module.id)).toEqual(["eq3"]);
    expect(ch.sends).toHaveLength(before.buses.length);
    expect(ch.sends.every((x) => x.on === false)).toBe(true);
    const pat = st.song.patterns.find((p) => p.id === "lite1")!;
    const notes = (pat as { notes: Record<string, { pitch: number; start: number; duration: number }[]> }).notes.litesynth1!;
    expect(notes).toHaveLength(16);
    expect(notes.every((n) => n.pitch === 48 && n.duration === 0.25)).toBe(true);
    const lane = st.song.lanes.find((l) => l.blocks.some((b) => b.pattern === "lite1"))!;
    expect(lane.id).toBe("L2");
    expect(lane.blocks).toMatchObject([{ pattern: "lite1", start: 0 }]);
    st.undo();
    expect(JSON.stringify(s.getState().song.channels)).toBe(JSON.stringify(before.channels));
    expect(s.getState().song.patterns.some((p) => p.id === "lite1")).toBe(false);
    expect(s.getState().song.lanes.some((l) => l.id === "L2")).toBe(false);
  });
  it("a second track of a module gets its own id and a numbered name; a colour follows the tracks already there", () => {
    const s = createSynthStore(t);
    s.getState().edit("a", addTrackCommands(s.getState().song, "litesynth")!);
    expect(s.getState().edit("b", addTrackCommands(s.getState().song, "litesynth")!)).toBe(true);
    expect(s.getState().song.channels.filter((c) => c.id.startsWith("litesynth")).map((c) => [c.id, c.name])).toEqual([["litesynth1", "Lite Synth"], ["litesynth2", "Lite Synth 2"]]);
    expect(new Set(s.getState().song.channels.map((c) => c.colour)).size).toBeGreaterThan(1);
  });
  it("adds a Kick, a Psy Bass and a Drum Kit (with the starter pads) without a pattern, each in one undoable envelope", () => {
    for (const [id, name] of [["kick", "Kick 2"], ["psybass", "Psy Bass 2"], ["drumkit", "Drum Kit 2"]] as const) {
      const s = createSynthStore(t);
      const before = s.getState().song;
      expect(s.getState().edit("Add", addTrackCommands(before, id)!)).toBe(true);
      expect(s.getState().song.patterns).toHaveLength(before.patterns.length);
      expect(s.getState().undoStack).toHaveLength(1);
      const made = s.getState().song.channels.at(-1)!;
      expect(made.instrument!.nodes[0]!.module.id).toBe(id);
      expect(made.name).toBe(name);
      if (id === "drumkit") expect((made.instrument!.nodes[0]!.state.data.pads as unknown[]).length).toBe(8);
      s.getState().undo();
      expect(s.getState().song.channels).toHaveLength(before.channels.length);
    }
  });
  it("a Sample Synth needs a sample: none, no track; with one, its data holds the sample, root 60, loop off", () => {
    expect(addTrackCommands(t, "samplesynth")).toBeUndefined();
    const s = createSynthStore(t);
    const cmds = addTrackCommands(s.getState().song, "samplesynth", { sample: { id: "kit:psy-starter/zap", provider: "kit", licence: "LicenseRef-Creation-Studio-Original", name: "Zap" }, name: "Sample · Zap" })!;
    expect(s.getState().edit("Add", cmds)).toBe(true);
    const ch = s.getState().song.channels.at(-1)!;
    expect(ch.name).toBe("Sample · Zap");
    expect(ch.instrument!.nodes[0]!.state.data).toMatchObject({ sample: { id: "kit:psy-starter/zap", provider: "kit", sensitive: false }, root: 60, loop: "off" });
    expect((ch.instrument!.nodes[0]!.state.data.sample as Record<string, unknown>).name).toBeUndefined();
    expect(addTrackCommands(t, "nope" as never)).toBeUndefined();
  });
});

describe("the Lite Synth's factory Sounds", () => {
  const stab = Sound.parse(JSON.parse(stabRaw)), pad = Sound.parse(JSON.parse(padRaw));
  it("are valid factory Sounds of the module, and every parameter they set is a real one, inside its range", () => {
    for (const s of [stab, pad]) {
      expect(s).toMatchObject({ origin: "factory", module: { id: "litesynth" } });
      expect(s.tags.length).toBeGreaterThan(0);
      for (const [name, v] of Object.entries(s.params)) {
        const p = facts.parameters.find((x) => x.name === name);
        expect(p, name).toBeDefined();
        expect(v, name).toBeGreaterThanOrEqual(p!.min);
        expect(v, name).toBeLessThanOrEqual(p!.max);
      }
    }
  });
  it("Psy stab: saw and pulse, a short tempo-locked envelope, a band-pass", () => {
    expect(stab.name).toBe("Psy stab");
    expect(stab.params).toMatchObject({ osc1_wave: 0, osc2_wave: 1, filter_type: 2, sync: 1 });
    expect(stab.params.sync_decay).toBeLessThan(0.5);
    expect(stab.params.sustain).toBeLessThan(0.2);
  });
  it("Soft pad: triangle and sine, a slow envelope, an LFO on the cutoff", () => {
    expect(pad.name).toBe("Soft pad");
    expect(pad.params).toMatchObject({ osc1_wave: 2, osc2_wave: 3, sync: 0, lfo_target: 0 });
    expect(pad.params.attack).toBeGreaterThan(0.3);
    expect(pad.params.release).toBeGreaterThan(0.5);
    expect(pad.params.lfo_amount).toBeGreaterThan(0);
  });
  it("load on a Lite Synth track in one envelope, and the chip then knows them", () => {
    const s = createSynthStore(t);
    s.getState().edit("Add", addTrackCommands(s.getState().song, "litesynth")!);
    for (const sound of [stab, pad]) {
      const before = s.getState().undoStack.length;
      expect(s.getState().edit("Load", loadSoundCommands(s.getState().song, "litesynth1", sound)!)).toBe(true);
      expect(s.getState().undoStack).toHaveLength(before + 1);
      expect(matchSound(s.getState().song, "litesynth1", [stab, pad], facts)?.name).toBe(sound.name);
    }
  });
});
