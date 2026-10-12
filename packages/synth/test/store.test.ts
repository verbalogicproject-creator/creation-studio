import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { dataDir } from "@creation-studio/core";
import { applyToSong, createSong, getSong, listSongs, listVersions, restoreVersion } from "../src/node/index.ts";
import { inspectRegion, StaleRevisionError, validateSong } from "../src/index.ts";

describe("song store", () => {
  it("creates the psy template, applies commands atomically, keeps the last good copy", async () => {
    const s = createSong("Store test", { template: "psy" });
    expect(listSongs().some((x) => x.id === s.id)).toBe(true);
    expect(inspectRegion(s, 0, 4).notesPerChannel).toEqual({ kick: 4, bass: 12, drums: 19 });
    const r = await applyToSong(s.id, { baseRevision: 0, idempotencyKey: "store-key-1", commands: [{ op: "set", field: "title", value: "Renamed" }] });
    expect(r.revision).toBe(1);
    expect(getSong(s.id).title).toBe("Renamed");
    const lastGood = path.join(dataDir, "songs", `${s.id}.last-good.json`);
    expect(JSON.parse(fs.readFileSync(lastGood, "utf8")).title).toBe("Store test");
    expect(fs.readdirSync(path.join(dataDir, "songs")).some((f) => f.includes(".tmp-"))).toBe(false);
  });
  it("refuses stale edits, replays retries, and serialises concurrent writes", async () => {
    const s = createSong("Concurrency", { template: "psy" });
    const env = { baseRevision: 0, idempotencyKey: "store-key-2", commands: [{ op: "set" as const, field: "swing" as const, value: 0.2 }] };
    const [a, b] = await Promise.all([applyToSong(s.id, env), applyToSong(s.id, env)]);
    expect(a.revision).toBe(1);
    expect(b.replayed).toBe(true);
    await expect(applyToSong(s.id, { ...env, idempotencyKey: "store-key-3" })).rejects.toThrow(StaleRevisionError);
    expect(getSong(s.id).revision).toBe(1);
  });
  it("keeps versions and restores one as a new revision", async () => {
    const s = createSong("Versions", { template: "psy" });
    await applyToSong(s.id, { baseRevision: 0, idempotencyKey: "store-key-4", commands: [{ op: "set", field: "title", value: "Changed" }] });
    expect(listVersions(s.id).map((v) => v.label)).toContain("created");
    const back = restoreVersion(s.id, 0);
    expect(back.title).toBe("Versions");
    expect(back.revision).toBe(2);
  });
  it("leaves a song it can't read untouched", () => {
    const s = createSong("Broken", {});
    const f = path.join(dataDir, "songs", `${s.id}.json`);
    fs.writeFileSync(f, JSON.stringify({ ...s, schemaVersion: 42 }));
    expect(() => getSong(s.id)).toThrow(/newer studio/);
    expect(JSON.parse(fs.readFileSync(f, "utf8")).schemaVersion).toBe(42);
  });
});

describe("the psy template (the agent path makes the same song the page does)", () => {
  it("gives every instrument channel an instrument, validates clean and honours the tempo", () => {
    const s = createSong("Template", { template: "psy", bpm: 138 });
    const instruments = s.channels.filter((c) => c.kind === "instrument");
    expect(instruments.map((c) => c.id)).toEqual(["kick", "bass", "drums"]);
    expect(instruments.every((c) => (c.instrument?.nodes.length ?? 0) > 0)).toBe(true);
    expect(validateSong(s).problems.filter((p) => /no instrument/.test(p.message))).toEqual([]);
    expect(s.tempo).toEqual([{ beat: 0, bpm: 138 }]);
    expect([s.id, s.title]).not.toContain("template-psy");
    expect(s.title).toBe("Template");
  });
});
