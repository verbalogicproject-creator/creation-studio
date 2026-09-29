// The Drum Kit is a native module: no WASM, but the same facts in descriptor.json (parameters, latency, licence, measured cost).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAD_COUNT, PAD_PARAMS } from "../../synth/src/engine/sampler.ts";
import { wamDir } from "../../synth/src/node/faust.ts";
import { classify } from "../../cli/src/licence-audit.ts";

const d = JSON.parse(fs.readFileSync(path.join(wamDir, "drumkit", "descriptor.json"), "utf8"));

describe("drumkit descriptor.json", () => {
  it("says it is native: no WASM file, no imports", () => {
    expect(d.native).toBe("sampler");
    expect(d.imports).toEqual([]);
    expect(fs.readdirSync(path.join(wamDir, "drumkit"))).toEqual(["descriptor.json"]);
    expect(d.isInstrument).toBe(true);
    expect(d.faustMeta.voices).toBe(8);
  });
  it("lists 9 parameters for each of the 8 pads, addressed padN/name, within their ranges", () => {
    expect(d.parameters).toHaveLength(PAD_COUNT * Object.keys(PAD_PARAMS).length);
    for (let p = 1; p <= PAD_COUNT; p++) for (const [name, s] of Object.entries(PAD_PARAMS)) {
      const q = d.parameters.find((x: { address: string }) => x.address === `pad${p}/${name}`);
      expect(q, `pad${p}/${name}`).toMatchObject({ min: s.min, max: s.max, default: s.def });
      expect(q.min).toBeLessThanOrEqual(q.default);
      expect(q.default).toBeLessThanOrEqual(q.max);
    }
  });
  it("has latency 0, the MIDI map, a licence and a measured cost per sounding voice", () => {
    expect(d.latency).toBe(0);
    expect(Object.keys(d.midiMap.note)).toEqual(["36", "37", "38", "39", "40", "41", "42", "43"]);
    expect(d.licence).toBe("LicenseRef-Creation-Studio-Original");
    expect(classify(d.licence)).not.toBe("gpl");
    expect(d.cpu.per).toBe("voice");
    expect(d.cpu.percentOfCore).toBeGreaterThan(0.01);
    expect(d.cpu.percentOfCore).toBeLessThan(5);
    expect(d.cpu.runs.length).toBeGreaterThanOrEqual(3);
    expect(d.cpu.method.length).toBeGreaterThan(30);
  });
});
