import { test } from "node:test";
import assert from "node:assert/strict";
import { defaults, History, addBand, validateState, parameters, pinchQ, sectionPlan } from "../src/model.mjs";
import { spectrum, encodeWav, levelMatch } from "../src/analysis.mjs";

test("one undo step per gesture; cancel restores and deleted slots are reused", () => {
  const h = new History(); h.edit(s => addBand(s)); h.begin();
  for (let i = 0; i < 20; i++) { const next = structuredClone(h.state); next.bands[0].gain = i; h.preview(next); }
  h.commit(); assert.equal(h.undoStack.length, 2); h.undo(); assert.equal(h.state.bands[0].gain, 0);
  h.begin(); const changed = structuredClone(h.state); changed.bands[0].gain = -7; h.preview(changed); h.cancel(); assert.equal(h.state.bands[0].gain, 0);
  h.edit(s => { s.bands[0].used = s.bands[0].on = false; }); let id; h.edit(s => { id = addBand(s); }); assert.equal(id, 1);
});
test("preset validation preserves eight stable slots and rejects malformed ranges", () => {
  const state = defaults(); addBand(state); assert.deepEqual(validateState(state), state); assert.equal(Object.keys(parameters(state)).length, 58);
  for (const mutate of [s => s.bands.pop(), s => s.bands[0].q = NaN, s => s.bands[0].freq = 0, s => s.bands[0].id = 4, s => s.bands[1].on = true]) {
    const bad = structuredClone(state); mutate(bad); assert.throws(() => validateState(bad));
  }
});
test("spread widens, pinch narrows and Butterworth stage count matches each slope", () => {
  assert.equal(pinchQ(2, 100, 200), 1); assert.equal(pinchQ(2, 100, 50), 4);
  const b = defaults().bands[0]; b.type = 3;
  for (let slope = 0; slope < 6; slope++) { b.slope = slope; assert.equal(sectionPlan(b).length, [1, 1, 2, 2, 3, 4][slope]); }
});
test("stereo spectrum survives opposite-phase cancellation; domain views isolate it", () => {
  const n = 4096, l = Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * 128 * i / n)), r = Float32Array.from(l, x => -x);
  assert.ok(Math.abs(spectrum(l, r, 0)[128]) < .01); assert.ok(spectrum(l, r, 1)[128] < -100); assert.ok(Math.abs(spectrum(l, r, 2)[128]) < .01);
});
test("level matching ignores silence, bounds compensation, WAV is stereo IEEE float", () => {
  assert.equal(levelMatch(0, 0, 100), null); assert.ok(Math.abs(levelMatch(1, 4, 100) + 6.0206) < .001); assert.equal(levelMatch(100, .01, 100), 12);
  const wav = encodeWav(new Float32Array([1, -1]), new Float32Array([.5, -.5]), 48000), view = new DataView(wav);
  assert.equal(wav.byteLength, 60); assert.equal(view.getUint16(20, true), 3); assert.equal(view.getFloat32(48, true), .5);
});

test("only end slots retain steep cuts; legacy presets clamp consistently", () => {
  const state = defaults();
  state.bands.forEach(b => { b.type = 3; b.slope = 5; });
  const normalized = validateState(state);
  for (const b of normalized.bands) {
    const outer = b.id === 1 || b.id === 8;
    assert.equal(b.slope, outer ? 5 : 1);
    assert.equal(parameters(state)[`b${b.id}_slope`], b.slope);
    assert.equal(sectionPlan(state.bands[b.id - 1]).length, outer ? 4 : 1);
  }
});
