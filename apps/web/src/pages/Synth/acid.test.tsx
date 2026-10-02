// The factory Sound "Acid" for the Psy Bass: it validates against the Sound schema, every value is inside the module's own range, its four note cables load onto a
// track (pointed at that track, fresh ids, ONE envelope, undoable), and saving the track again keeps them.
import { Sound, applyEnvelope, validateSong } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import acidRaw from "../../../public/sounds/psybass/bass-acid.json?raw";
import indexRaw from "../../../public/sounds/index.json?raw";
import { parseDescriptor } from "./modules.ts";
import { loadSoundCommands, soundFromChannel } from "./sounds.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const bass = parseDescriptor("psybass", JSON.parse(bassRaw));
const acid = Sound.parse(JSON.parse(acidRaw));
const key = () => `acid-key-${Math.random().toString(36).slice(2, 12)}`;

describe("the Acid Sound", () => {
  it("validates, is a factory Sound for the Psy Bass, tagged accent and bass (not acid: that is the other instrument), and is in the index", () => {
    expect(acid).toMatchObject({ id: "bass-acid", name: "Accent bass", origin: "factory", module: { id: "psybass" } });
    expect(acid.tags).toEqual(expect.arrayContaining(["accent", "bass"]));
    const index = JSON.parse(indexRaw) as { sounds: { id: string; file: string; tags: string[]; module: string }[] };
    const row = index.sounds.find((s) => s.id === "bass-acid")!;
    expect(row).toMatchObject({ module: "psybass", file: "psybass/bass-acid.json" });
    expect(row.tags).toEqual(expect.arrayContaining(["accent", "bass"]));
  });
  it("carries the brief's values, and every one of them exists in the module and is inside its range", () => {
    expect(acid.params).toMatchObject({ wave: 0, pulse_width: 0.5, sub: 0, sync: 0, cutoff: 300, reso: 0.85, env_amount: 2000, filter_decay: 0.3, fenv_attack: 0.0005, env_link: 0, attack: 0.003, decay: 0.4, sustain: 0.85, release: 0.03, hold: 0, slide_time: 0.06, drive: 0.25, level: -6 });
    for (const [name, v] of Object.entries(acid.params)) {
      const p = bass.parameters.find((x) => x.name === name);
      expect(p, name).toBeDefined();
      expect(v, name).toBeGreaterThanOrEqual(p!.min);
      expect(v, name).toBeLessThanOrEqual(p!.max);
    }
  });
  it("has four cables from the notes played on the track: accent to env_amount, filter_decay and level, accent_build to the cutoff", () => {
    const rows = acid.connections!;
    expect(rows).toHaveLength(4);
    const view = rows.map((c) => ({ src: c.source.kind === "note" ? c.source.ref : "?", param: c.target.kind === "instrument" ? c.target.param : "?", min: c.min, max: c.max, mode: c.mode, depth: c.depth }));
    expect(view).toEqual([
      { src: "accent", param: "env_amount", min: 0, max: 3000, mode: "add", depth: 1 },
      { src: "accent", param: "filter_decay", min: 0.3, max: 0.12, mode: "add", depth: 1 },
      { src: "accent", param: "level", min: -6, max: -4, mode: "add", depth: 1 },
      { src: "accent_build", param: "cutoff", min: 300, max: 1500, mode: "add", depth: 1 },
    ]);
    for (const c of rows) {
      const param = c.target.kind === "instrument" ? c.target.param : "";
      expect(bass.parameters.some((p) => p.name === param), param).toBe(true);
    }
  });
});

describe("loading it on a track", () => {
  const store = () => createSynthStore(psyTemplate(() => "2026-09-29T12:00:00.000Z"));
  it("is one envelope: the instrument and the four cables, pointed at THIS track with fresh ids, and the song stays valid", () => {
    const s = store();
    const cmds = loadSoundCommands(s.getState().song, "bass", acid)!;
    expect(cmds.filter((c) => c.op === "add" && (c as { coll?: string }).coll === "connections")).toHaveLength(4);
    expect(s.getState().edit("Load Sound Acid", cmds)).toBe(true);
    const song = s.getState().song;
    expect(validateSong(song).problems.filter((p) => p.severity === "error")).toEqual([]);
    const cables = song.connections.filter((c) => c.source.kind === "note");
    expect(cables).toHaveLength(4);
    for (const c of cables) {
      expect(c.source).toMatchObject({ kind: "note", channel: "bass" });
      expect(c.target).toMatchObject({ kind: "instrument", channel: "bass" });
    }
    expect(new Set(cables.map((c) => c.id)).size).toBe(4);
    expect(song.channels.find((c) => c.id === "bass")!.instrument!.nodes[0]!.state.params).toMatchObject({ cutoff: 300, reso: 0.85, slide_time: 0.06 });
  });
  it("loads on another track's id too (the placeholder channel is replaced)", () => {
    const s = store();
    const song = s.getState().song;
    const asOther = loadSoundCommands(song, "bass", { ...acid, connections: acid.connections!.map((c) => ({ ...c, source: { ...c.source, channel: "somewhere-else" } as typeof c.source })) })!;
    s.getState().edit("Load", asOther);
    expect(s.getState().song.connections.filter((c) => c.source.kind === "note").every((c) => c.source.kind === "note" && c.source.channel === "bass")).toBe(true);
  });
  it("undo removes the cables and puts the old sound back, in one step", () => {
    const s = store();
    const before = s.getState().song;
    s.getState().edit("Load Sound Acid", loadSoundCommands(before, "bass", acid)!);
    s.getState().undo();
    expect(s.getState().song.connections).toEqual(before.connections);
    expect(s.getState().song.channels.find((c) => c.id === "bass")!.instrument).toEqual(before.channels.find((c) => c.id === "bass")!.instrument);
  });
  it("loading another Sound afterwards takes the Acid cables away with the old sound", () => {
    const s = store();
    s.getState().edit("Acid", loadSoundCommands(s.getState().song, "bass", acid)!);
    const plain = Sound.parse({ ...acid, id: "plain", name: "Plain", connections: [], tags: ["bass"] });
    s.getState().edit("Plain", loadSoundCommands(s.getState().song, "bass", plain)!);
    expect(s.getState().song.connections.filter((c) => c.source.kind === "note")).toEqual([]);
  });
  it("saving the track as a Sound keeps the note cables, so the Sound round-trips", () => {
    const s = store();
    s.getState().edit("Acid", loadSoundCommands(s.getState().song, "bass", acid)!);
    const draft = soundFromChannel(s.getState().song, "bass", { name: "My Acid", withEffects: false })!;
    expect(draft.connections).toHaveLength(4);
    expect(draft.connections!.every((c) => c.source.kind === "note")).toBe(true);
    expect(draft.macros).toBeUndefined(); // note cables alone do not invent macros
  });
  it("a Sound with a note cable does not make the engine refuse it: the cable validates against the converter's rules (no structural target)", () => {
    const s = store();
    const song = s.getState().song;
    const r = applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: key(), commands: loadSoundCommands(song, "bass", acid)! });
    expect(r.song.connections.filter((c) => c.source.kind === "note")).toHaveLength(4);
  });
});
