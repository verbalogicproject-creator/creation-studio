import { describe, expect, it } from "vitest";
import { Song, unroll } from "../src/index.ts";
import { AudioPlayer, type AudioPlay } from "../src/engine/audioplayer.ts";
import { compileSong } from "../src/engine/compile.ts";
import { EngineCore } from "../src/engine/core.ts";
import { songEvents } from "../src/engine/events.ts";
import { installedModules, loadModules } from "../src/node/faust.ts";
import { FLAG, RING, createShared, load, store, views } from "../src/host/ring.ts";
import { RenderAhead } from "../src/host/render-ahead.ts";
import { node, patch } from "./latency-fixtures.ts";

const SR = 48_000;
const gain = 10 ** (-6 / 20);
const samples = { take: { rate: SR, channels: [new Float32Array(4 * SR).fill(1)] } };

/** Two pieces from a slice: only the first retains the in fade and only the last the out fade. */
function song() {
  return Song.parse({
    schemaVersion: 2, id: "fades", title: "Fades", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "take", name: "Take", kind: "audio" }],
    patterns: [{ id: "loop", kind: "audio", name: "Loop", lengthBeats: 1, asset: { id: "take", provider: "test" }, channel: "take", loop: true }],
    lanes: [{ id: "L1", blocks: [
      { id: "left", pattern: "loop", start: 0, length: 2, gainDb: -6, fadeIn: { beats: 1, curve: "lin" } },
      { id: "right", pattern: "loop", start: 2, length: 2, gainDb: -6, fadeOut: { beats: 1, curve: "lin" } },
    ] }],
  });
}

function offline(s: ReturnType<typeof song>, chunk = 333) {
  const compiled = compileSong(s, installedModules());
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types), samples }, SR);
  core.push(songEvents(s, compiled, 0, 4, SR));
  const frames = 4 * SR / 2, out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return { out, compiled };
}

function ahead(s: ReturnType<typeof song>, frames: number) {
  const infos = installedModules(), v = views(createShared(65_536));
  const ra = new RenderAhead(v, { song: s, modules: loadModules(infos.keys()), infos, sampleRate: SR, chunk: 257, samples });
  Atomics.store(v.flags, FLAG.AHEAD_FRAMES, 257);
  const out: number[] = [];
  while (out.length < frames) {
    store(v, RING.READ, load(v, RING.WRITTEN));
    const from = load(v, RING.WRITTEN);
    ra.step();
    for (let i = from; i < load(v, RING.WRITTEN) && out.length < frames; i++) out.push(v.data[i & (v.cap - 1)]!);
  }
  return Float32Array.from(out);
}

describe("audio clip gain and fades", () => {
  it("keeps placement edges on every unrolled region, while the looping source follows one sliced envelope", () => {
    const s = song(), regions = unroll(s).audio;
    expect(regions.map((r) => [r.block, r.blockStart, r.blockEnd, r.gainDb])).toEqual([
      ["left", 0, 2, -6], ["left", 0, 2, -6], ["right", 2, 4, -6], ["right", 2, 4, -6],
    ]);
    const { out, compiled } = offline(s);
    const events = songEvents(s, compiled, 0, 4, SR).flatMap((e) => e.audio ? [e.audio] : []);
    expect(events[0]).toMatchObject({ gain, fade: { inFrames: SR / 2, outFrames: 0, inCurve: "lin", outCurve: "lin" }, blockStartFrame: 0, blockEndFrame: SR });
    // Mid-fade, the flat middle, and the other half of the sliced placement. The one-beat
    // pattern repeats at 0.5/1.0/1.5 seconds but has no dip at those repeated-region seams.
    for (const [frame, expected] of [[SR / 4, gain * 0.5], [3 * SR / 4, gain], [5 * SR / 4, gain], [7 * SR / 4, gain * 0.5]] as const) {
      expect(out[0]![frame]).toBeCloseTo(expected, 4);
    }
  });

  it("is bit-identical through live render-ahead and offline chunks", () => {
    const direct = offline(song(), 509).out[0]!;
    const live = ahead(song(), direct.length);
    expect(Buffer.from(live.buffer)).toEqual(Buffer.from(direct.buffer));
  });

  it("changes gain on an active voice in place rather than adding a restart voice", () => {
    const player = new AudioPlayer(samples, SR);
    const play: AudioPlay = { id: "clip", asset: "take", startFrame: 0, endFrame: SR, src0: 0, srcIn: 0, rate: 1, loop: false, fadeIn: false, fadeOut: false, gain: 1 };
    player.play(play, 0);
    player.reconcile([{ ...play, gain: 0.25 }], 128);
    expect(player.activeVoices).toBe(1);
    const out = new Float32Array(2);
    player.render(out, 0, 1, 0, 1, 128);
    expect(out[0]).toBeCloseTo(0.25, 6);
  });
});

// Grok, pre-G06 review: where a clip fade covers an edge, the 5 ms click ramp must not multiply it.
describe("a clip fade alone shapes its edge", () => {
  it("the first sample of a faded-in clip and the last of a faded-out one follow the curve, with no extra click ramp", () => {
    const { out } = offline(song());
    const inFrames = SR / 2, last = 4 * SR / 2 - 1;
    expect(out[0]![0]!).toBeCloseTo(gain * (1 / (inFrames + 1)), 7);
    expect(out[0]![last]!).toBeCloseTo(gain * (1 / (inFrames + 1)), 7);
  });
});

describe("one output guard per path (Grok, pre-G06 review)", () => {
  it("a song with a master limiter gets no graph guard in playback and exactly one in an export", () => {
    const s = Song.parse({ ...song(), master: { inserts: patch(node("lim", "limiter")) } });
    const guards = (c: ReturnType<typeof compileSong>) => c.program.units.filter((u) => u.kind === "effect" && u.key === "@output/limiter").length;
    expect(guards(compileSong(s, installedModules()))).toBe(0);
    expect(guards(compileSong(s, installedModules(), { outputGuard: true }))).toBe(1);
  });
});
