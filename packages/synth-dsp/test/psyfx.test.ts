// FX1 contracts through the DAW's offline engine. No measured CPU/level goldens.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error faustwasm ships this JS helper without declarations.
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { moduleSpec, applyCommands, compileSong, songEvents } from "@creation-studio/synth";
import { loadModuleCode, installedModules, wamDir } from "../../synth/src/node/faust.ts";
import type { ModuleCode } from "../../synth/src/engine/core.ts";
import { audioLevel, renderPsyfx, SR } from "../scripts/audition-psyfx.ts";
import { spectralCentroid, rms } from "../scripts/audition-lib.ts";
import { LAYOUTS } from "../../plugin-ui/src/layouts/index.ts";
import { faceOf } from "../../plugin-ui/src/manifest.ts";
import { PRESETS_NOT_YET } from "../../plugin-ui/src/gates.ts";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";
import { addTrackCommands } from "../../../apps/web/src/pages/Synth/addtrack.ts";

const desc = JSON.parse(fs.readFileSync(path.join(wamDir, "psyfx/descriptor.json"), "utf8"));
const musical = desc.parameters.filter((p: { hidden?: boolean }) => !p.hidden) as { name: string; min: number; max: number; default: number }[];
const dryParams = { phaser: 0, flanger: 0, chorus: 0, shifter: 0, comb_vox: 0 };
const note = (duration: number, start = 0, pitch = 60) => ({ start, duration, pitch });
let bypassCode: ModuleCode;
let scratch: string;

beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "cs-psyfx-test-"));
  const dspDir = path.resolve(import.meta.dirname, "../dsp");
  const source = fs.readFileSync(path.join(dspDir, "psyfx.dsp"), "utf8")
    .replace(/^import\("(\w+\.lib)"\);[ \t]*$/gm, (whole, lib: string) => lib === "stdfaust.lib" ? whole : fs.readFileSync(path.join(dspDir, lib), "utf8"))
    .replace(/^chain\(side\) = .*;$/m, "chain(side, x) = x;");
  const file = path.join(scratch, "psyfx-bypass.dsp");
  fs.writeFileSync(file, source);
  await faust2wasmFiles(file, scratch, ["-ftz", "2"], true);
  bypassCode = { module: new WebAssembly.Module(fs.readFileSync(path.join(scratch, "dsp-module.wasm"))),
    meta: JSON.parse(fs.readFileSync(path.join(scratch, "dsp-meta.json"), "utf8")) };
}, 120000);
afterAll(() => { if (scratch) fs.rmSync(scratch, { recursive: true, force: true }); });

function assertAudio(audio: Float32Array[], bound = 6) {
  for (const channel of audio) {
    expect(channel.every(Number.isFinite)).toBe(true);
    expect(channel.reduce((m, x) => Math.max(m, Math.abs(x)), 0)).toBeLessThan(bound);
  }
}
const difference = (a: Float32Array[], b: Float32Array[]) => {
  let delta = 0;
  for (let c = 0; c < 2; c++) for (let i = 0; i < a[c]!.length; i++) delta = Math.max(delta, Math.abs(a[c]![i]! - b[c]![i]!));
  return delta;
};

