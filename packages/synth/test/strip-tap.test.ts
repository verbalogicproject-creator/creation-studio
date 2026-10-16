import { describe, expect, it } from "vitest";
import { BLOCK, EngineCore } from "../src/engine/core.ts";
import { copyTap, createTapRing, readTap, tapViews } from "../src/host/audio-tap.ts";

const SR = 48000;
const source = Float32Array.from({ length: BLOCK * 2 }, (_, i) => (i + 1) / (BLOCK * 2));
const audioEvent = { frame: 0, key: "source", audio: { id: "tone", asset: "tone", startFrame: 0, endFrame: source.length, src0: 0, rate: 1, srcIn: 0, loop: false, fadeIn: false, fadeOut: false } };

function core(mute = false) {
  return new EngineCore({ modules: {}, buffers: 2, output: 1, samples: { tone: { rate: SR, channels: [source] } },
    units: [{ kind: "audio", key: "source", out: 0, stretch: "rate" }, { kind: "strip", key: "track/strip", in: 0, out: 1, gainDb: -6.020599913279624, pan: 0, mute, canvasRouting: true }], params: {} }, SR);
}

describe("strip raw audio tap", () => {
  it("carries a channel strip's post-fader PCM, stays present while muted, and releases cleanly", () => {
    const engine = core(), left = new Float32Array(BLOCK), right = new Float32Array(BLOCK), ring = tapViews(createTapRing(4096)), out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    let copies = 0;
    expect(engine.tapAudio("track/strip", "pre", () => {})).toBe(false);
    expect(engine.tapAudio("track/strip", "post", (pcm, l, r, n, frame) => {
      copies++;
      left.set(pcm.subarray(l, l + n), frame);
      right.set(pcm.subarray(r, r + n), frame);
      copyTap(ring, pcm, l, r, n, frame);
    })).toBe(true);
    engine.push([audioEvent]); engine.render(0, BLOCK, out);
    expect(left).toEqual(out[0]); expect(right).toEqual(out[1]);
    const ringLeft = new Float32Array(BLOCK), ringRight = new Float32Array(BLOCK);
    expect(readTap(ring, BLOCK, ringLeft, ringRight)).toBe(true); expect(ringLeft).toEqual(left); expect(ringRight).toEqual(right);
    expect(left[BLOCK - 1]).toBeCloseTo(source[BLOCK - 1]! * 0.5, 6);

    const muted = core(true), mutedLeft = new Float32Array(BLOCK), mutedOut = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    muted.tapAudio("track/strip", "post", (pcm, l, _r, n) => mutedLeft.set(pcm.subarray(l, l + n)));
    muted.push([audioEvent]); muted.render(0, BLOCK, mutedOut);
    expect(mutedLeft).toEqual(new Float32Array(BLOCK)); expect(mutedOut[0]).toEqual(new Float32Array(BLOCK));

    engine.tapAudio("track/strip", "post"); engine.render(BLOCK, BLOCK, out);
    expect(copies).toBe(1);
  });
});
