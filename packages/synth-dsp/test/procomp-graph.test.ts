import { describe, expect, it } from "vitest";
import { Song } from "../../synth/src/schema/song.ts";
import { compileSong } from "../../synth/src/engine/compile.ts";
import { EngineCore } from "../../synth/src/engine/core.ts";
import { songEvents } from "../../synth/src/engine/events.ts";
import { installedModules, loadModules } from "../../synth/src/node/faust.ts";

function fixture(params: Record<string, number> = {}) {
  return Song.parse({ schemaVersion: 2, id: "procomp-check", title: "Compressor check", created: "2026-10-12", updated: "2026-10-12",
    channels: [{ id: "audio", name: "Signal", kind: "audio", inserts: {
      nodes: [{ id: "procomp", module: { id: "procomp", version: "0.1.0" }, state: { params } }],
      edges: [{ id: "in", kind: "audio", from: { node: "in", port: "out" }, to: { node: "procomp", port: "in" } }, { id: "out", kind: "audio", from: { node: "procomp", port: "out" }, to: { node: "out", port: "in" } }],
    } }],
    patterns: [{ id: "signal", name: "Signal", kind: "audio", lengthBeats: 4, asset: { id: "fixture" }, channel: "audio" }],
    lanes: [{ id: "lane", blocks: [{ id: "block", pattern: "signal", start: 0, length: 4 }] }],
  });
}
const input = Float32Array.from({ length: 12000 }, (_, n) => 0.5 * Math.sin(n / 23));
function render(song: ReturnType<typeof fixture>, chunk: number, events = false) {
  const compiled = compileSong(song, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types), samples: { fixture: { rate: 48000, channels: [input, input] } } }, 48000);
  core.push(songEvents(song, compiled, 0, 4, 48000));
  if (events) core.push([{ frame: 1777, key: "audio/procomp", param: "lookahead", value: 5 }, { frame: 3501, key: "audio/procomp", param: "threshold", value: -36 }, { frame: 7501, key: "audio/procomp", param: "mix", value: 0 }]);
  const output = new Float32Array(10000), block = [new Float32Array(chunk), new Float32Array(chunk)];
  for (let n = 0; n < output.length; n += chunk) { const count = Math.min(chunk, output.length - n); core.render(n, count, block); output.set(block[0]!.subarray(0, count), n); }
  return { output, compiled };
}
describe("Pro Compressor in the graph", () => {
  it("reports 240 frames to compensation and keeps mix-zero output exact after alignment", () => {
    const wet = render(fixture({ mix: 0, lookahead: 5 }), 128);
    const bypass = fixture(); bypass.channels[0]!.inserts.nodes[0]!.bypass = true;
    const dry = render(bypass, 128);
    expect(wet.compiled.latency).toBe(240);
    expect(dry.compiled.latency).toBe(0);
    expect(wet.output.slice(240)).toEqual(dry.output.slice(0, -240));
  });
  it("is sample-identical across arbitrary chunks through live edits", () => {
    expect(render(fixture({ auto_release: 1, detector: 0.5 }), 128, true).output).toEqual(render(fixture({ auto_release: 1, detector: 0.5 }), 257, true).output);
  });
  it("accepts set_key's role and the compiler sets the hidden key_on", () => {
    const song = fixture();
    song.channels.push(Song.parse({ schemaVersion: 1, id: "source", title: "source", created: "2026-10-12", updated: "2026-10-12", channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "kick", version: "0.2.0" } }] } }] }).channels[0]!);
    song.channels[0]!.inserts.nodes[0]!.key = { from: { kind: "channel", id: "kick" }, tap: "pre" };
    const compiled = compileSong(song, installedModules());
    expect(compiled.program.params!["audio/procomp"]!.key_on).toBe(1);
    expect(compiled.program.units.find((u) => u.kind === "effect" && u.key === "audio/procomp")).toMatchObject({ in: expect.arrayContaining([expect.any(Number), expect.any(Number)]) });
  });
});
