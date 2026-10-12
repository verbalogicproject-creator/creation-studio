import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EngineCore, parsePsyfxSeq, seedOf, moduleSpec, type Program } from "../../synth/src/index.ts";
import { buildLiveProgram, LivePlayer, pushLiveNote, LIVE_NOTE } from "../../synth/src/host/live.ts";
import { createShared, views, store, load, RING, FLAG } from "../../synth/src/host/ring.ts";
import { RenderAhead } from "../../synth/src/host/render-ahead.ts";
import { fx2Song } from "../scripts/audition-psyfxseq.ts";
import { loadModuleCode, installedModules, wamDir } from "../../synth/src/node/faust.ts";
import { psyfxProgram, renderPsyfx, SR } from "../scripts/audition-psyfx.ts";
const pitch = [0, 12, -7, 24, -12, 7, 0, 19, -24, 5, 12, 0, 7, -5, 24, 0];
const pattern = parsePsyfxSeq({ swing: 0.3, lanes: { pitch, filter: pitch.map((_, i) => i / 15), fx: pitch.map((_, i) => 1 - i / 15),
  gate: pitch.map((_, i) => i % 4 === 3 ? 0 : 1), prob: pitch.map((_, i) => i % 3 ? 1 : 0.5) } });
const params = { mode: 4, white: 0, pink: 0, tone: 0.8, tone_shape: 0, pitch_start: 0, pitch_end: 0,
  cutoff_start: 1000, cutoff_end: 1000, amp_start: 1, amp_end: 1, seq_on: 1, seq_swing: 0.3,
  mod1_source: 5, mod1_dest: 0, mod1_amount: 1, mod2_source: 6, mod2_dest: 1, mod2_amount: 0.6,
  mod3_source: 7, mod3_dest: 3, mod3_amount: 0.5, phaser: 0.35 };
