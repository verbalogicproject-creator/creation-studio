import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { dataDir } from "@creation-studio/core";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";
import { moduleInfo } from "../src/node/agent.ts";
import { buildCopilotContext, propose } from "../src/node/copilot.ts";
import { STRIP_PARAMS } from "../src/node/surface/strip.ts";
import { extractSurfaceGraph } from "../src/node/surface/extract.ts";
import { overlay } from "../src/node/surface/overlay.ts";
import { plainWords } from "../src/node/surface/retrieve.ts";

const withLfo = () => {
  const song = psyTemplate(() => "fixture");
  song.channels.find((c) => c.id === "bass")!.instrument!.nodes.push({ id: "lfo1", module: { id: "lfo", version: moduleInfo("lfo").version }, state: { params: {}, data: {} } } as never);
  return song;
};
const cableTo = (target: Record<string, unknown>, min: number, max: number) => ({ op: "add", coll: "connections", item: { id: "c1", source: { kind: "modulator", channel: "bass", ref: "lfo1" }, target, min, max } });

describe("mixer strip parameters in the graph", () => {
  it("match the desk mixer's specs", () => {
    const read = (file: string) => fs.readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8");
    const mixer = read("apps/web/src/desk/windows/mixer.tsx"), params = read("apps/web/src/pages/Synth/params.ts");
    const vol = /VOLUME_DB: ParamSpec = \{ min: (-?\d+), max: (-?\d+),.*default: (-?\d+)/.exec(params)!;
    const pan = /const PAN: ParamSpec = \{ min: (-?\d+), max: (-?\d+), default: (-?\d+)/.exec(mixer)!;
    const send = /const SEND: ParamSpec = \{ \.\.\.VOLUME_DB, max: (-?\d+), default: (-?\d+)/.exec(mixer)!;
    const by = Object.fromEntries(STRIP_PARAMS.map((p) => [p.name, p]));
    expect([by.volDb!.min, by.volDb!.max, by.volDb!.default]).toEqual(vol.slice(1).map(Number));
    expect([by.pan!.min, by.pan!.max, by.pan!.default]).toEqual(pan.slice(1).map(Number));
    expect([by.sendLevel!.min, by.sendLevel!.max, by.sendLevel!.default]).toEqual([Number(vol[1]), Number(send[1]), Number(send[2])]);
  });
  it("gives every track its strip instance and one send level per send", () => {
    const graph = extractSurfaceGraph(), song = psyTemplate(() => "fixture"), live = overlay(graph, song);
    for (const id of ["param::strip#volDb", "param::strip#pan", "param::strip#sendLevel"]) expect(live.nodes.some((n) => n.id === id)).toBe(true);
    expect(live.nodes.some((n) => n.id === "param::p:strip:channel:bass#volDb" && n.extra.instance === true)).toBe(true);
    expect(live.nodes.some((n) => n.id === "param::p:strip:master#pan")).toBe(true);
    expect(live.nodes.some((n) => n.id.startsWith("param::p:strip:master#sendLevel"))).toBe(false);
    const sends = song.channels[0]!.sends;
    for (const s of sends) expect(live.nodes.some((n) => n.id === `param::p:strip:channel:${song.channels[0]!.id}#sendLevel/${s.bus}`)).toBe(true);
  });
  it("grounds a strip-level cable when the request names the track", async () => {
    const song = withLfo(), request = "cable lfo1 on Bass to the Bass volume";
    const context = buildCopilotContext(song, request);
    if (!("text" in context)) throw new Error("Fixture must ground");
    expect(context.receipt.packedIds).toEqual(expect.arrayContaining(["param::strip#volDb", "module::strip"]));
    const commands = [cableTo({ kind: "strip", owner: "bass", param: "volDb" }, -12, 0)];
    const chat = vi.fn(async () => ({ content: JSON.stringify({ commands, explanation: "Duck Bass volume." }) }));
    const result = await propose(song, request, chat);
    expect(result).not.toHaveProperty("kind");
    expect(result).toMatchObject({ cites: { 0: expect.arrayContaining(["param::strip#volDb", "track::channel:bass", "op::add"]) } });
    expect(chat).toHaveBeenCalledOnce();
  });
  it("grounds a pan cable", async () => {
    const chat = vi.fn(async () => ({ content: JSON.stringify({ commands: [cableTo({ kind: "strip", owner: "bass", param: "pan" }, -1, 1)], explanation: "Pan Bass." }) }));
    const result = await propose(withLfo(), "cable lfo1 on Bass to the Bass pan", chat);
    expect(result).toMatchObject({ cites: { 0: expect.arrayContaining(["param::strip#pan"]) } });
    expect(result).not.toHaveProperty("kind");
  });
});

describe("saved presets", () => {
  // The throwaway data folder is shared by every test file in the run: leave no preset behind.
  afterAll(() => fs.rmSync(path.join(dataDir, "presets", "comp", "tight-duck.json"), { force: true }));
  it("apply grounded: identities only, never data", async () => {
    const song = psyTemplate(() => "fixture"), module = moduleInfo("comp");
    const param = module.params.find((p) => p.caps.editable)!;
    const dir = path.join(dataDir, "presets", "comp");
    fs.mkdirSync(dir, { recursive: true });
    const preset = { schemaVersion: 1, id: "tight-duck", name: "Tight Duck", module: { id: "comp", version: module.version }, params: { [param.name]: param.default }, tags: [], origin: "user", created: "2026-10-12T00:00:00Z" };
    fs.writeFileSync(path.join(dir, "tight-duck.json"), JSON.stringify(preset));
    const request = "apply my preset Tight Duck to the Bass comp";
    const context = buildCopilotContext(song, request);
    if (!("text" in context)) throw new Error("Fixture must ground");
    expect(context.receipt.packedIds).toContain("preset::comp/tight-duck");
    expect(context.text).toContain("Tight Duck");
    expect(context.text.split("\n").find((l) => l.startsWith("Presets of comp:"))).toMatch(/^Presets of comp: \[\{"id":"tight-duck","name":"Tight Duck"\}(,\{"id":"[^"]+","name":"[^"]+"\})*\]$/);
    const command = { op: "apply_preset", address: { owner: { kind: "channel", id: "bass" }, patch: "inserts", node: "comp" }, preset };
    const chat = vi.fn(async () => ({ content: JSON.stringify({ commands: [command], explanation: "Apply Tight Duck." }) }));
    const result = await propose(song, request, chat);
    expect(result).not.toHaveProperty("kind");
    expect(result).toMatchObject({ cites: { 0: expect.arrayContaining(["preset::comp/tight-duck"]) } });
  });
  it("an invented preset stays unresolved", async () => {
    const song = psyTemplate(() => "fixture"), module = moduleInfo("comp");
    const preset = { schemaVersion: 1, id: "nope", name: "Nope", module: { id: "comp", version: module.version }, params: {}, tags: [], origin: "user", created: "2026-10-12T00:00:00Z" };
    const command = { op: "apply_preset", address: { owner: { kind: "channel", id: "bass" }, patch: "inserts", node: "comp" }, preset };
    const chat = vi.fn(async () => ({ content: JSON.stringify({ commands: [command], explanation: "Apply." }) }));
    expect(await propose(song, "apply a preset to the Bass comp", chat)).toMatchObject({ kind: "withheld", unresolved: ["preset::comp/nope"] });
  });
});

describe("clarify candidates", () => {
  const names = (song: ReturnType<typeof withLfo>, request: string, context?: Parameters<typeof buildCopilotContext>[2]) => {
    const r = buildCopilotContext(song, request, context);
    if (!("kind" in r)) throw new Error("Expected a clarification");
    return r.candidates.map((c) => c.name);
  };
  it("offers a modulator rate first for the wobble request, in plain words", () => {
    const list = names(withLfo(), "make the wobble faster");
    expect(list[0]).toBe("LFO Rate on Bass");
  });
  it("never repeats a word twice in a row and is deterministic", () => {
    const song = psyTemplate(() => "fixture");
    for (const request of ["make the wobble faster", "do the thing", "make it better please"]) {
      const list = names(song, request);
      expect(list.length).toBeGreaterThan(0);
      for (const name of list) expect(name.toLowerCase().split(" ").some((w, i, all) => i > 0 && w === all[i - 1])).toBe(false);
      expect(names(song, request)).toEqual(list);
    }
    expect(plainWords("Delay Delay feedback")).toBe("Delay feedback");
  });
  it("prefers what the user is looking at, and never offers a read-only or host-owned parameter", () => {
    const song = withLfo();
    const list = names(song, "make the wobble faster", { focusedWindow: "w:plugin:channel:bass/inserts/comp" });
    expect(list[0]).toMatch(/^Comp /);
    const info = moduleInfo("psybass");
    for (const n of names(psyTemplate(() => "fixture"), "make it slower")) for (const p of info.params.filter((p) => !p.caps.editable)) expect(n.toLowerCase()).not.toContain(p.name.toLowerCase());
  });
});
