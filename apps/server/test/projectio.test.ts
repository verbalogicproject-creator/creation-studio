vi.hoisted(async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "studio-dk2-test-"));
});
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { addAsset, assetPath, dataDir } from "@creation-studio/core";
import { buildProject, encodeWav, Workspace, mediaOf, type Song } from "@creation-studio/synth";
import { createSong, getSong, openProjectBytes, projectForSong, saveVersion, writeAtomic, writeSongRevision } from "@creation-studio/synth/node";
import { songRoutes } from "../src/synth.ts";
const post = (url: string, body: unknown) => songRoutes.request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const run = promisify(execFile);

describe("project persistence", () => {
  it("round-trips original sample bytes through cspz into a fresh library and relinks by checksum", async () => {
    const bytes = Buffer.from(encodeWav([new Float32Array(4800).map((_, i) => 0.1 * Math.sin(i / 10))], 48000));
    const asset = await addAsset({ source: "upload", model: "upload", kind: "derived", title: "Project tone", prompt: "", audio: bytes, ext: "wav", mime: "audio/wav", licence: "yours" });
    const base = createSong("Portable tone");
    const song = { ...base, channels: [{ id: "tone", name: "Tone", kind: "audio" }], patterns: [{ id: "p", kind: "audio", name: "Tone", lengthBeats: 1, asset: { id: asset.id }, channel: "tone" }] };
    // Parse through the file path to fill schema defaults.
    const withTone = (await import("@creation-studio/synth")).Song.parse(song);
    writeSongRevision(withTone, "tone");
    const archive = await projectForSong(base.id, { collect: true });
    expect(archive.project.media[0]?.ref?.licence).toBe("yours");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "fresh-project-")), file = path.join(root, "tone.cspz");
    fs.writeFileSync(file, archive.bytes);
    const script = `import fs from "node:fs"; import { openProjectFile, projectForSong } from "@creation-studio/synth/node"; import { assetPath,getAsset } from "@creation-studio/core"; import { mediaOf } from "@creation-studio/synth"; const result=await openProjectFile(process.argv[1]); const id=mediaOf(result.song)[0].id; const again=await projectForSong(result.song.id,{collect:true}); console.log(JSON.stringify({id,missing:result.missing,bytes:fs.readFileSync(assetPath(getAsset(id))).toString("base64"),media:again.project.media}));`;
    const output = path.join(root, "result.json");
    const workerScript = script.replace("console.log(JSON.stringify", "fs.writeFileSync(process.argv[2],JSON.stringify");
    await run(process.execPath, ["--import", "tsx", "--input-type=module", "-e", workerScript, file, output], { env: { ...process.env, STUDIO_DATA: path.join(root, "data"), STUDIO_DAILY_USD: "0" } });
    const result = JSON.parse(fs.readFileSync(output, "utf8"));
    expect(result.missing).toEqual([]); expect(result.id).not.toBe(asset.id); expect(Buffer.from(result.bytes, "base64")).toEqual(fs.readFileSync(assetPath(asset)));
    expect(result.media[0].sha256).toBe(archive.project.media[0]?.sha256);
  });
  it("carries user Sounds, presets, kits and workspace through import and another save", async () => {
    const asset = await addAsset({ source: "upload", model: "upload", kind: "derived", title: "Carried tone", prompt: "", audio: Buffer.from(encodeWav([new Float32Array(480)], 48000)), ext: "wav", mime: "audio/wav" });
    const suffix = asset.id, song = createSong("Carried documents");
    const data = { sample: { id: asset.id } }, module = { id: "samplesynth", version: "0.1.0" };
    writeAtomic(path.join(dataDir, "sounds", module.id, `${suffix}.json`), { id: suffix, name: "Carried Sound", module, data, created: "t", origin: "user" });
    writeAtomic(path.join(dataDir, "presets", module.id, `${suffix}.json`), { id: suffix, name: "Carried preset", module, data, created: "t", origin: "user" });
    writeAtomic(path.join(dataDir, "kits", suffix, "kit.json"), { id: suffix, name: "Carried kit", pads: [{ pad: 1, name: "Tone", asset: { id: asset.id } }] });
    const workspace = Workspace.parse({ windows: [{ id: "w1", type: "playlist", x: 10, y: 20, w: 800, h: 400 }] });
    const packed = await projectForSong(song.id, { collect: true, includeUser: true, workspace });
    expect(packed.project.sounds.some((s) => s.name === "Carried Sound")).toBe(true);
    const imported = await openProjectBytes(packed.bytes, true);
    expect(imported.missing).toEqual([]);
    const again = await projectForSong(imported.song.id);
    expect(again.project.workspace).toEqual(workspace); expect(again.project.sounds.some((s) => s.name === "Carried Sound")).toBe(true);
    expect(again.project.presets.some((s) => s.name === "Carried preset")).toBe(true); expect(again.project.kits.some((s) => s.name === "Carried kit")).toBe(true);
    const copies = fs.readdirSync(path.join(dataDir, "kits")).filter((id) => id.startsWith("import-"));
    expect(copies.some((id) => JSON.parse(fs.readFileSync(path.join(dataDir, "kits", id, "kit.json"), "utf8")).name === "Carried kit")).toBe(true);
  });
  it("keeps missing csp references and reports them", async () => {
    const song = createSong("Missing project");
    const withMissing = (await import("@creation-studio/synth")).Song.parse({ ...song, channels: [{ id: "a", kind: "audio", name: "Audio" }], patterns: [{ id: "p", kind: "audio", name: "Audio", lengthBeats: 1, channel: "a", asset: { id: "missing-sample" } }] });
    const project = buildProject({ song: withMissing, media: [{ id: "missing-sample", source: "library", name: "Missing" }] });
    const response = await songRoutes.request("/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(project) });
    expect(response.status).toBe(201); const result = await response.json() as { song: Song; missing: string[] };
    expect(result.missing).toEqual(["missing-sample"]); expect(mediaOf(result.song)[0]?.id).toBe("missing-sample");
  });
  it("saves a named version and restores as new without changing the original", async () => {
    const song = createSong("Original version"); saveVersion(song, "First");
    writeSongRevision({ ...song, revision: 1, title: "Latest" }, "Latest");
    expect((await post(`/${song.id}/versions`, { label: "Named checkpoint" })).status).toBe(201);
    const response = await post(`/${song.id}/versions/0/restore`, { asNew: true });
    expect(response.status).toBe(200); const result = await response.json() as { song: Song };
    expect(result.song.id).not.toBe(song.id); expect(result.song.title).toContain("Original version"); expect(getSong(song.id)).toMatchObject({ revision: 1, title: "Latest" });
  });
  it("refuses damaged archives and unsafe zip names in words", async () => {
    await expect(openProjectBytes(new Uint8Array([1, 2, 3]), true)).rejects.toThrow("readable project archive");
    const archive = zipSync({ "project.json": new TextEncoder().encode("{}"), "../bad.wav": new Uint8Array([1]) });
    const response = await songRoutes.request("/import", { method: "POST", headers: { "content-type": "application/zip" }, body: archive });
    expect(response.status).toBe(422); expect((await response.json() as { error: string }).error).toContain("files a project never has");
  });
  it("refuses relinking to a missing asset without changing the song", async () => {
    const song = createSong("Relink check");
    expect((await post(`/${song.id}/relink`, { from: "missing", to: "not-present" })).status).toBe(422); expect(getSong(song.id).revision).toBe(0);
  });
});