describe("Psy FX audio", () => {
  it.each([0, 1, 2, 3, 4])("mode %i sounds and stays bounded at min/max controls", (mode) => {
    const defaults = renderPsyfx({ mode, length: 0.0625, zap_ms: 50 }, 0.3, [note(0.15)]);
    assertAudio(defaults);
    expect(audioLevel(defaults).peakDbFS).toBeGreaterThan(-100);
    for (const edge of ["min", "max"] as const) {
      const params = Object.fromEntries(musical.map((p) => [p.name, p[edge]]));
      assertAudio(renderPsyfx({ ...params, mode }, 0.4, [note(0.2, 0, edge === "min" ? 0 : 127)]));
    }
  });

  it("all nine filter modes stay finite at high resonance, drive and feedback", () => {
    for (let filter_mode = 0; filter_mode <= 8; filter_mode++) for (const feedback of [-0.95, 0.95]) {
      assertAudio(renderPsyfx({ mode: 4, filter_mode, reso: 1, drive: 24, feedback, level: 6,
        white: 1, pink: 1, crackle: 1, tone: 1, ring: 1, sub: 1, tone_shape: 2,
        cutoff_start: 20, cutoff_end: 20000, length: 0.0625,
        phaser: 1, flanger: 1, chorus: 1, shifter: 1, comb_vox: 1, tail_mode: filter_mode % 2,
        fx_depth_start: 1, fx_depth_end: 1 }, 1.5, [note(1)]));
    }
  });

  it("each musical control's endpoints stay finite with the other sources sounding", () => {
    for (const p of musical) for (const value of [p.min, p.max]) {
      assertAudio(renderPsyfx({ mode: 4, white: 0.5, pink: 0.5, crackle: 0.5, tone: 0.5, ring: 0.5,
        sub: 0.5, phaser: 0.5, flanger: 0.5, chorus: 0.5, shifter: 0.5, comb_vox: 0.5,
        fx_depth_start: 1, fx_depth_end: 1, [p.name]: value }, 0.12, [note(0.1)]));
    }
  });

  it.each([0, 1])("mode %i has the expected centroid direction", (mode) => {
    const duration = 240 / 145;
    const audio = renderPsyfx({ mode, length: 1, white: 1, pink: 0, tone: 0, reso: 0.1,
      amp_start: 1, amp_end: 1, ...dryParams }, duration + 0.2, [note(duration + 0.1)])[0]!;
    const centroid = (lo: number, hi: number) => spectralCentroid(audio.subarray(Math.round(lo * duration * SR), Math.round(hi * duration * SR)));
    const early = centroid(0.08, 0.28), late = centroid(0.72, 0.92);
    if (mode === 0) expect(late).toBeGreaterThan(early * 1.3);
    else expect(early).toBeGreaterThan(late * 1.3);
  });

  it("explicit Downlifter endpoints can make an upward sweep", () => {
    const duration = 240 / 145;
    const audio = renderPsyfx({ mode: 1, length: 1, white: 1, pink: 0, tone: 0, reso: 0.1,
      cutoff_start: 250, cutoff_end: 14000, amp_start: 1, amp_end: 1 }, duration, [note(duration)])[0]!;
    expect(spectralCentroid(audio.subarray(Math.round(duration * SR * 0.7))))
      .toBeGreaterThan(spectralCentroid(audio.subarray(0, Math.round(duration * SR * 0.3))) * 1.3);
  });

  it("the pink source rolls off more high-frequency energy than white", () => {
    const params = { mode: 4, tone: 0, filter_mode: 1, cutoff_start: 20, cutoff_end: 20, amp_start: 1, amp_end: 1 };
    const white = renderPsyfx({ ...params, white: 1, pink: 0 }, 1, [note(1)])[0]!;
    const pink = renderPsyfx({ ...params, white: 0, pink: 1 }, 1, [note(1)])[0]!;
    expect(spectralCentroid(pink)).toBeLessThan(spectralCentroid(white) * 0.65);
  });

  it.each([90, 145, 180])("a 1-bar shot ends on the host tempo (%i BPM) plus release", (bpm) => {
    const end = 240 / bpm, release = 0.08;
    const audio = renderPsyfx({ bpm, length: 1, release, white: 0, pink: 0, tone: 1, tone_shape: 0,
      pitch_start: 0, pitch_end: 0, cutoff_start: 18000, cutoff_end: 18000, amp_start: 1, amp_end: 1 }, end + 0.3, [note(end + 0.3)])[0]!;
    expect(rms(audio, end - 0.2, end - 0.05)).toBeGreaterThan(0.005);
    expect(rms(audio, end + release + 0.02, end + 0.25)).toBeLessThan(1e-6);
    expect(rms(audio, end, end + release * 0.4)).toBeGreaterThan(0.001);
  });

  it("early note-off releases from the current level and Texture keeps looping", () => {
    const audio = renderPsyfx({ mode: 4, length: 0.25, release: 0.1, white: 0, pink: 0, tone: 1,
      amp_start: 1, amp_end: 1 }, 1.6, [note(1.3)])[0]!;
    expect(rms(audio, 0.9, 1.2)).toBeGreaterThan(0.001);
    expect(rms(audio, 1.32, 1.36)).toBeGreaterThan(0.0001);
    expect(rms(audio, 1.43, 1.59)).toBeLessThan(1e-6);
  });

  it("all zero amounts equal a separately compiled chain bypass", () => {
    const params = { mode: 4, length: 0.25, ...dryParams, fx_depth_start: 1, fx_depth_end: 1,
      tail_mode: 1, feedback: 0.95, shift_hz: 2500 };
    const notes = [note(0.7)];
    const dry = renderPsyfx(params, 0.9, notes);
    const bypass = renderPsyfx(params, 0.9, notes, [], 4, bypassCode);
    expect(difference(dry, bypass)).toBeLessThan(1e-6);
  });

  it("FX amounts scaled by zero depth are the chain bypass", () => {
    const params = { mode: 4, phaser: 1, flanger: 1, chorus: 1, shifter: 1, comb_vox: 1,
      fx_depth_start: 0, fx_depth_end: 0 };
    expect(difference(renderPsyfx(params, 0.5, [note(0.4)]), renderPsyfx(params, 0.5, [note(0.4)], [], 4, bypassCode))).toBeLessThan(1e-6);
  });

  it.each([0, 2, 3, 4])("mode %i voice-steal retrigger has a bounded delta", (mode) => {
    // Force the SAME voice to retrigger while sounding, including the sub reset.
    const audio = renderPsyfx({ mode, zap_ms: 1000, length: 1, white: 0, pink: 0, tone: 0.8,
      tone_shape: 0, sub: 1, ring: 0.2, cutoff_start: 18000, cutoff_end: 18000,
      amp_start: 1, amp_end: 1, level: -6 }, 0.5, [note(0.4), note(0.2, 0.2, 72)], [], 1);
    for (const channel of audio) {
      let delta = 0;
      for (let i = Math.round(0.199 * SR); i < Math.round(0.203 * SR); i++) delta = Math.max(delta, Math.abs(channel[i]! - channel[i - 1]!));
      expect(delta).toBeLessThan(0.08);
    }
  });

  it("two LFOs and all matrix destinations can move the sound", () => {
    const base = { mode: 4, length: 1, white: 0.3, crackle: 1, tone: 0.4, ring: 0.8, phaser: 0.6, reso: 0.3,
      fx_depth_start: 0.5, fx_depth_end: 0.5, amp_start: 0.5, amp_end: 0.5, lfo1_rate: 6, lfo2_rate: 4 };
    const ref = renderPsyfx(base, 0.4, [note(0.4)]);
    for (let mod1_dest = 0; mod1_dest < 8; mod1_dest++) {
      const changed = renderPsyfx({ ...base, mod1_source: mod1_dest % 2, mod1_dest, mod1_amount: 0.75 }, 0.4, [note(0.4)]);
      expect(difference(ref, changed), `destination ${mod1_dest}`).toBeGreaterThan(1e-5);
      assertAudio(changed);
    }
  });

  it("all four slots accept every source, including synced sample-and-hold", () => {
    const base = { mode: 4, length: 0.25, cutoff_start: 1200, cutoff_end: 1200, lfo1_shape: 4,
      lfo1_sync: 5, lfo2_shape: 3, lfo2_sync: 7 };
    const ref = renderPsyfx(base, 0.3, [note(0.3)]);
    for (let slot = 1; slot <= 4; slot++) for (let source = 0; source <= 4; source++) {
      const changed = renderPsyfx({ ...base, [`mod${slot}_source`]: source,
        [`mod${slot}_dest`]: 1, [`mod${slot}_amount`]: 0.5 }, 0.3, [note(0.3)]);
      expect(difference(ref, changed), `slot ${slot}, source ${source}`).toBeGreaterThan(1e-5);
      assertAudio(changed);
    }
  });

  it("renders deterministically through the same four-voice offline engine", () => {
    const params = { mode: 4, mod1_source: 4, mod1_dest: 1, mod1_amount: 0.7, crackle: 0.6, phaser: 0.4 };
    const notes = [note(0.2), note(0.2, 0.05, 67), note(0.2, 0.1, 72), note(0.2, 0.15, 76)];
    expect(difference(renderPsyfx(params, 0.5, notes), renderPsyfx(params, 0.5, notes))).toBe(0);
  });
});

