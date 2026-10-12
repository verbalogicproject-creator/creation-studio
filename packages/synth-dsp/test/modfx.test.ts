// FX0's public effects and its unshipped shared multimode-filter block. These run
// compiled Faust in the same bare WASM shape as the engine-facing utility tests.
// They deliberately assert contracts, never a CPU figure or a measured level.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error faustwasm ships this JavaScript helper without declarations.
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { openInstance, parameterList, type FaustMetaJson } from "../scripts/facts.ts";
import { wamDir } from "../../synth/src/node/faust.ts";

const B = 128;
const SR = 48000;
// Pre-FX0 Vowel source, retained solely as the offline audio golden for the
// formant-library extraction below. It has no runtime role in a shipped module.
const VOWEL_GOLDEN_SOURCE = `declare name "Vowel";
declare version "0.1.0";
import("stdfaust.lib");
first = 1 - 1';
glide(tau, x) = loop ~ _ with { loop(y) = x + ba.tau2pole(tau) * (1 - first) * (y - x); };
f1 = hslider("f1[unit:Hz][scale:log][plate:Formants][label:Formant_1]", 600, 200, 1000, 0.01);
f2 = hslider("f2[unit:Hz][scale:log][plate:Formants][label:Formant_2]", 1040, 500, 2500, 0.01);
mouth = hslider("mouth[plate:Mouth][label:Mouth_size]", 1, 0.5, 2, 0.01);
bite = hslider("bite[plate:Mouth][label:Bite]", 0.3, 0, 1, 0.01);
mix = glide(0.010, hslider("mix[plate:Output][label:Mix]", 1, 0, 1, 0.01));
lvl = glide(0.010, hslider("level[unit:dB][plate:Output][label:Level]", 0, -24, 12, 0.1) : ba.db2linear);
warp(f) = glide(0.003, tan(ma.PI * min(0.45 * ma.SR, f) / ma.SR));
g1 = warp(f1 * mouth); g2 = warp(f2 * mouth); g3 = warp(mouth * (2350 + 0.15 * f2));
Q = glide(0.005, 1.2 * pow(13.3333, bite));
nrm = 1 / sqrt(Q * 3);
bp(g, r) = ((core ~ (_, _)) : (!, !, _)) with {
  h = 1 / (1 + 2 * r * g + g * g);
  core(s1, s2, x) = s1n, s2n, b with {
    hp = (x - (2 * r + g) * s1 - s2) * h;
    b = g * hp + s1; lp = g * b + s2;
    s1n = g * hp + b; s2n = g * b + lp;
  };
};
L2 = 0.31623; L3 = 0.17783;
channel(x) = x * (1 - mix) * lvl + wet * mix * lvl with {
  r = 0.5 / Q;
  wet = (x : bp(g1, r)) * nrm + L2 * (x : bp(g2, r)) * nrm + L3 * (x : bp(g3, r)) * nrm;
};
process = channel, channel;`;
type Open = ReturnType<typeof openInstance> & { meta: FaustMetaJson; setName: (name: string, value: number) => void };

function open(id: string, params: Record<string, number> = {}): Open {
  const dir = path.join(wamDir, id);
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
  const instance = openInstance(fs.readFileSync(path.join(dir, "dsp-module-shared.wasm")), meta);
  const byName = new Map(parameterList(meta).map((p) => [p.name, p.index]));
  const setName = (name: string, value: number) => {
    const index = byName.get(name);
    if (index === undefined) throw new Error(`${id} has no ${name}`);
    instance.set(index, value);
  };
  for (const [name, value] of Object.entries(params)) setName(name, value);
  return { ...instance, meta, setName };
}

function render(m: Open, blocks: number, input: (channel: number, frame: number) => number) {
  const out = Array.from({ length: m.meta.outputs }, () => new Float32Array(blocks * B));
  for (let block = 0; block < blocks; block++) {
    for (let channel = 0; channel < m.meta.inputs; channel++) {
      const x = m.input(channel);
      for (let i = 0; i < B; i++) x[i] = input(channel, block * B + i);
    }
    m.compute();
    for (let channel = 0; channel < m.meta.outputs; channel++) out[channel]!.set(m.output(channel), block * B);
  }
  return out;
}

