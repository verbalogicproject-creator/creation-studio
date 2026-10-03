import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WasmEQ, parameterList, mathImports } from "../src/wasm.mjs";
import { defaults, parameters } from "../src/model.mjs";
import { response } from "../src/response.mjs";
import { fft, testSignal } from "../src/analysis.mjs";

const dir = new URL("../dist/proeq/", import.meta.url);
const module = new WebAssembly.Module(readFileSync(new URL("dsp-module-shared.wasm", dir)));
const meta = JSON.parse(readFileSync(new URL("dsp-meta.json", dir)));
const render = (state, left, right = left, sr = 48000, chunk = 128, events = []) => {
  const eq = new WasmEQ(module, meta, sr, 1024); eq.set(parameters(state));
  const out = [new Float32Array(left.length), new Float32Array(left.length)]; let event = 0;
  for (let at = 0; at < left.length;) {
    while (event < events.length && events[event].frame === at) { eq.set(events[event++].params); }
    const next = event < events.length ? events[event].frame : left.length;
    const n = Math.min(chunk, left.length - at, next - at);
    eq.compute(left.subarray(at, at + n), right.subarray(at, at + n), n, out[0].subarray(at), out[1].subarray(at)); at += n;
  }
  return out;
};
test("58 descriptor parameters agree with compiled defaults and ranges", () => {
  const eq = new WasmEQ(module, meta);
  assert.equal(parameterList(meta).length, 58);
  for (const p of parameterList(meta)) {
    assert.ok(Math.abs(eq.exports.getParamValue(eq.dsp, p.index) - p.default) < 1e-6 * Math.max(1, Math.abs(p.default)));
    for (const value of [p.min, p.max]) { eq.set({ [p.name]: value }); assert.ok(Math.abs(eq.exports.getParamValue(eq.dsp, p.index) - value) < 1e-5 * Math.max(1, Math.abs(value))); }
  }
});
test("neutral bands are bit exact, including high-frequency and M/S slots", () => {
  const [left, right] = testSignal("stereo", 48000, .1);
  for (const type of [0, 1, 2]) {
    const s = defaults(); s.bands.forEach((b, i) => Object.assign(b, { used: true, on: true, type, freq: i % 2 ? 20000 : 20, stereo: i % 3 }));
    const out = render(s, left, right); assert.ok(Buffer.from(out[0].buffer).equals(Buffer.from(left.buffer)), `Neutral type ${type} left`); assert.ok(Buffer.from(out[1].buffer).equals(Buffer.from(right.buffer)), `Neutral type ${type} right`);
  }
});
test("response curve matches measured transfer at 44.1/48/96 kHz", () => {
  const n = 65536;
  for (const sr of [44100, 48000, 96000]) for (let type = 0; type < 6; type++) for (const center of [30, 1000, 16000, 20000]) {
    const s = defaults(); Object.assign(s.bands[0], { used: true, on: true, type, freq: center, gain: type % 2 ? -9 : 9, q: .9 });
    const impulse = new Float32Array(n); impulse[0] = 1;
    const measured = render(s, impulse, impulse, sr)[0]; const { real, imag } = fft(Float64Array.from(measured));
    for (const f of [20, 80, 1000, 5000, 16000, 20000]) {
      const bin = Math.round(f * n / sr), frequency = bin * sr / n;
      const expected = response(s, frequency, sr, 1);
      if (expected < -80) continue;
      const actual = 20 * Math.log10(Math.hypot(real[bin], imag[bin]));
      assert.ok(Math.abs(actual - expected) < .15, `sr=${sr} type=${type} center=${center} f=${frequency}: measured ${actual}, curve ${expected}`);
    }
  }
});
test("all cut slopes match response and notch is centred", () => {
  const n = 32768, sr = 48000, impulse = new Float32Array(n); impulse[0] = 1;
  for (const type of [3, 4]) for (let slope = 0; slope < 6; slope++) {
    const s = defaults(); Object.assign(s.bands[0], { used: true, on: true, type, slope, freq: 1000 });
    const { real, imag } = fft(Float64Array.from(render(s, impulse)[0]));
    for (const f of [80, 500, 1000, 4000, 16000]) {
      const bin = Math.round(f * n / sr), expected = response(s, bin * sr / n, sr, 1);
      if (expected > -80) assert.ok(Math.abs(20 * Math.log10(Math.hypot(real[bin], imag[bin])) - expected) < .15, `type=${type}, slope=${slope}, f=${f}`);
    }
  }
  const s = defaults(); Object.assign(s.bands[0], { used: true, on: true, type: 5, freq: 18000, q: 2 });
  assert.ok(response(s, 18000, sr, 1) < -100, "Notch must null its exact centre near Nyquist.");
});
test("mid-only leaves side untouched, side-only leaves mono untouched", () => {
  const [l] = testSignal("mono", 48000, .1), r = Float32Array.from(l, x => -x), s = defaults();
  Object.assign(s.bands[0], { used: true, on: true, gain: 12, freq: 440, stereo: 1 });
  assert.deepEqual(render(s, l, r)[0], l); s.bands[0].stereo = 2; assert.deepEqual(render(s, l, l)[0], l);
});
test("sample-timed automation is invariant to chunk size and survives extreme transitions", () => {
  const [l, r] = testSignal("stereo", 48000, .3), s = defaults(); Object.assign(s.bands[0], { used: true, on: true, gain: 7, freq: 1000 });
  const events = [{ frame: 73, params: { b1_freq: 20000, b1_q: 18, b1_gain: -24 } }, { frame: 321, params: { b1_type: 4, b1_slope: 5 } }, { frame: 3001, params: { b1_type: 1, b1_freq: 10, b1_gain: 24, b1_stereo: 2 } }, { frame: 6033, params: { bypass: 1 } }];
  const reference = render(s, l, r, 48000, 64, events);
  for (const chunk of [100, 128, 512, 1000]) assert.deepEqual(render(s, l, r, 48000, chunk, events), reference);
  for (const channel of reference) for (const sample of channel) assert.ok(Number.isFinite(sample) && Math.abs(sample) < 100);
});
test("math imports run at control rate", () => {
  const calls = {}; const imports = Object.fromEntries(Object.entries(mathImports).map(([name, fn]) => [name, (...args) => { calls[name] = (calls[name] ?? 0) + 1; return fn(...args); }]));
  const memory = new WebAssembly.Memory({ initial: 4 }); const x = new WebAssembly.Instance(module, { env: { memory, memoryBase: 0, tableBase: 0, ...imports } }).exports;
  x.init(16, 48000); const ptr = (16 + meta.size + 15) & ~15, base = ptr + 64, i32 = new Int32Array(memory.buffer);
  for (let c = 0; c < 2; c++) { i32[(ptr >> 2) + c] = base + c * 512; i32[(ptr >> 2) + 8 + c] = base + (c + 2) * 512; }
  for (const key of Object.keys(calls)) calls[key] = 0;
  x.compute(16, 1, ptr, ptr + 32); const single = { ...calls };
  for (const key of Object.keys(calls)) calls[key] = 0;
  x.compute(16, 128, ptr, ptr + 32); assert.deepEqual(calls, single, "A math import unexpectedly scales with sample count.");
});

test("discrete filter, routing and bypass edits introduce no boundary step on a steady tone", () => {
  const [l] = testSignal("mono", 48000, .6), s = defaults();
  Object.assign(s.bands[0], { used: true, on: true, gain: 6, freq: 440 });
  const events = [
    { frame: 4800, params: { b1_type: 4, b1_slope: 5 } },
    { frame: 9600, params: { b1_type: 1, b1_gain: -6 } },
    { frame: 14400, params: { b1_stereo: 2 } },
    { frame: 19200, params: { bypass: 1 } },
    { frame: 24000, params: { bypass: 0, b1_on: 0 } },
  ];
  const out = render(s, l, l, 48000, 128, events)[0];
  for (const { frame } of events) {
    // Bound the edit-boundary derivative against the neighbouring tone derivatives,
    // rather than pinning a measured output level or a device-specific benchmark.
    let local = 0;
    for (let i = frame - 128; i < frame - 1; i++) local = Math.max(local, Math.abs(out[i] - out[i - 1]));
    assert.ok(Math.abs(out[frame] - out[frame - 1]) <= local * 1.1 + 1e-5, `Boundary step at ${frame}`);
  }
});
