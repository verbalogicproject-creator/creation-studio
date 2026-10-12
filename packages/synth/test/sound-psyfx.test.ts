import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { applyEnvelope, Sound, PsyfxSeq } from "../src/index.ts";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";
import { addTrackCommands } from "../../../apps/web/src/pages/Synth/addtrack.ts";
import { loadSoundCommands } from "../../../apps/web/src/pages/Synth/sounds.ts";
import { psyfxAudition, psyfxDifferences, psyfxPhrase } from "../../../apps/web/scripts/audition-psyfx-phrases.ts";

const root = new URL("../../../apps/web/public/", import.meta.url);
const read = (file: string) => JSON.parse(fs.readFileSync(new URL(file, root), "utf8"));
const index = read("sounds/index.json").sounds as { id: string; module: string; file: string }[];
const entries = index.filter((entry) => entry.module === "psyfx" && entry.id.startsWith("fx-"));
const sounds = entries.map((entry) => Sound.parse(read(`sounds/${entry.file}`)));
type Parameter = { name: string; min: number; max: number; hidden?: boolean };
const parameters = (id: string) => new Map((read(`wam/${id}/descriptor.json`).parameters as Parameter[]).map((p) => [p.name, p]));

describe("FX4 factory Psy FX pack", () => {
  it("keeps the complete factory index in agreement with every Sound file", () => {
    const files = fs.readdirSync(new URL("sounds/", root), { recursive: true }).filter((file) => typeof file === "string" && file.endsWith(".json") && file !== "index.json").sort();
    expect(files).toEqual(index.map((entry) => entry.file).sort());
    expect(new Set(index.map((entry) => entry.id)).size).toBe(index.length);
    for (const entry of index) {
      const sound = Sound.parse(read(`sounds/${entry.file}`));
      expect(entry).toMatchObject({ id: sound.id, module: sound.module.id, name: sound.name, tags: sound.tags, description: sound.description });
    }
  });

  it("ships the requested palette, valid files and matching index entries", () => {
    expect(sounds).toHaveLength(40);
    expect(new Set(sounds.map((sound) => sound.id)).size).toBe(40);
    for (const [tag, count] of [["riser", 8], ["downlifter", 6], ["laser", 8], ["impact", 6], ["texture", 12]] as const) {
      expect(sounds.filter((sound) => sound.tags.includes(tag))).toHaveLength(count);
    }
    expect(fs.readdirSync(new URL("sounds/psyfx/", root)).sort()).toEqual(entries.map((e) => e.file.split("/")[1]).sort());
    for (const [i, sound] of sounds.entries()) {
      expect(sound.module.version).toBe(read("wam/psyfx/descriptor.json").version);
      expect(sound.description).toBeTruthy();
      expect(sound.description).not.toMatch(/[\r\n]/);
      expect(sound.origin).toBe("factory");
      expect(index.find((entry) => entry.id === sound.id)).toMatchObject({ id: sound.id, module: "psyfx", file: entries[i]!.file });
      expect(sound.params.level).toBeTypeOf("number");
    }
  });

  it("uses only public parameters within each real module's ranges, including carried inserts and modulators", () => {
    for (const sound of sounds) {
      const nodes = [{ module: sound.module, params: sound.params }, ...(sound.inserts?.nodes ?? []).map((node) => ({ module: node.module, params: node.state.params })), ...(sound.modulators ?? [])];
      for (const node of nodes) {
        const specs = parameters(node.module.id);
        for (const [name, value] of Object.entries(node.params)) {
          const spec = specs.get(name);
          expect(spec, `${sound.id}: ${node.module.id}.${name}`).toBeDefined();
          expect(spec!.hidden, `${sound.id}: host-owned ${name}`).not.toBe(true);
          expect(Number.isFinite(value)).toBe(true);
          expect(value, `${sound.id}: ${name}`).toBeGreaterThanOrEqual(spec!.min);
          expect(value, `${sound.id}: ${name}`).toBeLessThanOrEqual(spec!.max);
        }
      }
    }
  });

  it("carries complete sequencer data only on enabled Sounds, with matching timing and meaningful gates", () => {
    expect(sounds.filter((sound) => sound.params.seq_on === 1)).toHaveLength(5);
    for (const sound of sounds) {
      if (sound.params.seq_on !== 1) { expect(sound.data?.seq).toBeUndefined(); continue; }
      const pattern = PsyfxSeq.parse(sound.data!.seq);
      expect(pattern).toEqual(sound.data!.seq); // no silent fallback, clamping or padding needed
      expect(pattern.steps).toBe(sound.params.seq_steps);
      expect(["1/16", "1/8", "1/32", "1/8T", "1/16T"][sound.params.seq_rate!]).toBe(pattern.rate);
      expect(pattern.swing).toBe(sound.params.seq_swing);
      expect(pattern.lanes.gate.some((value) => value > 0)).toBe(true);
      if (sound.id.includes("riser-sequence") || sound.id.includes("down-sequence")) {
        const lane = pattern.lanes.filter;
        expect(lane[0]).toBe(sound.id.includes("riser") ? 0 : 1);
        expect(lane.at(-1)).toBe(sound.id.includes("riser") ? 1 : 0);
        expect(sound.params).toMatchObject({ mod1_source: 6, mod1_dest: 1 });
      }
      if (sound.id.includes("glitch")) {
        expect(pattern.rate).toBe("1/32");
        expect(pattern.lanes.prob.some((value) => value < 1)).toBe(true);
      }
    }
  });

  it("applies data, random cables and inserts through one envelope; inverse restores the track", () => {
    const template = psyTemplate(() => "2026-10-12");
    const base = applyEnvelope(template, { baseRevision: 0, idempotencyKey: "fx4-add-track", commands: addTrackCommands(template, "psyfx")! }).song;
    const channel = base.channels.find((c) => c.instrument?.nodes.some((node) => node.module.id === "psyfx"))!.id;
    for (const sound of sounds) {
      const commands = loadSoundCommands(base, channel, sound)!;
      const result = applyEnvelope(base, { baseRevision: base.revision, idempotencyKey: `fx4-${sound.id}`, commands });
      expect(result.song.revision).toBe(base.revision + 1);
      const node = result.song.channels.find((c) => c.id === channel)!.instrument!.nodes.find((n) => n.module.id === "psyfx")!;
      expect(node.state.params).toEqual(sound.params);
      expect(node.state.data).toEqual(sound.data ?? {});
      if (sound.modulators?.length) {
        expect(result.song.connections.find((c) => c.source.kind === "modulator" && c.target.kind === "instrument" && c.target.param === "vox_mouth")).toMatchObject({ source: { channel, ref: "chatter" }, target: { channel }, mode: "set" });
      }
      if (sound.inserts?.nodes.some((n) => n.module.id === "delay")) {
        // A wet-only delay must have a direct parallel path in this Sound's insert graph.
        expect(sound.inserts.edges.some((edge) => edge.from.node === "in" && edge.to.node !== "delay1")).toBe(true);
      }
      const restored = applyEnvelope(result.song, { baseRevision: result.song.revision, idempotencyKey: `fx4-undo-${sound.id}`, commands: result.inverse }).song;
      expect(restored.channels).toEqual(base.channels);
      expect(restored.connections).toEqual(base.connections);
    }
  });

  it("renders length-matched sweeps, beat lasers, bar impacts and held textures with restricted kick accompaniment", () => {
    const template = psyTemplate();
    for (const sound of sounds) {
      const phrase = psyfxPhrase(sound);
      const audition = psyfxAudition(template, "bass", sound);
      const solo = psyfxAudition(template, "bass", sound, false);
      expect(audition.tempo[0]!.bpm).toBe(145);
      expect(audition.lanes[0]!.blocks[0]!.length).toBe(phrase.endBeat);
      expect(audition.patterns).toHaveLength(1);
      expect(audition.patterns[0]!.kind === "midi" && audition.patterns[0]!.notes.bass).toEqual(phrase.notes);
      expect(solo.channels.filter((c) => c.solo).map((c) => c.id)).toEqual(["bass"]);
      expect(solo.patterns[0]!.kind === "midi" && solo.patterns[0]!.notes.kick).toBeUndefined();
      if (phrase.group === "riser" || phrase.group === "downlifter") {
        expect(phrase.notes).toHaveLength(1);
        expect(phrase.notes[0]!.duration).toBe(sound.params.length! * 4);
        expect(phrase.kicks).toHaveLength(phrase.group === "riser" ? 1 : 0);
        if (phrase.group === "riser") expect(phrase.kicks[0]!.start).toBe(phrase.notes[0]!.duration);
      } else if (phrase.group === "laser") {
        expect(phrase.notes.map((note) => note.start)).toEqual(Array.from({ length: 16 }, (_, i) => i));
        expect(phrase.kicks).toHaveLength(0);
      } else if (phrase.group === "impact") {
        expect(phrase.notes).toHaveLength(4);
        expect(phrase.kicks).toHaveLength(4);
        for (let i = 1; i < 4; i++) expect(phrase.notes[i]!.start - phrase.notes[i - 1]!.start).toBeCloseTo(4);
      } else {
        expect(phrase.notes).toHaveLength(1);
        expect(phrase.notes[0]!.duration).toBe(16);
        expect(phrase.kicks).toHaveLength(0);
      }
    }
  });

  it("flags gain-only copies and separates distinct spectral/envelope fixtures", () => {
    const row = (file: string, high: boolean) => ({ file, seconds: 1, peakDb: -16, rmsDb: -22, clipped: 0, nonfinite: 0, centroidHz: high ? 9000 : 200,
      stereoSide: 0, envelope: Array(32).fill(1) as number[], spectrum: Array.from({ length: 24 }, (_, i) => (i === (high ? 22 : 2) ? 1 : 0)),
      wave: Array.from({ length: 65536 }, (_, i) => Math.sin(i * (high ? 0.7 : 0.01))) });
    expect(psyfxDifferences([row("a", false), row("copy", false)]).every((r) => r.nearlyIdentical)).toBe(true);
    expect(psyfxDifferences([row("low", false), row("high", true)]).every((r) => !r.nearlyIdentical)).toBe(true);
  });
});
