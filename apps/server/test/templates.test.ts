// The template routes, through the sub-app's .request() on the throwaway data folder vitest sets.
import { Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { templateProblems, templateRoutes } from "../src/templates.ts";

const send = (p: string, method: string, body?: unknown) => templateRoutes.request(p, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const song = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 2, id: "sketch", title: "T", created: "t", updated: "t",
  channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "kick", version: "0.2.0" }, state: { params: {}, data: {} } }] } }],
  patterns: [{ id: "p1", kind: "midi", name: "P", lengthBeats: 4, notes: {} }],
  lanes: [{ id: "L1", channel: "kick", blocks: [{ id: "b1", pattern: "p1", start: 0, length: 4 }] }],
  sections: [{ id: "s1", name: "Intro", role: "intro", start: 0, length: 8 }],
  ...over,
});
const note = { id: "n1", pitch: 36, start: 0, duration: 0.25, velocity: 0.8, slide: false };

describe("the template routes", () => {
  it("saves a template, lists it with its song, and deletes it", async () => {
    const saved = await send("/", "POST", { name: "My kick", song: song() });
    expect(saved.status).toBe(201);
    const { template } = await saved.json() as { template: { id: string; name: string } };
    expect(template.id).toMatch(/^user-my-kick-/);
    const list = await (await templateRoutes.request("/")).json() as { templates: { id: string; song: Song }[] };
    const mine = list.templates.find((t) => t.id === template.id)!;
    expect(mine.song.sections.map((s) => s.name)).toEqual(["Intro"]);
    expect((await send(`/${template.id}`, "DELETE")).status).toBe(200);
    expect((await send(`/${template.id}`, "DELETE")).status).toBe(404);
  });
  it("refuses notes, audio patterns, recordings and asset references", async () => {
    const asset = { id: "a1", provider: "freesound" };
    expect((await send("/", "POST", { name: "x", song: song({ patterns: [{ id: "p1", kind: "midi", name: "P", lengthBeats: 4, notes: { kick: [note] } }] }) })).status).toBe(400);
    expect((await send("/", "POST", { name: "x", song: song({ channels: [{ id: "a", name: "A", kind: "audio" }], patterns: [{ id: "p1", kind: "audio", name: "P", lengthBeats: 4, asset, channel: "a" }] }) })).status).toBe(400);
    expect((await send("/", "POST", { name: "x", song: song({ takes: [{ id: "t", kind: "audio", clockOrigin: { beat: 0, epoch: 0 }, created: "t" }] }) })).status).toBe(400);
    const sampled = song({ channels: [{ id: "k", name: "K", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "samplesynth", version: "0.1.0" }, state: { params: {}, data: { sample: asset } } }] } }], lanes: [] });
    const res = await send("/", "POST", { name: "x", song: sampled });
    expect(res.status).toBe(400);
    expect((await res.json() as { error: string }).error).toContain("audio files");
    expect(templateProblems(Song.parse(song()))).toEqual([]);
  });
  it("refuses a missing name, a bad body, a bad song and a bad id", async () => {
    expect((await send("/", "POST", { name: " ", song: song() })).status).toBe(400);
    expect((await templateRoutes.request("/", { method: "POST", body: "nope" })).status).toBe(400);
    expect((await send("/", "POST", { name: "x", song: { nope: 1 } })).status).toBe(400);
    expect((await send("/..%2Fsecret", "DELETE")).status).toBe(400);
  });
});
