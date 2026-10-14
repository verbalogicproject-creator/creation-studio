import { describe, expect, it, vi } from "vitest";
import { encodeWav } from "../src/core/wav.ts";
import { OracleGate } from "../src/schema/oracle.ts";
import { conformOracle, decodeOracleWav, oracleLoop, sumOracleStems } from "../src/node/conform.ts";
import { Stretcher } from "../src/engine/stretch.ts";

const rate = 8000;
const signal = (seconds = 5) => Float32Array.from({ length: seconds * rate }, (_, i) => Math.sin(i * 2 * Math.PI * 440 / rate) * 0.1);
const audio = () => encodeWav([signal()], rate, { format: "f32" });
const gate = (patch = {}) => OracleGate.parse({ bpm: 120, key: "C minor", verdict: "ok", sourceBpm: 120, ...patch });
const options = { bpm: 120, key: "C minor", lengthBeats: 8 };
describe("Oracle offline conform", () => {
  it("cuts exact N bars and crossfades only the extra head into the start", () => {
    const input = Float32Array.from({ length: 14 }, (_, i) => i);
    expect([...oracleLoop([input], 10, 4)[0]!]).toEqual([10, 23 / 3, 16 / 3, 3, 4, 5, 6, 7, 8, 9].map(Math.fround));
    const output = conformOracle(audio(), gate(), options);
    expect(output).toMatchObject({ srcIn: 0, srcOut: 4, lengthBeats: 8, gate: { conformedAt: { bpm: 120, key: "C minor" } } });
    const decoded = decodeOracleWav(output.audio);
    expect(decoded.channels[0]!.length).toBe(4 * rate);
    expect(decoded.rate).toBe(rate);
    expect(() => oracleLoop([new Float32Array(10)], 10, 4)).toThrow(/extra audio/);
  });
  it("bakes corrections with Signalsmith deterministically and keeps exact loop length", () => {
    const shifted = gate({ sourceBpm: 132, verdict: "transposed", semitones: 2 });
    const first = conformOracle(audio(), shifted, options), second = conformOracle(audio(), shifted, options);
    expect(first.audio).toEqual(second.audio);
    const output = decodeOracleWav(first.audio).channels[0]!;
    expect(output.length).toBe(4 * rate);
    expect(output.every(Number.isFinite)).toBe(true);
    expect(output.some((v) => Math.abs(v) > 0.001)).toBe(true);
    expect(first.audio).not.toEqual(conformOracle(audio(), gate(), options).audio);
  });
  it("fails explicitly when stretching is unavailable, and never conforms a rejected gate", () => {
    const mock = vi.spyOn(Stretcher, "create").mockReturnValue(undefined);
    try { expect(() => conformOracle(audio(), gate({ verdict: "transposed", semitones: 1 }), options)).toThrow(/Signalsmith/); }
    finally { mock.mockRestore(); }
    expect(() => conformOracle(audio(), gate({ verdict: "rejected" }), options)).toThrow(/Rejected/);
  });
  it("keeps speech length and pitch unchanged and stamps the song target", () => {
    const result = conformOracle(audio(), gate({ bpm: null, key: null, verdict: "skipped" }), { ...options, oneShot: true });
    expect(result.srcOut).toBe(5);
    expect(result.lengthBeats).toBe(10);
    expect(result.gate.conformedAt).toEqual({ bpm: 120, key: "C minor" });
  });
  it("pre-sums aligned stems without clipping a float mix and rejects different lengths/rates", () => {
    const a = encodeWav([new Float32Array(32).fill(0.5)], rate, { format: "f32" });
    expect([...decodeOracleWav(sumOracleStems([a, a, a])).channels[0]!]).toEqual(Array(32).fill(1.5));
    const wrong = encodeWav([new Float32Array(31)], rate);
    expect(() => sumOracleStems([a, wrong])).toThrow(/same sample rate and length/);
  });
});
