// The Drum Kit is a native module: no WASM, but the same facts in descriptor.json (parameters, latency, licence, measured cost).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAD_COUNT, PAD_PARAMS } from "../../synth/src/engine/sampler.ts";
import { SYNTH_PARAMS } from "../../synth/src/engine/samplesynth.ts";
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
    expect(d.parameters).toHaveLength(PAD_COUNT * Object.keys(PAD_PARAMS).length + 1); // and the kit-level accent_gain
    expect(d.parameters.find((x: { address: string }) => x.address === "accent_gain")).toMatchObject({ min: 0, max: 8, default: 4, unit: "dB" });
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

const s = JSON.parse(fs.readFileSync(path.join(wamDir, "samplesynth", "descriptor.json"), "utf8"));
describe("samplesynth descriptor.json", () => {
  it("says it is native, lists every parameter within its range, hides the tempo, and has a chromatic MIDI map", () => {
    expect(s.native).toBe("samplesynth");
    expect(s.imports).toEqual([]);
    expect(fs.readdirSync(path.join(wamDir, "samplesynth"))).toEqual(["descriptor.json"]);
    expect(s.midiMap.note).toBe("chromatic");
    expect(s.faustMeta.voices).toBe(6);
    expect(s.parameters.length).toBe(Object.keys(SYNTH_PARAMS).length);
    for (const p of s.parameters) {
      expect(p.min, p.address).toBeLessThanOrEqual(p.default);
      expect(p.default, p.address).toBeLessThanOrEqual(p.max);
      expect(["Quick", "Sample", "Envelope", "Filter", "Output"]).toContain(p.plate);
    }
    expect(s.parameters.filter((p: { hidden?: boolean }) => p.hidden).map((p: { address: string }) => p.address)).toEqual(["bpm"]);
  });
  it("has a licence and a measured cost per sounding voice", () => {
    expect(s.latency).toBe(0);
    expect(s.licence).toBe("LicenseRef-Creation-Studio-Original");
    expect(s.cpu.per).toBe("voice");
    expect(s.cpu.percentOfCore).toBeGreaterThan(0.01);
    expect(s.cpu.percentOfCore).toBeLessThan(5);
    expect(s.cpu.runs.length).toBeGreaterThanOrEqual(3);
  });
});

import { MOD_PARAMS, MOD_TYPES } from "../../synth/src/engine/modulators.ts";
describe("modulator descriptors (lfo, envfollow, random)", () => {
  for (const type of MOD_TYPES) {
    const m = JSON.parse(fs.readFileSync(path.join(wamDir, type, "descriptor.json"), "utf8"));
    it(`${type}: native, no audio, parameters and ranges as the engine table, a measured cost per instance`, () => {
      expect(m.native).toBe("modulator");
      expect(m.modulator).toBe(type);
      expect(m.hasAudioOutput).toBe(false);
      expect(m.isInstrument).toBe(false);
      expect(fs.readdirSync(path.join(wamDir, type))).toEqual(["descriptor.json"]);
      expect(m.parameters.map((p: { address: string }) => p.address)).toEqual(Object.keys(MOD_PARAMS[type]));
      for (const p of m.parameters) {
        const s = (MOD_PARAMS[type] as Record<string, { min: number; max: number; def: number }>)[p.address]!;
        expect(p).toMatchObject({ min: s.min, max: s.max, default: s.def });
        expect(p.default).toBeGreaterThanOrEqual(p.min);
        expect(p.default).toBeLessThanOrEqual(p.max);
      }
      expect(m.licence).toBe("LicenseRef-Creation-Studio-Original");
      expect(m.cpu.per).toBe("instance");
      expect(m.cpu.percentOfCore).toBeGreaterThan(0);
      expect(m.cpu.percentOfCore).toBeLessThan(1);
      expect(m.cpu.runs.length).toBeGreaterThanOrEqual(3);
    });
  }
});
