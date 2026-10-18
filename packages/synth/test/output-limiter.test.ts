import { describe, expect, it } from "vitest";
import { EngineCore } from "../src/engine/core.ts";
import { OutputLimiter, OUTPUT_CEILING_DB } from "../src/engine/output.ts";
import { loadModuleCode } from "../src/node/faust.ts";

describe("the browser output limiter", () => {
  it("matches the engine's Faust limiter across chunks and bounds a hot stereo sum", () => {
    const code = loadModuleCode("limiter"), sr = 48000, n = sr;
    const input = [0, 1].map((c) => Float32Array.from({ length: n }, (_, i) => i < 512 ? 0 : 4 * Math.sin(2 * Math.PI * (110 + c * 90) * i / sr)));
    const limiter = new OutputLimiter(code, sr);
    const actual = [new Float32Array(n), new Float32Array(n)];
    for (let at = 0; at < n; at += 333) {
      const end = Math.min(n, at + 333);
      limiter.process(input.map((x) => x.subarray(at, end)), actual.map((x) => x.subarray(at, end)), end - at);
    }
    const core = new EngineCore({ buffers: 2, output: 1, modules: { limiter: code }, samples: { src: { rate: sr, channels: input } },
      units: [{ kind: "audio", key: "src", out: 0, stretch: "rate" }, { kind: "effect", key: "lim", type: "limiter", in: [0], out: 1 }], params: { lim: { ceiling: OUTPUT_CEILING_DB, true_peak: 1 } } }, sr);
    core.push([{ frame: 0, key: "src", audio: { id: "p", asset: "src", startFrame: 0, endFrame: n, src0: 0, srcIn: 0, rate: 1, loop: false, fadeIn: false, fadeOut: false } }]);
    const expected = [new Float32Array(n), new Float32Array(n)];
    // The offline export and the audible worklet both meter the true-peak guard in 128-frame
    // quanta. Its state is therefore compared at the same quantum here.
    for (let at = 0; at < n; at += 128) core.render(at, Math.min(128, n - at), expected, at);
    for (const c of [0, 1]) {
      expect(actual[c]!.findIndex((x, i) => x !== expected[c]![i])).toBe(-1);
      const peak = actual[c]!.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
      expect(peak).toBeGreaterThan(0.1);
      expect(peak).toBeLessThanOrEqual(10 ** (OUTPUT_CEILING_DB / 20) * (1 + 1e-6));
    }
    expect(limiter.reduction).toBeGreaterThan(0);
  });
});
