import { describe, expect, it } from "vitest";
import { canonicalDump, integrity } from "@creation-studio/glassbox";
import { sagIds } from "../../plugin-ui/src/kit/sag.ts";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";
import { extractSurfaceGraph } from "../src/node/surface/extract.ts";
import { overlay, overlayIds } from "../src/node/surface/overlay.ts";
import { instanceName } from "../src/node/surface/words.ts";
import { allNodes } from "../src/schema/address.ts";
import { surfaceSchema } from "../src/node/surface/schema.ts";

describe("ephemeral SAG song overlay", () => {
  it("pins the copied mint to SAG's fixtures, including slashes in names", () => {
    for (const [address, param, expected] of [
      ["channel:bass/instrument/inst", "cutoff", "p:channel:bass/instrument/inst#cutoff"],
      ["channel:drums/instrument/inst", "pad1/tune", "p:channel:drums/instrument/inst#pad1/tune"],
    ]) {
      expect(overlayIds.parameter(address, param)).toBe(expected);
      expect(overlayIds.parameter(address, param)).toBe(sagIds.parameter(address, param));
    }
    expect(overlayIds.window("plugin", "channel:bass/instrument/inst")).toBe("w:plugin:channel:bass/instrument/inst");
    expect(overlayIds.window("plugin", "channel:bass/instrument/inst")).toBe(sagIds.window("plugin", "channel:bass/instrument/inst"));
  });
  it("resolves instances without mutating the artifact or song and separates channel/bus ids", () => {
    const graph = extractSurfaceGraph(), song = psyTemplate(() => "fixture");
    song.buses.push({ ...song.buses[0], id: "bass", name: "Bass return" });
    const before = canonicalDump(graph), songBefore = JSON.stringify(song), live = overlay(graph, song);
    expect(live.nodes.some((n) => n.id === "track::channel:bass")).toBe(true);
    expect(live.nodes.some((n) => n.id === "track::bus:bass")).toBe(true);
    expect(live.edges.some((e) => e.type === "instance_of" && e.src === "module::w:plugin:channel:bass/instrument/inst" && e.tgt === "module::psybass")).toBe(true);
    expect(integrity(live, surfaceSchema).filter((i) => i.severity === "error")).toEqual([]);
    expect(canonicalDump(graph)).toBe(before); expect(JSON.stringify(song)).toBe(songBefore);
    expect(canonicalDump(overlay(graph, song))).toBe(canonicalDump(live));
  });
});

it("builds distinct instance parts and collapses adjacent words", () => {
  expect(instanceName("Wavetable", "Wavetable", "Key tracking")).toBe("Wavetable Key tracking");
  expect(instanceName("Bass", "Comp", "Bass")).toBe("Bass Comp");
  expect(instanceName("Psy Bass", "Psy Bass", "Cutoff")).toBe("Psy Bass Cutoff");
  expect(instanceName("Delay", "delay", "Delay feedback")).toBe("Delay feedback");
});

it("has no adjacent repeated words on the starter or module-named tracks", () => {
  const graph = extractSurfaceGraph();
  for (const sameNames of [false, true]) {
    const song = psyTemplate();
    if (sameNames) for (const { address, node } of allNodes(song)) {
      if (address.owner.kind === "channel" && address.patch === "instrument") {
        song.channels.find((c) => c.id === (address.owner as { id: string }).id)!.name = graph.nodes.find((n) => n.id === `module::${node.module.id}`)!.name;
      }
    }
    const live = overlay(graph, song);
    for (const node of live.nodes.filter((n) => n.file_path === "song")) {
      const words = node.name.toLowerCase().split(/\s+/);
      expect(words.some((word, i) => i > 0 && word === words[i - 1]), node.name).toBe(false);
    }
  }
});
