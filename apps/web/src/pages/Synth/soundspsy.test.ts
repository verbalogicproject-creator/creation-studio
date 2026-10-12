// The psychedelic Sound pack (bells, pads, plucks, lasers, psychedelic): every Sound validates against the schema, names only parameters its module and its effects
// really have, stays inside their ranges (stepped ones on a whole step), has its cables pointed at parameters that exist, is in the index, and loads onto a track
// in one envelope. No measured numbers: the levels are checked by the audition script, not here.
import fs from "node:fs";
import { Sound, applyEnvelope, type Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { addTrackCommands } from "./addtrack.ts";
import { loadSoundCommands } from "./sounds.ts";
import { psyTemplate } from "./template.ts";

const pub = new URL("../../../public/", import.meta.url);
const read = (rel: string) => JSON.parse(fs.readFileSync(new URL(rel, pub), "utf8"));
type P = { name: string; min: number; max: number; step?: number };
const descriptors = new Map<string, { version: string; parameters: P[] }>();
const descriptor = (id: string) => {
  if (!descriptors.has(id)) descriptors.set(id, read(`wam/${id}/descriptor.json`));
  return descriptors.get(id)!;
};
const index = read("sounds/index.json") as { sounds: { id: string; module: string; file: string; tags: string[]; description: string }[] };
const GROUPS: Record<string, number> = { bell: 6, pad: 6, pluck: 6, laser: 6, psy: 12 };
const pack = index.sounds.filter((s) => Object.keys(GROUPS).some((g) => s.id.startsWith(`${g}-`)));

/** A value lies inside its parameter, and a stepped parameter's value lies on its step. */
function checkParams(owner: string, module: string, params: Record<string, number>) {
  const known = new Map(descriptor(module).parameters.map((p) => [p.name, p]));
  for (const [name, value] of Object.entries(params)) {
    const p = known.get(name);
    expect(p, `${owner}: ${module} has no parameter ${name}`).toBeDefined();
    expect(value, `${owner}: ${name}=${value} is outside ${p!.min}..${p!.max}`).toBeGreaterThanOrEqual(p!.min);
    expect(value, `${owner}: ${name}=${value} is outside ${p!.min}..${p!.max}`).toBeLessThanOrEqual(p!.max);
    if (p!.step !== undefined && p!.step >= 1) expect(Number.isInteger((value - p!.min) / p!.step), `${owner}: ${name}=${value} is off its step`).toBe(true);
  }
}

describe("the psychedelic Sound pack", () => {
  it("has 36 Sounds in the five groups, each tagged with its group, described, and in the index", () => {
    for (const [g, n] of Object.entries(GROUPS)) expect(pack.filter((s) => s.id.startsWith(`${g}-`)), g).toHaveLength(n);
    expect(pack).toHaveLength(36);
    for (const s of pack) {
      expect(s.tags, s.id).toContain(s.id.startsWith("psy-") ? "psychedelic" : s.id.split("-")[0]);
      expect(s.description.length, s.id).toBeGreaterThan(20);
      expect(Sound.parse(read(`sounds/${s.file}`)).origin, s.id).toBe("factory");
    }
  });

  it("uses only real parameter names inside their ranges, on the instrument and on every effect in its chain", () => {
    for (const s of pack) {
      const sound = Sound.parse(read(`sounds/${s.file}`));
      expect(["fm", "litesynth", "acid"], s.id).toContain(sound.module.id);
      expect(sound.module.version, s.id).toBe(descriptor(sound.module.id).version);
      checkParams(s.id, sound.module.id, sound.params);
      for (const node of sound.inserts?.nodes ?? []) {
        expect(node.module.version, `${s.id} ${node.id}`).toBe(descriptor(node.module.id).version);
        checkParams(`${s.id} ${node.id}`, node.module.id, node.state.params);
      }
    }
  });

  it("points every cable at a parameter that exists, within its range, on the instrument or an effect the Sound carries", () => {
    let cables = 0;
    for (const s of pack) {
      const sound = Sound.parse(read(`sounds/${s.file}`));
      for (const c of sound.connections ?? []) {
        cables++;
        expect(c.source.kind, `${s.id} ${c.id}`).toBe("note");
        const t = c.target;
        const module = t.kind === "instrument" ? sound.module.id : t.kind === "insert" ? sound.inserts?.nodes.find((n) => n.id === t.node)?.module.id : undefined;
        expect(module, `${s.id} ${c.id}: the cable's target is not on the instrument or in the Sound's chain`).toBeDefined();
        if (t.kind === "instrument" || t.kind === "insert") checkParams(`${s.id} ${c.id}`, module!, { [t.param]: c.min });
        if (t.kind === "instrument" || t.kind === "insert") checkParams(`${s.id} ${c.id}`, module!, { [t.param]: c.max });
      }
    }
    expect(cables).toBeGreaterThan(0);
  });

  it("loads onto a new track of its instrument in one envelope that validates, cables included", () => {
    for (const s of pack) {
      const sound = Sound.parse(read(`sounds/${s.file}`));
      let song: Song = psyTemplate(() => "2026-10-12");
      const before = new Set(song.channels.map((c) => c.id));
      song = applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `psy-add-${s.id}`, commands: addTrackCommands(song, sound.module.id as never)! }).song;
      const channel = song.channels.find((c) => !before.has(c.id))!.id;
      const commands = loadSoundCommands(song, channel, sound)!;
      expect(commands, s.id).toBeDefined();
      const next = applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `psy-load-${s.id}`, commands }).song;
      expect(next.connections.length, s.id).toBe(song.connections.length + (sound.connections?.length ?? 0));
    }
  });
});
