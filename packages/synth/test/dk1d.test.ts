// DK1d (P1.1–P1.4 contracts): the project file and its archive, asset relinking, the journal's replay rule, render jobs.
import { createHash } from "node:crypto";
import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  buildProject, CSP_FORMAT, importSong, JOB_TRANSITIONS, mediaOf, packCspz, ProjectError, readProject, remapAssets, RenderJob,
  replayDecision, Song, SONG_SCHEMA_VERSION, unpackCspz, verifyMedia, Workspace, type JournalEntry, type MediaEntry,
} from "../src/index.ts";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const wavA = new Uint8Array([82, 73, 70, 70, 1, 2, 3]), wavB = new Uint8Array([82, 73, 70, 70, 4, 5, 6, 7]);
const song = () => Song.parse({
  schemaVersion: 1, id: "s1", title: "Roll", created: "x", updated: "x", revision: 41,
  patterns: [{ id: "pa", kind: "audio", name: "Take", lengthBeats: 4, asset: { id: "lib-take", provider: "lyria" }, channel: "vox" }],
  channels: [
    { id: "drums", name: "Drums", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "drumkit", version: "0.1.0" }, state: { data: { pads: [{ asset: { id: "kit:psy-starter/snare" } }, { asset: { id: "lib-clap" } }, null] } } }] } },
    { id: "chop", name: "Chop", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "samplesynth", version: "0.1.0" }, state: { data: { sample: { id: "lib-chunk" }, root: 60, source: { asset: { id: "lib-take" }, start: 0, length: 1 } } } }] } },
    { id: "vox", name: "Vox", kind: "audio" },
  ],
});
const media = (): MediaEntry[] => [
  { id: "kit:psy-starter/snare", source: "builtin", name: "snare" },
  { id: "lib-clap", source: "library", sha256: sha(wavA), file: `media/${sha(wavA)}.wav`, name: "clap" },
  { id: "lib-chunk", source: "library", sha256: sha(wavB), file: `media/${sha(wavB)}.wav`, name: "chunk" },
  { id: "lib-take", source: "library", name: "take" },
];

describe("project media", () => {
  it("finds every asset a song uses, once: audio patterns, pads, Sample Synth samples and their source", () => {
    expect(mediaOf(song()).map((m) => `${m.source}:${m.id}`)).toEqual(["library:lib-take", "builtin:kit:psy-starter/snare", "library:lib-clap", "library:lib-chunk"]);
  });
  it("relinks every asset reference, and leaves the original song alone", () => {
    const s = song();
    const out = remapAssets(s, new Map([["lib-take", "new-take"], ["lib-clap", "new-clap"], ["lib-chunk", "new-chunk"]]));
    expect(mediaOf(out).map((m) => m.id)).toEqual(["new-take", "kit:psy-starter/snare", "new-clap", "new-chunk"]);
    expect(mediaOf(s).map((m) => m.id)[0]).toBe("lib-take");
  });
});

describe("the project file", () => {
  it("builds, and reads back with the song upgraded and validated", () => {
    const ws = Workspace.parse({ windows: [{ id: "w1", type: "playlist", x: 0, y: 0, w: 800, h: 400 }] });
    const p = buildProject({ song: song(), media: media(), workspace: ws, savedAt: "t" });
    expect(p.format).toBe(CSP_FORMAT);
    const r = readProject(JSON.parse(JSON.stringify(p)));
    expect(r.song.schemaVersion).toBe(SONG_SCHEMA_VERSION);
    expect(r.song.channels[0]!.inserts.edges.length).toBeGreaterThan(0);
    expect(r.project.workspace).toEqual(ws);
  });
  it("upgrades a v1 song stored in a project", () => {
    const p = { ...buildProject({ song: song(), media: media() }), song: { ...song(), schemaVersion: 1, channels: [] } };
    expect(readProject(JSON.parse(JSON.stringify(p))).upgradedFrom).toBe(1);
  });
  it("needs a media entry for every sample the song uses", () => {
    expect(() => buildProject({ song: song(), media: media().slice(0, 2) })).toThrow(/missing lib-take, lib-chunk/);
  });
  it("refuses, in words, something that is not a project, a damaged one, and one from a newer studio", () => {
    expect(() => readProject({ hello: 1 })).toThrow("That file isn't a Creation Studio project.");
    expect(() => readProject({ format: CSP_FORMAT, formatVersion: 9 })).toThrow(/newer studio/);
    expect(() => readProject({ format: CSP_FORMAT, formatVersion: 1, savedAt: "t", song: { schemaVersion: 2 } })).toThrow(ProjectError);
  });
  it("imports as a new song: new id, revision 0, assets relinked, missing media reported but kept", () => {
    const r = importSong(song(), { newId: "s9", assetMap: new Map([["lib-clap", "c2"], ["lib-chunk", "k2"]]), now: "n" });
    expect(r.song).toMatchObject({ id: "s9", revision: 0, created: "n", updated: "n" });
    expect(mediaOf(r.song).map((m) => m.id)).toEqual(["lib-take", "kit:psy-starter/snare", "c2", "k2"]);
    expect(r.missing).toEqual(["lib-take"]);
  });
});

