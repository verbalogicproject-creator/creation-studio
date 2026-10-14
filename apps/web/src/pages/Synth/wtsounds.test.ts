// The Wavetable Sounds (WT4): every shipped Sound names real parameters inside their ranges, real tables, matrix rows that point at real sources and targets,
// and cables that point at parameters the instrument has. No measured numbers are pinned here (levels come from the audition tuning).
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { applyCommands, Song, Sound, WT_FACTORY_IDS } from "@creation-studio/synth";

const pub = (rel: string) => new URL(`../../../public/${rel}`, import.meta.url);
const read = (rel: string) => JSON.parse(fs.readFileSync(pub(rel), "utf8"));
const descriptor = read("wam/wavetable/descriptor.json") as { parameters: { name: string; min: number; max: number }[]; modulation: { sources: string[]; targets: string[] } };
const range = new Map(descriptor.parameters.map((p) => [p.name, p]));
const shipped = new Set((read("wavetables/index.json") as { tables: { id: string }[] }).tables.map((t) => t.id));
const index = read("sounds/index.json") as { sounds: { id: string; module: string; file: string }[] };
const entries = index.sounds.filter((s) => s.module === "wavetable");
const sounds = entries.map((e) => ({ entry: e, sound: Sound.parse(read(`sounds/${e.file}`)) }));
const group = (id: string) => id.split("-")[1];

describe("the Wavetable Sounds", () => {
  it("applies every factory Sound without rewriting its saved parameters or table/shape data", () => {
    const song = Song.parse({ schemaVersion: 1, id: "wt-sounds", title: "WT Sounds", created: "x", updated: "x", seed: 7,
      channels: [{ id: "wt", name: "WT", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "wavetable", version: "0.4.0" }, state: {} }] } }] });
    for (const { sound } of sounds) {
      const result = applyCommands(song, [{ op: "apply_sound", channel: "wt", sound }]);
      const node = result.song.channels[0]!.instrument!.nodes[0]!;
      expect(node.state.params, sound.id).toEqual(sound.params); expect(node.state.data, sound.id).toEqual(sound.data);
    }
  });
  it("ships thirty in the five groups of the brief, plus W1, W2, W3 and W4 expansion Sounds", () => {
    const count: Record<string, number> = {};
    for (const { entry } of sounds) count[group(entry.id)!] = (count[group(entry.id)!] ?? 0) + 1;
    expect(count).toEqual({ lead: 6, pad: 6, pluck: 5, bass: 5, psy: 8, w1: 3, w2: 3, w3: 2, w4: 3 });
  });
  it("each Sound is for the Wavetable, has a plain description, tags and unique ids", () => {
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
    for (const { sound } of sounds) {
      expect(sound.module.id).toBe("wavetable");
      expect(sound.origin).toBe("factory");
      expect(sound.tags).toContain("wavetable");
      expect(sound.description && sound.description.length > 20).toBe(true);
      expect(sound.description!.length).toBeLessThanOrEqual(400);
    }
  });
  it("every parameter exists and is inside its range", () => {
    for (const { sound } of sounds) for (const [name, value] of Object.entries(sound.params)) {
      const p = range.get(name);
      expect(p, `${sound.id}: unknown parameter ${name}`).toBeDefined();
      expect(value, `${sound.id}.${name}`).toBeGreaterThanOrEqual(p!.min);
      expect(value, `${sound.id}.${name}`).toBeLessThanOrEqual(p!.max);
    }
  });
  it("the mod matrix rows name real sources and targets, and never use a slot twice", () => {
    for (const { sound } of sounds) for (let slot = 1; slot <= 16; slot++) {
      const s = sound.params[`mod${slot}_source`], t = sound.params[`mod${slot}_target`];
      expect(s === undefined, `${sound.id} slot ${slot}`).toBe(t === undefined);
      if (s === undefined || t === undefined) continue;
      expect(descriptor.modulation.sources[s], `${sound.id} slot ${slot} source`).toBeDefined();
      expect(descriptor.modulation.targets[t], `${sound.id} slot ${slot} target`).toBeDefined();
      expect(s, `${sound.id} slot ${slot} is empty`).toBeGreaterThan(0);
      expect(t).toBeGreaterThan(0);
    }
  });
  it("both oscillators name a real table: a generated one or a shipped one", () => {
    for (const { sound } of sounds) for (const key of ["osc1Table", "osc2Table"]) {
      const ref = (sound.data as Record<string, { kind: string; id: string }>)[key]!;
      expect(ref, `${sound.id}.${key}`).toBeDefined();
      if (ref.kind === "factory") expect(WT_FACTORY_IDS, `${sound.id}.${key}`).toContain(ref.id);
      else {
        expect(ref.kind).toBe("asset");
        expect(shipped.has(ref.id), `${sound.id}.${key} ${ref.id}`).toBe(true);
        expect(fs.existsSync(pub(`wavetables/${ref.id.slice(3)}.wav`)), `${ref.id} file`).toBe(true);
      }
    }
  });
  it("cables come from modulators the Sound carries and go to parameters the instrument has", () => {
    for (const { sound } of sounds) for (const c of sound.connections ?? []) {
      expect(c.source.kind).toBe("modulator");
      expect((sound.modulators ?? []).map((m) => m.id), sound.id).toContain((c.source as { ref: string }).ref);
      expect(c.target.kind).toBe("instrument");
      const p = range.get((c.target as { param: string }).param);
      expect(p, `${sound.id}: cable target`).toBeDefined();
      expect(c.min).toBeGreaterThanOrEqual(p!.min); expect(c.max).toBeLessThanOrEqual(p!.max);
    }
  });
  it("each Sound's level is a real output level, and the effects it carries are real", () => {
    for (const { sound } of sounds) {
      const level = sound.params.level!;
      expect(level).toBeGreaterThanOrEqual(-60); expect(level).toBeLessThanOrEqual(6);
      for (const n of sound.inserts?.nodes ?? []) expect(fs.existsSync(pub(`wam/${n.module.id}/descriptor.json`)), `${sound.id}: ${n.module.id}`).toBe(true);
    }
  });
  it("the Sounds differ from each other: no two share a table pair and the same parameters", () => {
    const seen = new Set<string>();
    for (const { sound } of sounds) {
      const key = JSON.stringify([sound.data, sound.params]);
      expect(seen.has(key), sound.id).toBe(false);
      seen.add(key);
    }
  });
});
