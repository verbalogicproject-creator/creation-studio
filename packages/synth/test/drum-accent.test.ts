// The drum accent (A13): the note's accent flag, not velocity 127, makes a Drum Kit or kick hit louder by accent_gain; velocity stays free.
import { describe, expect, it } from "vitest";
import { compileSong, EngineCore, Song, songEvents, type EngineEvent, type Program, type SampleData } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const db = (x: number) => 20 * Math.log10(x);
const peak = (x: Float32Array, from = 0, to = x.length) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(x[k]!)); return m; };
const tone: SampleData = { rate: SR, channels: [Float32Array.from({ length: 24000 }, (_, k) => 0.5 * Math.sin((2 * Math.PI * 220 * k) / SR))] };

function kitRun(events: EngineEvent[], params: Record<string, number> = {}) {
  const p: Program = { modules: {}, buffers: 1, output: 0, units: [{ kind: "sampler", key: "k", type: "drumkit", out: 0, pads: ["t", null, null, null, null, null, null, null] }], samples: { t: tone }, params: { k: params } };
  const core = new EngineCore(p, SR);
  core.push(events);
  const out = [new Float32Array(12000), new Float32Array(12000)];
  core.render(0, 12000, out);
  return out[0]!;
}
const hit = (accent: boolean, vel = 100): EngineEvent => ({ frame: 0, key: "k", midi: [0x90, 36, vel], ...(accent ? { accent: true } : {}) });

describe("Drum Kit accent", () => {
  it("an accented hit is louder by accent_gain (default 4 dB), the same hit otherwise; velocity is not what does it", () => {
    const plain = peak(kitRun([hit(false)])), accented = peak(kitRun([hit(true)]));
    expect(db(accented / plain)).toBeCloseTo(4, 1);
    // the same velocity with and without the flag, and a loud unflagged hit is just a loud hit
    const vel127 = peak(kitRun([hit(false, 127)]));
    expect(db(vel127 / plain)).toBeCloseTo(db(127 / 100), 1);
    expect(db(accented / vel127)).toBeLessThan(db(accented / plain));
  });
  it("accent_gain is a kit parameter (0 to 8 dB): 0 means no accent, and it is clamped", () => {
    const base = peak(kitRun([hit(false)]));
    expect(db(peak(kitRun([hit(true)], { accent_gain: 0 })) / base)).toBeCloseTo(0, 2);
    expect(db(peak(kitRun([hit(true)], { accent_gain: 8 })) / base)).toBeCloseTo(8, 1);
    expect(db(peak(kitRun([hit(true)], { accent_gain: 30 })) / base)).toBeCloseTo(8, 1);
    const moved = peak(kitRun([{ frame: 0, key: "k", param: "accent_gain", value: 2 }, hit(true)]));
    expect(db(moved / base)).toBeCloseTo(2, 1);
  });
});

describe("what the song sends for an accented drum note", () => {
  const song = (module: string, data?: unknown) => Song.parse({
    schemaVersion: 1, id: "d", title: "D", created: "x", updated: "x",
    channels: [{ id: "c", name: "C", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: module, version: "0.1.0" }, state: { params: {}, ...(data ? { data } : {}) } }] } }],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { c: [{ id: "a", pitch: 36, start: 0, duration: 0.2, velocity: 0.5, accent: true }, { id: "b", pitch: 36, start: 1, duration: 0.2, velocity: 0.5 }] } }],
    lanes: [{ id: "L", blocks: [{ id: "b", pattern: "p", start: 0, length: 4 }] }],
  });
  const sent = (s: Song) => songEvents(s, compileSong(s, installedModules()), 0, 2, SR).filter((e) => e.midi?.[0] === 0x90).map((e) => [e.midi![2], !!e.accent]);
  it("the Drum Kit and the kick get the note's own velocity and the flag; other instruments (the acid, the bass) still get 127", () => {
    expect(sent(song("drumkit", { pads: [] }))).toEqual([[64, true], [64, false]]);
    expect(sent(song("kick"))).toEqual([[64, true], [64, false]]);
    expect(sent(song("acid"))).toEqual([[127, true], [64, false]]);
    expect(sent(song("psybass"))).toEqual([[127, true], [64, false]]);
  });
});

describe("kick accent", () => {
  const kick = (accent: boolean, params: Record<string, number> = {}) => {
    const p: Program = { modules: loadModules(["kick"]), buffers: 1, output: 0, units: [{ kind: "instrument", key: "k", type: "kick", voices: 2, out: 0 }], params: { k: params } };
    const core = new EngineCore(p, SR);
    core.push([{ frame: 0, key: "k", midi: [0x90, 36, 100], ...(accent ? { accent: true } : {}) }]);
    const out = [new Float32Array(8000), new Float32Array(8000)];
    core.render(0, 8000, out);
    return out[0]!;
  };
  it("an accented kick is louder by accent_gain; 0 dB makes no difference; an unaccented kick after an accented one is not louder", () => {
    expect(db(peak(kick(true)) / peak(kick(false)))).toBeCloseTo(4, 1);
    expect(db(peak(kick(true, { accent_gain: 0 })) / peak(kick(false)))).toBeCloseTo(0, 2);
    expect(db(peak(kick(true, { accent_gain: 8 })) / peak(kick(false)))).toBeCloseTo(8, 1);
    const p: Program = { modules: loadModules(["kick"]), buffers: 1, output: 0, units: [{ kind: "instrument", key: "k", type: "kick", voices: 1, out: 0 }] };
    const core = new EngineCore(p, SR);
    core.push([{ frame: 0, key: "k", midi: [0x90, 36, 100], accent: true }, { frame: 20000, key: "k", midi: [0x90, 36, 100] }]);
    const out = [new Float32Array(40000), new Float32Array(40000)];
    core.render(0, 40000, out);
    expect(peak(out[0]!, 20000, 24000)).toBeLessThan(0.8 * peak(out[0]!, 0, 4000));
  });
});