const noiseAt = (channel: number, frame: number) => {
  const n = (Math.imul(frame + 1, 1664525) + Math.imul(channel + 1, 1013904223)) >>> 0;
  return (n / 4294967296) * 2 - 1;
};
const input = (channel: number, frame: number) => 0.35 * (0.7 * Math.sin((2 * Math.PI * 421 * frame) / SR) + 0.3 * (channel ? Math.sin(frame / 17) : noiseAt(channel, frame)));
const maxAbs = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe("FX0 standalone effects", () => {
  it.each(["phaser", "flanger", "chorus", "shifter"] as const)("%s is dry at mix 0", (id) => {
    const out = render(open(id, { mix: 0 }), 12, input);
    for (let channel = 0; channel < 2; channel++) for (let frame = 0; frame < out[channel]!.length; frame++) {
      expect(out[channel]![frame]).toBe(Math.fround(input(channel, frame)));
    }
  });

  it("keeps every public feedback extreme finite for ten seconds", () => {
    const cases: ["phaser" | "flanger" | "shifter", Record<string, number>][] = [
      ["phaser", { feedback: -0.95, mix: 1 }], ["phaser", { feedback: 0.95, mix: 1 }],
      ["flanger", { feedback: -0.95, mix: 1 }], ["flanger", { feedback: 0.95, mix: 1 }],
      ["shifter", { feedback: -0.95, mix: 1, shift_hz: 350 }], ["shifter", { feedback: 0.95, mix: 1, shift_hz: 350 }],
    ];
    for (const [id, params] of cases) {
      const out = render(open(id, params), Math.ceil((10 * SR) / B), input);
      for (const channel of out) {
        expect(channel.every(Number.isFinite), `${id} ${params.feedback}`).toBe(true);
        expect(maxAbs(channel), `${id} ${params.feedback}`).toBeLessThan(32);
      }
    }
  });

  it("frequency shifting 0 Hz is the input (including at full wet)", () => {
    const out = render(open("shifter", { mix: 1, shift_hz: 0, sweep_hz: 0, feedback: 0 }), 16, input);
    for (let channel = 0; channel < 2; channel++) for (let frame = 0; frame < out[channel]!.length; frame++) {
      expect(out[channel]![frame]).toBeCloseTo(input(channel, frame), 6);
    }
  });

  it("an eight-stage phaser makes four cancellation notches", () => {
    const phaser = open("phaser", { stages: 8, feedback: 0, center: 850, range: 0, rate: 0.1, mix: 0.5 });
    const response = render(phaser, 128, (_channel, frame) => (frame === 0 ? 1 : 0))[0]!;
    const magnitude = (hz: number) => {
      let re = 0, im = 0;
      for (let n = 0; n < response.length; n++) {
        const p = (2 * Math.PI * hz * n) / SR;
        re += response[n]! * Math.cos(p); im -= response[n]! * Math.sin(p);
      }
      return Math.hypot(re, im);
    };
    const bins = Array.from({ length: 240 }, (_, i) => magnitude(100 * 2 ** ((i * Math.log2(12000 / 100)) / 239)));
    const notches = bins.filter((v, i) => i > 0 && i + 1 < bins.length && v < bins[i - 1]! && v < bins[i + 1]! && v < 0.22).length;
    expect(notches).toBe(4);
  });

  it("a synced LFO follows the supplied bpm", () => {
    const params = { mix: 1, sync: 5, rate: 0.03, center: 800, range: 700, feedback: 0 };
    const slow = render(open("phaser", { ...params, bpm: 90 }), 256, input)[0]!;
    const fast = render(open("phaser", { ...params, bpm: 180 }), 256, input)[0]!;
    let difference = 0;
    for (let i = B; i < slow.length; i++) difference += Math.abs(slow[i]! - fast[i]!);
    expect(difference / (slow.length - B)).toBeGreaterThan(1e-4);
  });
});

let filterDir: string | undefined;
let filter: Open | undefined;
let legacyVowelDir: string | undefined;
let legacyVowel: Open | undefined;

