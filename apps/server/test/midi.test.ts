import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMidiRoutes } from "../src/midi.ts";
import { originGuard } from "../src/origin-guard.ts";
import { Hono } from "hono";
let directory: string, app: Hono;
beforeEach(async () => { directory = await mkdtemp(path.join(os.tmpdir(), "midi-routes-")); app = new Hono(); app.use("/api/*", originGuard({ tokenSet: false })); app.route("/api/midi", createMidiRoutes(directory)); });
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });
const request = (body: unknown) => app.request("http://127.0.0.1:5174/api/midi", { method: "POST", headers: { "Content-Type": "application/json", Host: "127.0.0.1:5174" }, body: JSON.stringify(body) });
const setup = { devices: [{ name: "Slider box", displayName: "Sliders", role: "controls" }], controls: [{ id: "c", device: "*", channel: 0, cc: 74 }], links: [{ id: "l", control: "c", target: { kind: "strip", owner: "lead", param: "volDb" } }] };
describe("global MIDI routes", () => {
  it("GET reads defaults without creating a file and POST persists validated rows", async () => {
    expect(await (await app.request("http://127.0.0.1:5174/api/midi", { headers: { Host: "127.0.0.1:5174" } })).json()).toEqual({ devices: [], controls: [], links: [] });
    await expect(readFile(path.join(directory, "midi.json"))).rejects.toThrow();
    expect((await request(setup)).status).toBe(200);
    const saved = await (await app.request("http://127.0.0.1:5174/api/midi", { headers: { Host: "127.0.0.1:5174" } })).json();
    expect(saved).toMatchObject({ devices: setup.devices, controls: [{ encoder: "absolute", value: 0 }], links: [{ pickup: true }] });
    expect(JSON.parse(await readFile(path.join(directory, "midi.json"), "utf8"))).toEqual(saved);
  });
  it("rejects malformed roles, CC, targets, duplicate ids and missing controls without overwriting", async () => {
    await request(setup); const before = await readFile(path.join(directory, "midi.json"), "utf8");
    for (const invalid of [{ devices: [{ name: "Box", displayName: "Box", role: "drums" }] }, { controls: [{ id: "c", channel: 20, cc: 128 }] }, { links: [{ id: "l", control: "missing", target: { kind: "control", ref: "slider" } }] }, { ...setup, controls: [...setup.controls, ...setup.controls] }, { ...setup, links: [{ ...setup.links[0], target: { kind: "tempo" } }] }]) expect((await request(invalid)).status).toBe(400);
    expect(await readFile(path.join(directory, "midi.json"), "utf8")).toBe(before);
  });
  it("keeps GET and POST behind the origin guard", async () => {
    for (const method of ["GET", "POST"]) expect((await app.request("http://127.0.0.1:5174/api/midi", { method, headers: { Host: "127.0.0.1:5174", Origin: "https://foreign.example" }, ...(method === "POST" ? { body: "{}" } : {}) })).status).toBe(403);
  });
});