describe("Psy FX host and face", () => {
  it("registers a four-voice instrument, cablable music controls, a complete layout and shipped Sounds", () => {
    const code = loadModuleCode("psyfx");
    const spec = moduleSpec("psyfx", desc, { inputs: code.meta.inputs, outputs: code.meta.outputs });
    expect(desc.version).toBe("0.2.0"); expect(desc.faustMeta.voices).toBe(4); expect(desc.isInstrument).toBe(true);
    const layout = LAYOUTS.psyfx!;
    const placed = new Set(layout.plates.flatMap((p) => (p.items ?? []).map((i) => i.param)));
    for (const p of musical) {
      expect(placed.has(p.name), p.name).toBe(true);
      const param = spec.params.find((param) => param.name === p.name)!;
      expect(param.caps.editable, p.name).toBe(true);
      expect(param.caps.cablable, p.name).toBe(param.control === "continuous");
    }
    expect(faceOf("psyfx")?.face).toBe("custom"); expect(PRESETS_NOT_YET).not.toContain("psyfx");
  });

  it("adds one four-bar note and sends the song's tempo to the instrument", () => {
    const base = psyTemplate();
    const song = applyCommands(base, addTrackCommands(base, "psyfx")!).song;
    const channel = song.channels.at(-1)!;
    const pattern = song.patterns.at(-1)!;
    expect(pattern.kind).toBe("midi");
    if (pattern.kind !== "midi") throw new Error("Expected MIDI");
    expect(pattern.lengthBeats).toBe(16);
    expect(pattern.notes[channel.id]).toHaveLength(1);
    expect(pattern.notes[channel.id]![0]!.duration).toBe(16);
    const compiled = compileSong(song, installedModules());
    const events = songEvents(song, compiled, 0, 16, SR);
    expect(events.find((e) => e.key === compiled.channels[channel.id]!.instrument && e.param === "bpm")?.value).toBe(song.tempo[0]!.bpm);
  });
});