describe("the .cspz archive", () => {
  const files = () => new Map([[`media/${sha(wavA)}.wav`, wavA], [`media/${sha(wavB)}.wav`, wavB]]);
  it("round-trips the project and its media, and verifies their checksums", async () => {
    const p = buildProject({ song: song(), media: media(), savedAt: "t" });
    const { json, files: got } = unpackCspz(packCspz(p, files()));
    expect(json).toEqual(JSON.parse(JSON.stringify(p)));
    expect(got).toEqual(files());
    expect(await verifyMedia(p, got, sha)).toEqual([]);
    got.set(`media/${sha(wavA)}.wav`, wavB);
    expect(await verifyMedia(p, got, sha)).toEqual(["clap doesn't match its checksum; the archive may be damaged."]);
  });
  it("refuses entries a project never has (a path that climbs out of the folder)", () => {
    const evil = zipSync({ "project.json": new TextEncoder().encode("{}"), "../../.bashrc": new Uint8Array([1]) });
    expect(() => unpackCspz(evil)).toThrow(/files a project never has/);
  });
  it("checks sizes and counts before inflating, and refuses what isn't a zip", () => {
    const p = buildProject({ song: song(), media: media(), savedAt: "t" });
    const z = packCspz(p, files());
    expect(() => unpackCspz(z, { maxEntries: 2, maxEntryBytes: 1e9, maxTotalBytes: 1e9, maxProjectJsonBytes: 1e9 })).toThrow(/too large/);
    expect(() => unpackCspz(z, { maxEntries: 99, maxEntryBytes: 1e9, maxTotalBytes: 1e9, maxProjectJsonBytes: 10 })).toThrow(/project.json is too large/);
    expect(() => unpackCspz(new Uint8Array([1, 2, 3, 4]))).toThrow("That file isn't a readable project archive.");
    expect(() => unpackCspz(zipSync({ [`media/${sha(wavA)}.wav`]: wavA }))).toThrow(/no project.json/);
  });
  it("refuses to pack a manifest whose files are missing", () => {
    const p = buildProject({ song: song(), media: media(), savedAt: "t" });
    expect(() => packCspz(p, new Map())).toThrow(/no bytes were given/);
  });
});

describe("the journal's replay rule", () => {
  const entry = (more: Partial<JournalEntry> = {}): JournalEntry => ({ songId: "s1", songFormat: SONG_SCHEMA_VERSION, baseRevision: 5, idempotencyKey: "key-12345", envelope: {}, at: "t", ...more });
  it("applies on its base, skips what the server has, branches when the song moved, and refuses an older format", () => {
    expect(replayDecision(entry(), { revision: 5 })).toBe("apply");
    expect(replayDecision(entry(), { revision: 6 }, new Set(["key-12345"]))).toBe("done");
    expect(replayDecision(entry(), { revision: 7 })).toBe("branch");
    expect(replayDecision(entry({ songFormat: 1 }), { revision: 5 })).toBe("refuse");
  });
});

describe("render jobs", () => {
  it("parse with defaults, and only move forward", () => {
    const j = RenderJob.parse({ id: "j1", kind: "export", songId: "s1", revision: 3, status: "queued", createdAt: "t" });
    expect(j).toMatchObject({ progress: 0, files: [], options: {} });
    expect(JOB_TRANSITIONS.queued).toContain("running");
    expect(JOB_TRANSITIONS.done).toEqual([]);
  });
});