function program(): Program {
  const p = psyfxProgram(params, 1);
  const unit = p.units[0];
  if (unit?.kind !== "instrument") throw new Error("instrument required");
  unit.seq = { pattern, seed: seedOf("42:i") };
  p.seqClock = { tempo: [{ beat: 0, bpm: 145 }], loop: { enabled: false, start: 0, end: 4 } };
  return p;
}
function render(p = program(), chunk = 128, seconds = 4 * 60 / 145) {
  const frames = Math.round(seconds * SR), out = [new Float32Array(frames), new Float32Array(frames)];
  const core = new EngineCore(p, SR); core.push([{ frame: 0, key: "i", midi: [0x90, 60, 110] }]);
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return out;
}
const hash = (a: Float32Array[]) => createHash("sha256").update(Buffer.from(a[0]!.buffer)).update(Buffer.from(a[1]!.buffer)).digest("hex");
describe("FX2 voice integration", () => {
  it("16-step golden is exact across chunk sizes, with finite normal audio", () => {
    const a = render();
    for (const c of a) for (const x of c) { expect(Number.isFinite(x)).toBe(true); expect(x === 0 || Math.abs(x) >= 1.17549435e-38).toBe(true); }
    for (const chunk of [37, 100, 4096]) expect(hash(render(program(), chunk))).toBe(hash(a));
    const file = path.resolve(import.meta.dirname, "goldens/psyfxseq.json");
    const golden = { sha256: hash(a) };
    if (process.env.UPDATE_GOLDENS === "1") { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(golden, null, 2) + "\n"); }
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual(golden);
  });
  it("fresh at beat 8 writes the same lanes as continuous playback (not DSP smoothing history)", () => {
    const p = program(), frame = Math.round(8 * 60 / 145 * SR);
    const played = new EngineCore(p, SR), fresh = new EngineCore(program(), SR);
    const out = [new Float32Array(128), new Float32Array(128)];
    for (let at = 0; at < frame; at += 100) played.render(at, Math.min(100, frame - at), [new Float32Array(100), new Float32Array(100)]);
    played.render(frame, 1, out); fresh.render(frame, 1, out);
    for (const lane of ["pitch", "filter", "fx", "gate"]) expect(fresh.appliedValue("i", `seq_value_${lane}`)).toBe(played.appliedValue("i", `seq_value_${lane}`));
  });
  it("live timing edits, loop seams and export offsets use the song frame", () => {
    const p = program();
    p.seqClock = { tempo: [{ beat: 0, bpm: 120 }], loop: { enabled: true, start: 1, end: 2 } };
    const core = new EngineCore(p, SR), out = [new Float32Array(1), new Float32Array(1)];
    const check = (frame: number, pitch: number) => { core.render(frame, 1, out); expect(core.appliedValue("i", "seq_value_pitch")).toBe(pitch); };
    check(0, 0);
    check(6000, 0); // the odd 1/16 step is delayed by swing
    check(7800, 12);
    core.push([{ frame: 12000, key: "i", param: "seq_rate", value: 1 }]);
    check(12000, 0); // now a swung 1/8
    check(15600, 12);
    check(48000, -7); // loop end wraps to beat 1 (step 2 at 1/8)
    const fresh = new EngineCore(program(), SR);
    fresh.setBayClock(7800);
    fresh.render(0, 1, out);
    expect(fresh.appliedValue("i", "seq_value_pitch")).toBe(12);
    fresh.setSeqClockOffset(0); fresh.setSeqTempo([{ beat: 0, bpm: 60 }]);
    fresh.render(7800, 1, out);
    expect(fresh.appliedValue("i", "seq_value_pitch")).toBe(0);
  });

  it("rest and probability-zero steps reach exact silence after the finite gate ramp", () => {
    const p = program(); const unit = p.units[0]!;
    if (unit.kind !== "instrument") throw new Error("instrument required");
    unit.seq!.pattern = parsePsyfxSeq({ lanes: { gate: [1, 0, 1, 1], prob: [1, 1, 0, 1] } });
    p.params!.i!.seq_swing = 0;
    const a = render(p);
    const fpb = 60 / 145 * SR;
    for (const c of a) for (let at = Math.round(0.25 * fpb) + 250; at < Math.round(0.75 * fpb); at++) expect(c[at]).toBe(0);
    expect(a[0]!.slice(1000, 3000).some((x) => Math.abs(x) > 1e-4)).toBe(true);
  });
  it("all three new sources work in every slot and glide a held note's step change", () => {
    const base = { ...params, seq_on: 1, mod1_amount: 0, mod2_amount: 0, mod3_amount: 0 };
    const note = [{ start: 0, duration: 0.35, pitch: 60 }];
    const ref = renderPsyfx(base, 0.35, note);
    for (let slot = 1; slot <= 4; slot++) for (const [source, lane, value] of [[5, "pitch", 24], [6, "filter", 1], [7, "fx", 1]] as const) {
      const a = renderPsyfx({ ...base, [`mod${slot}_source`]: source, [`mod${slot}_dest`]: 1, [`mod${slot}_amount`]: 0.5 }, 0.35, note,
        [{ frame: 9600, key: "i", param: `seq_value_${lane}`, value }]);
      expect(hash(a)).not.toBe(hash(ref));
      for (const c of a) {
        let jump = 0;
        for (let i = 9500; i < 10500; i++) jump = Math.max(jump, Math.abs(c[i]! - c[i - 1]!));
        expect(jump).toBeLessThan(0.08); // click guard, not a measured golden level
      }
    }
  });
  it("a note started on a rest after the voice slept stays silent (the gate follower starts at the lane)", () => {
    const base = { ...params, seq_on: 1, mod1_amount: 0, mod2_amount: 0, mod3_amount: 0 };
    // One voice: the first note ends, the voice sleeps through the step change to a rest, the next note starts on the rest.
    const notes = [{ start: 0, duration: 0.05, pitch: 60 }, { start: 0.5, duration: 0.2, pitch: 60 }];
    const a = renderPsyfx(base, 0.8, notes, [{ frame: Math.round(0.3 * SR), key: "i", param: "seq_value_gate", value: 0 }], 1);
    const from = Math.round(0.5 * SR);
    for (const c of a) {
      let peak = 0;
      for (let i = from; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]!));
      expect(20 * Math.log10(Math.max(1e-30, peak))).toBeLessThan(-90);
    }
    // The first note did sound, so the silence is the rest and not a dead voice.
    expect(a[0]!.slice(0, 2400).some((x) => Math.abs(x) > 1e-3)).toBe(true);
  });
  it("lane edits reach render-ahead without a new epoch or losing the held note", () => {
    const song = fx2Song(true);
    const seq = parsePsyfxSeq({ lanes: { gate: Array(16).fill(1), prob: Array(16).fill(1) } });
    song.channels[0]!.instrument!.nodes[0]!.state.data.seq = seq;
    const v = views(createShared(65536));
    const worker = new RenderAhead(v, { song, modules: { psyfx: loadModuleCode("psyfx") }, infos: installedModules(), sampleRate: SR });
    worker.step();
    const epoch = Atomics.load(v.flags, FLAG.EPOCH);
    const next = structuredClone(song);
    next.channels[0]!.instrument!.nodes[0]!.state.data.seq = { ...seq, lanes: { ...seq.lanes, pitch: Array(16).fill(24) } };
    expect(worker.setSong(next)).toEqual({ rebuild: false, restarted: false });
    expect(Atomics.load(v.flags, FLAG.EPOCH)).toBe(epoch);
    const start = load(v, RING.WRITTEN);
    store(v, RING.READ, start); worker.step();
    expect(worker.appliedValue("fx/voice", "seq_value_pitch")).toBe(24);
    expect(v.data.slice(start, load(v, RING.WRITTEN)).some((x) => Math.abs(x) > 1e-4)).toBe(true);
  });

  it("the light live host follows the audible position and song loop while a note is held", () => {
    const song = fx2Song(true);
    song.loop = { enabled: true, start: 1, end: 2 };
    const v = views(createShared(65536));
    const built = buildLiveProgram(song, "fx", installedModules(), { psyfx: loadModuleCode("psyfx") })!;
    const live = new LivePlayer(v, SR); live.arm(built.live);
    Atomics.store(v.flags, FLAG.STATE, 2);
    pushLiveNote(v, LIVE_NOTE.ON, 60, 110);
    const rest = Math.round(0.9 * 60 / 145 * SR);
    let out = [new Float32Array(128), new Float32Array(128)];
    for (let i = 0; i < 4; i++) {
      store(v, RING.SONG_FRAME, rest + i * 128);
      out = [new Float32Array(128), new Float32Array(128)]; live.process(out, 128, 1);
    }
    expect(out[0]!.every((x) => x === 0)).toBe(true);
    for (let i = 0; i < 8; i++) {
      store(v, RING.SONG_FRAME, Math.round(2 * 60 / 145 * SR) + i * 128);
      out = [new Float32Array(128), new Float32Array(128)]; live.process(out, 128, 1);
    }
    expect(out[0]!.some((x) => Math.abs(x) > 1e-4)).toBe(true); // loop wraps to active step 4
  });

  it("controls are real specs and lane values are hidden/hostOwned", () => {
    const d = JSON.parse(fs.readFileSync(path.join(wamDir, "psyfx/descriptor.json"), "utf8"));
    const s = moduleSpec("psyfx", d);
    for (const id of ["seq_on", "seq_steps", "seq_rate", "seq_swing"]) expect(s.params.find((p) => p.name === id)?.caps.editable).toBe(true);
    for (const lane of ["pitch", "filter", "fx", "gate"]) expect(s.params.find((p) => p.name === `seq_value_${lane}`)?.caps.hostOwned).toBe(true);
  });
});