beforeAll(async () => {
  filterDir = fs.mkdtempSync(path.join(os.tmpdir(), "cs-mfilter-"));
  const dspDir = path.resolve(import.meta.dirname, "../dsp");
  const source = [
    'declare name "Mfilter test";\nimport("stdfaust.lib");',
    fs.readFileSync(path.join(dspDir, "vowel.lib"), "utf8"),
    fs.readFileSync(path.join(dspDir, "modfx.lib"), "utf8"),
    fs.readFileSync(path.join(dspDir, "mfilter.lib"), "utf8"),
    `mode = hslider("mode", 0, 0, 8, 1);
      slope = hslider("slope", 1, 0, 1, 1);
      cutoff = hslider("cutoff", 900, 20, 12000, 1);
      res = hslider("res", 0.5, 0, 1, 0.01);
      drive = hslider("drive", 0, 0, 24, 0.1);
      place = hslider("place", 0, 0, 1, 1);
      fm = hslider("fm", 0, -4000, 4000, 1);
      ff = hslider("ff", 0.4, -1, 1, 0.01);
      fb = hslider("fb", 0.3, -0.95, 0.95, 0.01);
      f1 = hslider("f1", 600, 200, 1000, 1);
      f2 = hslider("f2", 1040, 500, 2500, 1);
      mouth = hslider("mouth", 1, 0.5, 2, 0.01);
      bite = hslider("bite", 0.3, 0, 1, 0.01);
      prange = hslider("prange", 300, 0, 4000, 1);
      process(x) = mfl_filter(mode, slope, cutoff, res, drive, place, fm, ff, fb, f1, f2, mouth, bite, prange, x, 0);`,
  ].join("\n");
  const src = path.join(filterDir, "mfilter-test.dsp");
  fs.writeFileSync(src, source);
  await faust2wasmFiles(src, filterDir, ["-ftz", "2"], true);
  const meta = JSON.parse(fs.readFileSync(path.join(filterDir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
  const instance = openInstance(fs.readFileSync(path.join(filterDir, "dsp-module.wasm")), meta);
  const byName = new Map(parameterList(meta).map((p) => [p.name, p.index]));
  filter = { ...instance, meta, setName: (name, value) => instance.set(byName.get(name)!, value) };

  // FX0 moved the formant code into vowel.lib. Compile the pre-FX0 source
  // retained above and compare rendered samples, rather than merely trusting
  // that the two written-out equations look alike.
  legacyVowelDir = fs.mkdtempSync(path.join(os.tmpdir(), "cs-vowel-golden-"));
  const legacyPath = path.join(legacyVowelDir, "vowel-golden.dsp");
  fs.writeFileSync(legacyPath, VOWEL_GOLDEN_SOURCE);
  await faust2wasmFiles(legacyPath, legacyVowelDir, ["-ftz", "2"], true);
  const legacyMeta = JSON.parse(fs.readFileSync(path.join(legacyVowelDir, "dsp-meta.json"), "utf8")) as FaustMetaJson;
  const legacyInstance = openInstance(fs.readFileSync(path.join(legacyVowelDir, "dsp-module.wasm")), legacyMeta);
  const legacyByName = new Map(parameterList(legacyMeta).map((p) => [p.name, p.index]));
  legacyVowel = { ...legacyInstance, meta: legacyMeta, setName: (name, value) => legacyInstance.set(legacyByName.get(name)!, value) };
});

afterAll(() => {
  if (filterDir) fs.rmSync(filterDir, { recursive: true, force: true });
  if (legacyVowelDir) fs.rmSync(legacyVowelDir, { recursive: true, force: true });
});

describe("Vowel shared-formant golden", () => {
  it("is sample-identical to the pre-FX0 Vowel render", () => {
    const before = render(legacyVowel!, 32, input);
    const after = render(open("vowel"), 32, input);
    expect(after).toEqual(before);
  });
});

describe("FX0 multimode filter", () => {
  it("crossfades mode changes instead of clicking", () => {
    const m = filter!;
    render(m, 12, (_channel, frame) => 0.25 * Math.sin((2 * Math.PI * 330 * frame) / SR));
    m.setName("mode", 5);
    const changed = render(m, 8, (_channel, frame) => 0.25 * Math.sin((2 * Math.PI * 330 * (frame + 12 * B)) / SR))[0]!;
    let delta = 0;
    for (let i = 1; i < changed.length; i++) delta = Math.max(delta, Math.abs(changed[i]! - changed[i - 1]!));
    expect(delta).toBeLessThan(0.4);
  });
});
