import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addAsset, assetPath, assetReferences, AssetInUseError, dataDir, deleteAsset, getAsset, type Asset } from "../src/index.ts";

const files: string[] = [];
const assets: Asset[] = [];
let parents: string;
function write(folder: string, name: string, doc: unknown) {
  const file = path.join(dataDir, folder, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc));
  files.push(file);
  return file;
}
async function asset(extra = {}) {
  const a = await addAsset({ source: "upload", model: "test", kind: "image", title: "Reference fixture", prompt: "", audio: Buffer.from("fixture"), ext: "png", mime: "image/png", ...extra });
  assets.push(a);
  return a;
}
beforeEach(() => {
  parents = path.join(dataDir, `absent-parents-${crypto.randomUUID()}`);
  vi.stubEnv("STUDIO_PARENTS_DIR", parents);
});
afterEach(() => {
  for (const file of files.splice(0)) fs.rmSync(file, { force: true });
  fs.rmSync(parents, { recursive: true, force: true });
  for (const a of assets.splice(0).reverse()) deleteAsset(a.id);
  vi.unstubAllEnvs();
});

describe("asset deletion references", () => {
  it("protects songs, version snapshots and last-good copies", async () => {
    const a = await asset();
    const song = { id: "ref-song", title: "Texture", channels: [], patterns: [{ kind: "audio", asset: { id: a.id } }] };
    write("songs", "ref-song.json", song);
    write("songs", "ref-song.versions/00000001.json", { song, label: "Before edit" });
    write("songs", "ref-song.last-good.json", song);
    expect(assetReferences(a.id)).toEqual(expect.arrayContaining([
      { kind: "song", id: "ref-song", label: "Texture" },
      { kind: "version", id: "ref-song/00000001", label: "Texture · Before edit" },
      { kind: "version", id: "ref-song/ref-song.last-good", label: "Texture · ref-song.last-good" },
    ]));
    expect(() => deleteAsset(a.id)).toThrow(AssetInUseError);
    expect(getAsset(a.id)).not.toBeNull();
    expect(fs.existsSync(assetPath(a))).toBe(true);
  });

  it.each(["drumkit", "samplesynth"])("reuses the sampler lookup for %s songs", async (module) => {
    const a = await asset();
    const data = module === "drumkit" ? { pads: [{ asset: { id: a.id } }] } : { sample: { id: a.id } };
    write("songs", "ref-instrument.json", { id: "ref-instrument", title: "Sampler", patterns: [], channels: [{ instrument: { nodes: [{ module: { id: module }, state: { data } }] } }] });
    expect(assetReferences(a.id)).toContainEqual({ kind: "song", id: "ref-instrument", label: "Sampler" });
  });

  it("protects Sounds, kits, edit current/undo/redo, child assets and render dependencies", async () => {
    const a = await asset();
    write("sounds", "samplesynth/ref-sound.json", { id: "ref-sound", name: "Pad", data: { sample: { id: a.id } } });
    write("kits", "ref-kit/kit.json", { name: "Drums", pads: [{ asset: { id: a.id } }] });
    for (const field of ["current", "undo", "redo"]) {
      const project = { id: `ref-edit-${field}`, title: `Edit ${field}`, tracks: [{ clips: [{ sourceId: a.id }] }] };
      write("edits", `ref-edit-${field}.json`, { current: { ...project, tracks: [] }, [field]: field === "current" ? project : [project] });
    }
    const child = await asset({ parentId: a.id, title: "Slice" });
    const render = await asset({ title: "Mix", meta: { editList: { tracks: [{ clips: [{ sourceId: a.id }] }] } } });
    expect(assetReferences(a.id)).toEqual(expect.arrayContaining([
      { kind: "sound", id: "ref-sound", label: "Pad" },
      { kind: "kit", id: "ref-kit", label: "Drums" },
      ...["current", "undo", "redo"].map((field) => ({ kind: "edit", id: `ref-edit-${field}`, label: `Edit ${field}` })),
      { kind: "asset", id: child.id, label: "Slice" },
      { kind: "asset", id: render.id, label: "Mix" },
    ]));
    expect(() => deleteAsset(a.id)).toThrow(AssetInUseError);
  });

  it("skips an absent parents directory and deletes an unused asset", async () => {
    const a = await asset();
    expect(fs.existsSync(parents)).toBe(false);
    expect(assetReferences(a.id)).toEqual([]);
    deleteAsset(a.id);
    expect(getAsset(a.id)).toBeNull();
    expect(fs.existsSync(path.dirname(assetPath(a)))).toBe(false);
  });

  it("protects parents asset ids and narration take filenames", async () => {
    const a = await asset({ meta: { projectTake: "line.hash.stamp.wav" } });
    const story = path.join(parents, "story/audio/scene-01");
    fs.mkdirSync(story, { recursive: true });
    fs.writeFileSync(path.join(story, "candidates.json"), JSON.stringify([{ id: "line", takes: [{ file: "line.hash.stamp.wav" }] }]));
    fs.writeFileSync(path.join(story, "music.wav.json"), JSON.stringify({ asset: a.id, title: "Music take" }));
    expect(assetReferences(a.id)).toEqual([
      { kind: "parents", id: "story/audio/scene-01/candidates.json", label: "story/audio/scene-01/candidates.json" },
      { kind: "parents", id: "story/audio/scene-01/music.wav.json", label: "Music take" },
    ]);
    expect(() => deleteAsset(a.id)).toThrow(AssetInUseError);
  });

  it("fails closed on a corrupt document", async () => {
    const a = await asset();
    const file = write("edits", "ref-corrupt.json", {});
    fs.writeFileSync(file, "{broken");
    expect(() => deleteAsset(a.id)).toThrow();
    expect(getAsset(a.id)).not.toBeNull();
    expect(fs.existsSync(assetPath(a))).toBe(true);
  });

  it("protects a parents image take linked by projectFile", async () => {
    const rel = "story/art/scene-01/candidates/image.png";
    const a = await asset({ meta: { projectFile: rel } });
    const file = path.join(parents, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "fixture");
    expect(assetReferences(a.id)).toContainEqual({ kind: "parents", id: rel, label: a.title });
  });

  it("does not treat a longer string containing an id as a reference", async () => {
    const a = await asset();
    write("edits", "ref-text.json", { current: { title: `Discussion of ${a.id}`, tracks: [] } });
    expect(assetReferences(a.id)).toEqual([]);
  });
});
