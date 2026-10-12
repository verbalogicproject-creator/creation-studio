// The song routes through the sub-app's .request(), on the throwaway data folder vitest sets.
import { describe, expect, it } from "vitest";
import { songRoutes } from "../src/synth.ts";

const post = (path: string, body: unknown) => songRoutes.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const tempo = (bpm: number) => ({ op: "set", field: "tempo", value: [{ beat: 0, bpm }] });
const envelope = (baseRevision: number, key: string, commands: unknown[] = [tempo(150)]) => ({ baseRevision, idempotencyKey: key, commands, label: "Test edit", source: "ui" });
async function newSong(title = "Route test") {
  const res = await post("/", { title, bpm: 140, template: "psy" });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; revision: number; title: string };
}

describe("song routes", () => {
  it("creates, lists and gets a song", async () => {
    const song = await newSong("Listed song");
    expect(song.title).toBe("Listed song");
    expect(song.revision).toBe(0);

    const list = (await (await songRoutes.request("/")).json()) as { id: string; title: string }[];
    expect(list.some((s) => s.id === song.id && s.title === "Listed song")).toBe(true);

    const got = await songRoutes.request(`/${song.id}`);
    expect(got.status).toBe(200);
    expect(((await got.json()) as { id: string }).id).toBe(song.id);
  });

  it("refuses a bad create body with 422", async () => {
    expect((await post("/", { bpm: 140 })).status).toBe(422);
    expect((await post("/", { title: "x", template: "nope" })).status).toBe(422);
    expect((await post("/", { title: "x", bpm: 9000 })).status).toBe(422);
  });

  it("applies a command envelope and reports the revision, changes and inverse", async () => {
    const song = await newSong();
    const res = await post(`/${song.id}/commands`, envelope(0, "apply-key-0001"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { revision: number; changes: unknown[]; inverse: unknown[]; problems: unknown[]; replayed: boolean };
    expect(body.revision).toBe(1);
    expect(body.changes).toEqual([{ op: "set", path: "tempo" }]);
    expect(body.inverse).toHaveLength(1);
    expect(Array.isArray(body.problems)).toBe(true);
    expect(body.replayed).toBe(false);

    const after = (await (await songRoutes.request(`/${song.id}`)).json()) as { revision: number; tempo: { bpm: number }[] };
    expect(after.revision).toBe(1);
    expect(after.tempo[0]!.bpm).toBe(150);
  });

  it("replays the same idempotency key instead of applying twice", async () => {
    const song = await newSong();
    const first = (await (await post(`/${song.id}/commands`, envelope(0, "replay-key-0001"))).json()) as { revision: number; replayed: boolean };
    const again = await post(`/${song.id}/commands`, envelope(0, "replay-key-0001"));
    expect(again.status).toBe(200);
    const second = (await again.json()) as { revision: number; replayed: boolean };
    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.revision).toBe(first.revision);
    expect(((await (await songRoutes.request(`/${song.id}`)).json()) as { revision: number }).revision).toBe(1);
  });

  it("answers 409 with the current revision when the base is stale", async () => {
    const song = await newSong();
    await post(`/${song.id}/commands`, envelope(0, "stale-key-00001"));
    const res = await post(`/${song.id}/commands`, envelope(0, "stale-key-00002", [tempo(160)]));
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: string; current: number };
    expect(body.current).toBe(1);
    expect(body.error).toMatch(/changed/);
  });

  it("answers 422 with problems for a command that breaks the song, and for a malformed envelope", async () => {
    const song = await newSong();
    const broken = await post(`/${song.id}/commands`, envelope(0, "invalid-key-001", [{ op: "remove", coll: "channels", id: "no-such-channel" }]));
    expect(broken.status).toBe(422);
    expect(((await broken.json()) as { error: string }).error).toMatch(/no-such-channel/);

    // A command that leaves a block pointing at a missing pattern fails the whole-song check, with problems listed.
    const dangling = await post(`/${song.id}/commands`, envelope(0, "invalid-key-002", [{ op: "remove", coll: "patterns", id: "roll" }]));
    expect(dangling.status).toBe(422);
    expect(((await dangling.json()) as { problems: { severity: string }[] }).problems.some((p) => p.severity === "error")).toBe(true);

    const shape = await post(`/${song.id}/commands`, { baseRevision: 0, idempotencyKey: "short", commands: [] });
    expect(shape.status).toBe(422);
    expect(((await shape.json()) as { problems: unknown[] }).problems.length).toBeGreaterThan(0);

    const verb = await post(`/${song.id}/commands`, envelope(0, "invalid-key-003", [{ op: "generate_music" }]));
    expect(verb.status).toBe(422);

    // Nothing was applied.
    expect(((await (await songRoutes.request(`/${song.id}`)).json()) as { revision: number }).revision).toBe(0);
  });

  it("answers 404 for an unknown song, and for ids that try to leave the folder", async () => {
    expect((await songRoutes.request("/song-nope0000")).status).toBe(404);
    expect((await post("/song-nope0000/commands", envelope(0, "missing-key-001"))).status).toBe(404);
    expect((await songRoutes.request("/song-nope0000/versions")).status).toBe(404);
    expect((await post("/song-nope0000/versions/0/restore", {})).status).toBe(404);
    expect((await songRoutes.request("/song-nope0000/inspect?from=0&to=4")).status).toBe(404);
    expect((await songRoutes.request("/%2e%2e%2fsecret")).status).toBe(404);
    expect((await songRoutes.request("/.hidden")).status).toBe(404);
  });

  it("lists versions and restores an old one as a new revision", async () => {
    const song = await newSong();
    await post(`/${song.id}/commands`, envelope(0, "restore-key-001"));
    const versions = (await (await songRoutes.request(`/${song.id}/versions`)).json()) as { revision: number; label: string }[];
    expect(versions.map((v) => v.revision)).toContain(0);

    const res = await post(`/${song.id}/versions/0/restore`, {});
    expect(res.status).toBe(200);
    const restored = (await res.json()) as { revision: number; song: { tempo: { bpm: number }[] } };
    expect(restored.revision).toBe(2);
    expect(restored.song.tempo[0]!.bpm).toBe(140);

    const missing = await post(`/${song.id}/versions/99/restore`, {});
    expect(missing.status).toBe(404);
    expect((await post(`/${song.id}/versions/abc/restore`, {})).status).toBe(422);
  });

  it("inspects a region", async () => {
    const song = await newSong();
    const res = await songRoutes.request(`/${song.id}/inspect?from=0&to=4`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { region: { from: number; to: number }; notesPerChannel: Record<string, number> };
    expect(body.region).toEqual({ from: 0, to: 4 });
    expect(Object.keys(body.notesPerChannel)).toEqual(["kick", "bass", "drums"]);

    expect((await songRoutes.request(`/${song.id}/inspect?from=8&to=4`)).status).toBe(422);
    expect((await songRoutes.request(`/${song.id}/inspect?from=x&to=4`)).status).toBe(422);
  });

  it("measures the kick and bass fit of a saved song and refuses a song without the pair (INV-036)", async () => {
    const song = await newSong("Fit route");
    const res = await post(`/${song.id}/fit`, {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as { kick: string; bass: string; fit: { verdict: string; tailMs: number } };
    expect(["clean", "tight", "muddy", "unknown"]).toContain(body.fit.verdict);
    expect(body.kick).not.toBe(body.bass);
    expect((await post(`/${song.id}/fit`, { kick: "nope" })).status).toBe(422);
    expect((await post(`/song-doesnotexist/fit`, {})).status).toBe(404);
  });
});
