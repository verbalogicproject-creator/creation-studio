vi.hoisted(async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "studio-dk2-test-"));
});
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "@creation-studio/core";
import { describe, expect, it, vi } from "vitest";
import { applyToSong, appliedKeys, createSong, getSong } from "@creation-studio/synth/node";

describe("disk idempotency", () => {
  it("replays once after a simulated process restart without storing songs per key", async () => {
    const song = createSong("Restart receipt");
    const envelope = { baseRevision: 0, idempotencyKey: "disk-restart-key", commands: [{ op: "set" as const, field: "title" as const, value: "Saved once" }] };
    await applyToSong(song.id, envelope);
    vi.resetModules();
    const restarted = await import("../../../packages/synth/src/node/store.ts");
    expect(restarted.appliedKeys(song.id, [envelope.idempotencyKey])).toEqual([envelope.idempotencyKey]);
    expect((await restarted.applyToSong(song.id, envelope)).replayed).toBe(true);
    expect(getSong(song.id).revision).toBe(1);
    expect(appliedKeys(song.id, ["not-seen-key"])).toEqual([]);
  });
  it("keeps only 200 compact receipts and recovers them from the atomic song write", async () => {
    const song = createSong("Receipt bounds");
    for (let revision = 0; revision < 201; revision++) await applyToSong(song.id, { baseRevision: revision, idempotencyKey: `bounded-key-${revision}`, commands: [{ op: "set", field: "title", value: `Receipt ${revision}` }] });
    const disk = JSON.parse(fs.readFileSync(path.join(dataDir, "songs", `${song.id}.applied.json`), "utf8"));
    expect(disk).toHaveLength(200); expect(disk.every((row: [string, Record<string, unknown>]) => !("song" in row[1]))).toBe(true);
    fs.rmSync(path.join(dataDir, "songs", `${song.id}.applied.json`));
    vi.resetModules(); const restarted = await import("../../../packages/synth/src/node/store.ts");
    expect(restarted.appliedKeys(song.id, ["bounded-key-0", "bounded-key-200"])).toEqual(["bounded-key-200"]);
    expect((await restarted.applyToSong(song.id, { baseRevision: 200, idempotencyKey: "bounded-key-200", commands: [{ op: "set", field: "title", value: "Receipt 200" }] })).replayed).toBe(true);
    expect(getSong(song.id).revision).toBe(201);
  });

});
