import { describe, expect, it } from "vitest";
import { EngineCore, type Program } from "../src/engine/core.ts";
import { CANVAS_BLEND } from "../src/canvas/blend.ts";
import { loadModuleCode } from "../src/node/faust.ts";

const frames = 4096;
const input = [Float32Array.from({ length: frames }, (_, i) => i % 31 === 0 ? -1e-40 : Math.sin(i * 0.7) * 0.1),
  Float32Array.from({ length: frames }, (_, i) => i % 29 === 0 ? 1e-40 : Math.cos(i * 0.3) * 0.2)];
function make(rate: number, mix: number, fast: boolean, reused = false) {
  const program: Program = {
    modules: { [CANVAS_BLEND]: loadModuleCode(CANVAS_BLEND) }, buffers: 4, output: reused ? 3 : 2,
    samples: { dry: { rate, channels: input }, wet: { rate, channels: input.map((x) => x.map((v) => -v)) } },
    units: [
      { kind: "audio", key: "dry", stretch: "rate", out: 0 }, { kind: "audio", key: "wet", stretch: "rate", out: 1 },
      { kind: "effect", key: "blend", type: CANVAS_BLEND, in: [0, 0, 1], out: 2 },
      ...(reused ? [{ kind: "clear" as const, buf: 3 }, { kind: "strip" as const, key: "copy", in: 2, out: 3, canvasRouting: true },
        { kind: "delay" as const, key: "in-place", buf: 2, samples: 3 }] : []),
    ], params: { blend: { mix, out_gain: 0 } },
  };
  const core = new EngineCore(program, rate, { canvasFastPath: fast });
  core.push(["dry", "wet"].map((key) => ({ frame: 0, key, audio: { id: key, asset: key, startFrame: 0, endFrame: frames,
    src0: 0, srcIn: 0, rate: 1, loop: false, fadeIn: false, fadeOut: false } })));
  return core;
}
function render(core: EngineCore, sizes: number[]) {
  const output = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0, i = 0; at < frames; i++) {
    const n = Math.min(sizes[i % sizes.length]!, frames - at); core.render(at, n, output, at); at += n;
  }
  return output.map((x) => Buffer.from(x.buffer));
}
describe("canvas neutral routing", () => {
  it.each([44100, 48000, 96000])("preserves Faust state and chunk determinism at %i Hz", (rate) => {
    for (const mix of [0, 1]) {
      const fast = make(rate, mix, true), reference = make(rate, mix, false);
      const events = [
        { frame: 769, key: "blend", param: "mix", value: 0.37 },
        { frame: 785, key: "blend", param: "mix", value: mix },
        { frame: 1600, key: "blend", param: "out_gain", value: 6 },
        { frame: 1707, key: "blend", param: "out_gain", value: 0 },
        { frame: 2305, key: "blend", param: "mix", value: 1 - mix },
        { frame: 3000, key: "blend", param: "mix", value: 0.5 },
        { frame: 3000, key: "blend", param: "mix", value: 1 - mix },
      ];
      fast.push(events); reference.push(events);
      expect(render(fast, [1, 63, 128, 73])).toEqual(render(reference, [128]));
      expect(fast.stats.canvasCopies).toBeGreaterThan(0);
    }
  });
  it("copies before a later in-place writer rather than aliasing its storage", () => {
    expect(render(make(48000, 1, true, true), [128])).toEqual(render(make(48000, 1, false, true), [128]));
  });
  it("preserves live edge ramps, sum peaks and strip taps", () => {
    const program: Program = {
      modules: {}, buffers: 4, output: 3, samples: { dry: { rate: 48000, channels: input } },
      units: [{ kind: "audio", key: "dry", stretch: "rate", out: 0 },
        { kind: "clear", buf: 1 }, { kind: "strip", key: "edge", in: 0, out: 1, canvasRouting: true },
        { kind: "clear", buf: 2 }, { kind: "strip", key: "copy", in: 1, out: 2, canvasRouting: true },
        { kind: "clear", buf: 3 }, { kind: "strip", key: "sum1", in: 2, out: 3, canvasRouting: true },
        { kind: "strip", key: "sum2", in: 0, out: 3, gainDb: -6, canvasRouting: true }],
    };
    const cores = [true, false].map((canvasFastPath) => {
      const core = new EngineCore(program, 48000, { canvasFastPath });
      core.push([{ frame: 0, key: "dry", audio: { id: "d", asset: "dry", startFrame: 0, endFrame: frames,
        src0: 0, srcIn: 0, rate: 1, loop: false, fadeIn: false, fadeOut: false } },
        { frame: 257, key: "edge", param: "gainDb", value: -12 },
        { frame: 701, key: "edge", param: "gainDb", value: 0 },
        { frame: 1309, key: "edge", param: "mute", value: 1 },
        { frame: 1813, key: "edge", param: "mute", value: 0 },
        { frame: 2317, key: "copy", param: "pan", value: 0.5 },
        { frame: 2819, key: "copy", param: "pan", value: 0 },
        { frame: 3300, key: "sum2", param: "duck", value: 0.4, rampFrames: 64 }]);
      return core;
    });
    const taps = cores.map((core) => {
      const chunks: Buffer[] = [];
      core.tapStrips(["copy", "sum2"], (_, l, r) => chunks.push(Buffer.from(new Uint8Array(l.buffer, l.byteOffset, l.byteLength)),
        Buffer.from(new Uint8Array(r.buffer, r.byteOffset, r.byteLength))));
      return chunks;
    });
    const outputs = cores.map((core) => render(core, [128]));
    expect(outputs[0]).toEqual(outputs[1]); expect(taps[0]).toEqual(taps[1]);
    for (const key of ["edge", "copy", "sum1", "sum2"]) expect(cores[0]!.takePeaks(key)).toEqual(cores[1]!.takePeaks(key));
  });
});
