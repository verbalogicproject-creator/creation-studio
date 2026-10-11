import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addAsset, assetPath, dataDir, deleteAsset, getAsset, type Asset } from "@creation-studio/core";
import { app } from "../src/app.ts";

const THIS_DEVICE = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
const remove = (id: string) => app.request(`/api/assets/${id}`, { method: "DELETE", headers: { host: "127.0.0.1:5174" } }, THIS_DEVICE);
const files: string[] = [];
let a: Asset;
beforeEach(async () => {
  vi.stubEnv("STUDIO_PARENTS_DIR", path.join(dataDir, "absent-parents-route-fixture"));
  a = await addAsset({ source: "upload", model: "test", kind: "image", title: "Route fixture", prompt: "", audio: Buffer.from("fixture"), ext: "png", mime: "image/png" });
});
afterEach(() => {
  for (const file of files.splice(0)) fs.rmSync(file, { force: true });
  deleteAsset(a.id);
  vi.unstubAllEnvs();
});
function write(folder: string, name: string, doc: unknown) {
  const file = path.join(dataDir, folder, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc));
  files.push(file);
}

describe("DELETE /api/assets/:id", () => {
  it.each([
    ["song", "songs", "route-song.json", "route-song", "Song", (id: string) => ({ id: "route-song", title: "Song", channels: [], patterns: [{ kind: "audio", asset: { id } }] })],
    ["version", "songs", "route-song.versions/00000002.json", "route-song/00000002", "Song · Saved", (id: string) => ({ label: "Saved", song: { id: "route-song", title: "Song", channels: [], patterns: [{ kind: "audio", asset: { id } }] } })],
    ["sound", "sounds", "samplesynth/route-sound.json", "route-sound", "Sound", (id: string) => ({ id: "route-sound", name: "Sound", data: { sample: { id } } })],
    ["kit", "kits", "route-kit/kit.json", "route-kit", "Kit", (id: string) => ({ id: "route-kit", name: "Kit", pads: [{ asset: { id } }] })],
    ["edit", "edits", "route-edit.json", "route-edit", "Edit", (id: string) => ({ current: { id: "route-edit", title: "Edit", tracks: [{ clips: [{ sourceId: id }] }] } })],
  ] as const)("returns exactly the 409 contract for a %s", async (kind, folder, file, id, label, doc) => {
    write(folder, file, doc(a.id));
    const response = await remove(a.id);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "in_use", refs: [{ kind, id, label }] });
    expect(getAsset(a.id)).not.toBeNull();
    expect(fs.existsSync(assetPath(a))).toBe(true);
  });

  it("deletes an unused asset with 200 when parents is absent", async () => {
    const response = await remove(a.id);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(getAsset(a.id)).toBeNull();
    expect(fs.existsSync(path.dirname(assetPath(a)))).toBe(false);
  });
});
