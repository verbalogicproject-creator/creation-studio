import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSurface, serialiseSurface } from "./surface.ts";
import { sagIds } from "./ids.ts";
import { findControls } from "./find.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { addressKey, allNodes } from "@creation-studio/synth";

describe("desk SAG declaration", () => {
  it("drift gates the committed surface (UPDATE_SAG_SURFACE=1 regenerates deliberately)", () => {
    const file = new URL("../../../public/sag-surface.json", import.meta.url);
    const bytes = serialiseSurface();
    if (process.env.UPDATE_SAG_SURFACE === "1") writeFileSync(file, bytes);
    expect(readFileSync(file, "utf8")).toBe(bytes);
    const surface = buildSurface();
    expect(surface.modules.every((m) => m.parameters.every((p) => p.idPattern.endsWith(`#${p.name}`)))).toBe(true);
    expect(bytes).not.toMatch(/timestamp|generatedAt/);
  });
  it("mints stable meanings including slashes in parameter names", () => {
    expect(sagIds.parameter("channel:bass/instrument/inst", "cutoff")).toBe("p:channel:bass/instrument/inst#cutoff");
    expect(sagIds.parameter("channel:drums/instrument/inst", "pad1/tune")).toBe("p:channel:drums/instrument/inst#pad1/tune");
    expect(sagIds.strip("channel:bass", "pan")).toBe("s:channel:bass/pan");
    expect(sagIds.window("plugin", "channel:bass/instrument/inst")).toBe("w:plugin:channel:bass/instrument/inst");
    expect(sagIds.command("transport.play")).toBe("c:transport.play");
    expect(sagIds.browser("sounds", "warm")).toBe("b:sounds:warm");
    expect(sagIds.source("source:macro:bass:m1")).toBe("src:source:macro:bass:m1");
  });
  it("ranks play and bass cutoff, respects renamed tracks and returns no partial guess", () => {
    const surface = buildSurface(), song = psyTemplate();
    const bass = [...allNodes(song)].find((n) => n.node.module.id === "psybass")!;
    expect(findControls(surface, song, "play").matches[0]!.id).toBe("c:transport.play");
    expect(findControls(surface, song, "bass cutoff").matches[0]!.id).toBe(sagIds.parameter(addressKey(bass.address), "cutoff"));
    const track = song.channels.find((c) => c.id === (bass.address.owner as { id: string }).id)!;
    track.name = "Rolling thunder";
    expect(findControls(surface, song, "rolling thunder cutoff").matches[0]!.id).toBe(sagIds.parameter(addressKey(bass.address), "cutoff"));
    expect(findControls(surface, song, "unknown cutoff")).toEqual({ ambiguous: false, candidates: [], matches: [] });
  });
});

it("geometry fixtures cover the catalogue and remove only their own nodes through envelopes", async () => {
  const { geometryFixture } = await import("./geometry-fixtures.ts");
  const { createSynthStore } = await import("../../pages/Synth/store.ts");
  const { specOf } = await import("../catalog.ts");
  for (const module of buildSurface().modules) {
    const song = psyTemplate(); song.title = "Browser checks";
    const store = createSynthStore(song), baseline = JSON.stringify(store.getState().song.channels);
    const fixture = geometryFixture(song, { ...module, version: specOf(module.id)!.version });
    expect(store.getState().edit("fixture", fixture.commands), module.id).toBe(true);
    expect([...allNodes(store.getState().song)].some((n) => addressKey(n.address) === addressKey(fixture.address)), module.id).toBe(true);
    expect(store.getState().edit("cleanup", fixture.cleanup), module.id).toBe(true);
    expect(JSON.stringify(store.getState().song.channels), module.id).toBe(baseline);
  }
});

it("rejects undeclared geometry identities and keeps exact parameter/module joins", async () => {
  const { knownIdentity } = await import("./known.ts");
  const surface = buildSurface(), instances = [{ address: "channel:bass/instrument/inst", module: "psybass" }];
  expect(knownIdentity(surface, "p:channel:bass/instrument/inst#cutoff", instances)).toBe(true);
  expect(knownIdentity(surface, "p:channel:bass/instrument/inst#b8_freq", instances)).toBe(false);
  expect(knownIdentity(surface, "p:channel:missing/instrument/inst#cutoff", instances)).toBe(false);
  expect(knownIdentity(surface, "c:transport.play", instances)).toBe(true);
  expect(knownIdentity(surface, "c:confidently-invented", instances)).toBe(false);
  expect(knownIdentity(surface, "b:invented:item", instances)).toBe(false);
  expect(knownIdentity(surface, "src:source:unknown:bass:x", instances)).toBe(false);
  expect(knownIdentity(surface, "c:face.note:channel:bass/instrument/inst#999", instances)).toBe(false);
});

it("finds mixer values and macro sources before their windows are drawn", () => {
  const surface = buildSurface(), song = psyTemplate();
  expect(findControls(surface, song, "bass pan").matches[0]!.id).toBe("s:channel:bass/pan");
  expect(findControls(surface, song, "bass macro 1 source").matches[0]!.id).toBe("src:source:macro:bass:m1");
});

it("gives named track level words mixer precedence and keeps equal best scores ambiguous", async () => {
  const surface = buildSurface(), song = psyTemplate();
  for (const word of ["level", "volume", "fader", "pan", "mute", "solo"]) {
    const result = findControls(surface, song, `bass ${word}`);
    expect(result.ambiguous, word).toBe(false);
    expect(result.candidates[0]!.id).toBe(`s:channel:bass/${["level", "volume", "fader"].includes(word) ? "volDb" : word}`);
  }
  // Internal Psy Bass level remains addressable when the module is specified.
  expect(findControls(surface, song, "bass psybass level").matches[0]!.id).toBe("p:channel:bass/instrument/inst#level");
  for (const query of ["shared cutoff", "shared resonance"]) {
    const extra = ["p:z#test", "p:a#test"].map((id) => ({ id, name: "Other control", words: [query] }));
    const result = findControls(surface, song, query, extra);
    expect(result.ambiguous).toBe(true);
    expect(result.candidates.map((c) => c.id).sort()).toEqual(["p:a#test", "p:z#test"]);
  }
  song.channels.find((c) => c.id === "kick")!.name = "Bass";
  const result = findControls(surface, song, "bass level");
  expect(result.ambiguous).toBe(true);
  expect(result.candidates.map((c) => c.id).sort()).toEqual(["s:channel:bass/volDb", "s:channel:kick/volDb"]);
});
