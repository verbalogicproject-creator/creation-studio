import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { limiter } from "./polish-fixture.ts";
import { measureLatency, parameterList } from "../scripts/facts.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

import { reconstructedPeak } from "./truepeak-reference.ts";

const desc = JSON.parse(fs.readFileSync(path.join(wamDir, "limiter/descriptor.json"), "utf8"));
describe("Limiter true peak", () => {
  it("keeps default/off audio bit-identical to the build captured before editing", () => {
    const oldDir = path.resolve(import.meta.dirname, "fixtures/limiter-pre-truepeak");
    for (const params of [{}, { gain: 12, ceiling: -3, release: 10 }, { gain: 18, ceiling: -12, release: 1000 }]) {
      const old = limiter(params, 48000, oldDir), now = limiter({ ...params, true_peak: 0 });
      const signal = (c: number, n: number) => Math.fround((n % 5000 < 1600 ? 4 : 0.03) * Math.sin(n * (0.777 + c * 0.137)));
      const a = old.run(0.5, signal).out, b = now.run(0.5, signal).out;
      for (let c = 0; c < 2; c++) expect(Buffer.from(b[c]!.buffer)).toEqual(Buffer.from(a[c]!.buffer));
      const oldNames = parameterList(old.meta).map((p) => p.name);
      expect(parameterList(now.meta).filter((p) => p.name !== "true_peak").map((p) => p.name)).toEqual(oldNames);
    }
  });

  it("contains a +12 dB burst and a clipped high-frequency sine below the requested dBTP ceiling", () => {
    for (const sr of [44100, 48000, 96000]) for (const ceiling of [-1, -6]) {
      const sources = [
        (_c: number, n: number) => n >= 1000 && n < 1800 ? 10 ** (12 / 20) * Math.sin(n * 0.713 + 0.7) : 0,
        (_c: number, n: number) => n < 4000 ? Math.max(-1, Math.min(1, 4 * Math.sin(2 * Math.PI * 0.21 * n + 0.3))) : 0,
      ];
      for (const signal of sources) {
        const m = limiter({ true_peak: 1, ceiling, release: 100 }, sr);
        const output = m.run(6000 / sr, signal).out;
        expect(reconstructedPeak(output), `${sr} Hz, ${ceiling} dBTP`).toBeLessThanOrEqual(10 ** (ceiling / 20));
      }
    }
  });

  it("reports the same constant latency with either mode", () => {
    const m = limiter();
    const wasm = fs.readFileSync(path.join(wamDir, "limiter/dsp-module-shared.wasm"));
    for (const true_peak of [0, 1]) expect(measureLatency(wasm, m.meta, false, { true_peak })).toBe(desc.latency);
  });
});
