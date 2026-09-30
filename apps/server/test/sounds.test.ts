// The factory Sounds (files and index) and the Sound routes, through the sub-app's .request() on the throwaway data folder vitest sets.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Sound } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { soundRoutes } from "../src/sounds.ts";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/public/sounds");
const get = (p = "/") => soundRoutes.request(p);
const send = (p: string, method: string, body?: unknown) => soundRoutes.request(p, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const mine = (over: Record<string, unknown> = {}) => ({ name: "My bass", module: { id: "psybass", version: "0.3.0" }, params: { cutoff: 222, sync: 1 }, tags: ["mine"], ...over });
const sounds = async (q = "") => ((await (await get(`/${q}`)).json()) as { sounds: Sound[] }).sounds;

describe("the factory Sounds", () => {
  const files = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => fs.readdirSync(path.join(dir, d.name)).map((f) => `${d.name}/${f}`));
  const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")) as { sounds: { id: string; name: string; module: string; file: string; tags: string[] }[] };
  it("every file is a valid Sound, made by the factory, in the folder of its module, named like its file", () => {
    expect(files.length).toBeGreaterThanOrEqual(12);
    for (const f of files) {
      const s = Sound.parse(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
      expect(s.origin).toBe("factory");
      expect(f).toBe(`${s.module.id}/${s.id}.json`);
      expect(s.tags.length).toBeGreaterThan(0);
      expect(s.description).toBeTruthy();
    }
  });
  it("the index lists exactly the files, with the names and tags they carry", () => {
    expect(index.sounds.map((e) => e.file).sort()).toEqual([...files].sort());
    for (const e of index.sounds) {
      const s = Sound.parse(JSON.parse(fs.readFileSync(path.join(dir, e.file), "utf8")));
      expect([e.id, e.name, e.module, e.tags]).toEqual([s.id, s.name, s.module.id, s.tags]);
    }
  });
  it("the bass has Punchy, Rolling and Round in a link and a filter-env variant, with the a4 values, and v2 free; the others are there", () => {
    const by = (id: string) => Sound.parse(JSON.parse(fs.readFileSync(path.join(dir, index.sounds.find((e) => e.id === id)!.file), "utf8")));
    for (const k of ["punchy", "rolling", "round"]) {
      const link = by(`bass-${k}-link`), fenv = by(`bass-${k}-filter`);
      expect(link.params).toMatchObject({ sync: 1, attack: 0.001, hold: 0.025, reso: 0.4, env_link: 1 });
      expect(fenv.params).toMatchObject({ sync: 1, attack: 0.001, hold: 0.025, reso: 0.4, env_link: 0 });
      expect(fenv.params.fenv_hold).toBe(0.02);
      expect(fenv.params.filter_decay).toBeGreaterThan(0);
      expect(link.params.cutoff).toBe(fenv.params.cutoff);
    }
    expect(by("bass-punchy-link").params).toMatchObject({ sync_decay: 0.25, sync_release: 0.1, sustain: 0.1, cutoff: 200, env_amount: 3200 });
    expect(by("bass-rolling-link").params).toMatchObject({ sync_decay: 0.5, sync_release: 0.25, sustain: 0.35, cutoff: 250, env_amount: 2200 });
    expect(by("bass-round-filter").params).toMatchObject({ sync_decay: 0.7, sync_release: 0.3, sustain: 0.65, cutoff: 300, env_amount: 1300, filter_decay: 0.2 });
    expect(by("bass-v2-free").params).toEqual({ sync: 0 });
    expect(by("kick-long").params).toEqual({ decay: 0.32, hold: 0.03 });
    expect(by("kick-tight").params).toEqual({});
    const pads = by("drums-psy-starter");
    expect((pads.data as { pads: unknown[] }).pads).toHaveLength(8);
    expect(pads.params).toEqual({ "pad3/choke": 1, "pad4/choke": 1 });
    expect(pads.licence).toBe("LicenseRef-Creation-Studio-Original");
    expect(by("keys-zap").data).toMatchObject({ sample: { id: "kit:psy-starter/zap" }, root: 60 });
    expect(by("keys-zap").params).toEqual({ sync: 1, sustain: 0.3 });
    expect(by("keys-rim").data).toMatchObject({ sample: { id: "kit:psy-starter/rim" } });
    expect(by("keys-rim").licence).toBeTruthy();
  });
  it("the sample in a Sound is in the kit", () => {
    for (const f of files) {
      const s = Sound.parse(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
      const ids = [(s.data as { sample?: { id: string } } | undefined)?.sample?.id, ...(((s.data as { pads?: { asset: { id: string } }[] } | undefined)?.pads ?? []).map((p) => p.asset.id))].filter((x): x is string => x !== undefined);
      for (const id of ids) expect(fs.existsSync(path.resolve(dir, "../kits", id.replace("kit:", "") + ".wav"))).toBe(true);
    }
  });
});

describe("the Sound routes", () => {
  it("lists the factory Sounds, all of them or of one module", async () => {
    const all = await sounds();
    expect(all.filter((s) => s.origin === "factory").length).toBeGreaterThanOrEqual(12);
    const bass = await sounds("?module=psybass");
    expect(bass.every((s) => s.module.id === "psybass")).toBe(true);
    expect(bass.map((s) => s.name)).toContain("Rolling (link)");
    expect((await get("/?module=..%2Fx")).status).toBe(400);
  });
  it("saves a user Sound with an id the server makes and origin user, lists it in every song's list, and keeps it in the data folder", async () => {
    const res = await send("/", "POST", mine({ id: "chosen-by-client", origin: "factory" }));
    expect(res.status).toBe(201);
    const { sound } = (await res.json()) as { sound: Sound };
    expect(sound.origin).toBe("user");
    expect(sound.id).not.toBe("chosen-by-client");
    expect(sound.id).toMatch(/^user-my-bass-[0-9a-f]{6}$/);
    expect(sound.created).toMatch(/^\d{4}-/);
    const listed = await sounds("?module=psybass");
    expect(listed.find((s) => s.id === sound.id)).toMatchObject({ name: "My bass", origin: "user", params: { cutoff: 222 } });
    expect((await sounds("?module=kick")).some((s) => s.id === sound.id)).toBe(false);
    expect(listed.findIndex((s) => s.origin === "factory")).toBeLessThan(listed.findIndex((s) => s.id === sound.id));
  });
  it("refuses a Sound that does not fit the schema, or a module id that could climb out of the folder", async () => {
    expect((await send("/", "POST", mine({ params: { cutoff: "loud" } }))).status).toBe(400);
    expect((await send("/", "POST", { module: { id: "psybass", version: "1" } })).status).toBe(400);
    expect((await send("/", "POST", mine({ module: { id: "../../x", version: "1" } }))).status).toBe(400);
    expect((await send("/", "POST", mine({ name: "  " }))).status).toBe(400);
  });
  it("renames and re-tags a user Sound, and refuses to change or delete a factory one", async () => {
    const { sound } = (await (await send("/", "POST", mine())).json()) as { sound: Sound };
    const put = await send(`/${sound.id}`, "PUT", { name: "Renamed", tags: ["psy", "wobble"] });
    expect(put.status).toBe(200);
    expect((await sounds("?module=psybass")).find((s) => s.id === sound.id)).toMatchObject({ name: "Renamed", tags: ["psy", "wobble"], params: { cutoff: 222 } });
    expect((await send("/bass-rolling-link", "PUT", { name: "x" })).status).toBe(403);
    expect((await send("/bass-rolling-link", "DELETE")).status).toBe(403);
    expect((await send("/nope", "PUT", { name: "x" })).status).toBe(404);
    expect((await send(`/${sound.id}`, "PUT", { tags: "x" })).status).toBe(400);
  });
  it("deletes a user Sound, then it is gone and deleting again is a 404", async () => {
    const { sound } = (await (await send("/", "POST", mine())).json()) as { sound: Sound };
    expect((await send(`/${sound.id}`, "DELETE")).status).toBe(200);
    expect((await sounds()).some((s) => s.id === sound.id)).toBe(false);
    expect((await send(`/${sound.id}`, "DELETE")).status).toBe(404);
    expect((await send("/..%2F..%2Fetc", "DELETE")).status).toBeGreaterThanOrEqual(400);
  });
});
