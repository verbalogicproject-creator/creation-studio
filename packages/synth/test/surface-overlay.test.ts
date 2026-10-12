import { describe, expect, it } from "vitest";
import { canonicalDump, integrity } from "@creation-studio/glassbox";
import { sagIds } from "../../plugin-ui/src/kit/sag.ts";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";
import { extractSurfaceGraph } from "../src/node/surface/extract.ts";
import { overlay, overlayIds } from "../src/node/surface/overlay.ts";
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
