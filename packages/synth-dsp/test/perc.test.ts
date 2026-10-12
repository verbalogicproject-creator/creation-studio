import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error untyped Faust helper
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { applyCommands, compileSong, songEvents } from "@creation-studio/synth";
import { installedModules, loadModuleCode } from "../../synth/src/node/faust.ts";
import type { ModuleCode } from "../../synth/src/engine/core.ts";
import { noteEvents, percProgram, renderPerc, renderProgram, SR } from "../scripts/perc-render.ts";
import { rms, spectralCentroid } from "../scripts/audition-lib.ts";
import { addTrackCommands } from "../../../apps/web/src/pages/Synth/addtrack.ts";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";
let scratch: string, envelopeCode: ModuleCode;
beforeAll(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "perc-test-"));
  const source = fs.readFileSync(path.resolve(import.meta.dirname, "../dsp/perc.dsp"), "utf8").replace(/^process = .*;$/m, "process = aenv * choke * (1 + 1e-8 * (freq + gain + chokeGroup)) <: _, _;");
  const file = path.join(scratch, "envelope.dsp"); fs.writeFileSync(file, source);
  await faust2wasmFiles(file, scratch, ["-ftz", "2"], true);
  envelopeCode = { module: new WebAssembly.Module(fs.readFileSync(path.join(scratch, "dsp-module.wasm"))), meta: JSON.parse(fs.readFileSync(path.join(scratch, "dsp-meta.json"), "utf8")) };
}, 120000);
afterAll(() => fs.rmSync(scratch, { recursive: true, force: true }));
const note = { start: 0, duration: 60, velocity: 1 };
const difference = (a: Float32Array, b: Float32Array) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i]!)), 0);

describe("Perc one-shots", () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7])("model %i sounds and has finite, bounded 60 s extreme tails without float32 subnormals", (model) => {
    for (const [high, mix] of [[false, 0], [true, 0], [true, 1]] as const) {
      const x = renderPerc({ model, tune: high ? 24 : -24, decay: high ? 3 : 0.015, tone: high ? 18000 : 300,
        metal: high ? 1 : 0, snap: 1, noise_mix: mix, level: 6, pan_spread: 1, choke_group: 0 }, 60, [note]);
      for (const channel of x) {
        expect(channel.every((v) => Number.isFinite(v) && Math.abs(v) < 12 && (v === 0 || Math.abs(v) >= 1.17549435e-38))).toBe(true);
        expect(channel.subarray(10 * SR).every((v) => v === 0)).toBe(true);
      }
    }
    const x = renderPerc({ model, noise_mix: 0.5 }, 0.4, [note]);
    expect(rms(x[0]!, 0, 0.2)).toBeGreaterThan(1e-5);
  });
  it("retrigger attacks integrate from the current level and a choke reaches exact zero in 3 ms", () => {
    const x = renderPerc({ decay: 0.3, choke_group: 0 }, 0.25, [note], [
      { frame: 3600, key: "i", param: "retrig", value: 100 },
      { frame: 7200, key: "i", param: "choke_on", value: 1 },
    ], 1, envelopeCode)[0]!;
    expect(x[3600]!).toBeGreaterThanOrEqual(x[3599]!);
    expect(Math.abs(x[3600]! - x[3599]!)).toBeLessThanOrEqual(1 / (0.001 * SR) + 1e-6);
    expect(x[7200]!).toBeLessThan(x[7199]!);
    expect(Math.abs(x[7200]! - x[7199]!)).toBeLessThan(1 / (0.003 * SR) + 1e-3);
    expect(x.subarray(7200 + 145).every((v) => v === 0)).toBe(true);
  });
  it("a new node chokes a released open-hat tail only in the same nonzero group", () => {
    const make = (closedGroup: number) => ({ ...percProgram({ model: 3, decay: 1, choke_group: 1 }), buffers: 2,
      units: [
        { kind: "instrument" as const, key: "i", type: "perc", voices: 4, out: 0 },
        { kind: "instrument" as const, key: "closed", type: "perc", voices: 4, out: 1 },
      ], params: { i: { model: 3, decay: 1, choke_group: 1 }, closed: { model: 0, decay: 0.04, choke_group: closedGroup } } });
    const events = noteEvents([{ start: 0, duration: 0.02 }, { key: "closed", start: 0.1 }]);
    const same = renderProgram(make(1), 0.4, events)[0]!, different = renderProgram(make(2), 0.4, events)[0]!, off = renderProgram(make(0), 0.4, events)[0]!;
    expect(same.subarray(Math.round(0.104 * SR)).every((x) => x === 0)).toBe(true);
    expect(rms(different, 0.15, 0.3)).toBeGreaterThan(1e-5);
    expect(off).toEqual(different);
  });
  it("velocity controls level and brightness, tone opens upward, pan stays balanced", () => {
    const low = renderPerc({ model: 1 }, 0.3, [{ ...note, velocity: 0.3 }])[0]!, high = renderPerc({ model: 1 }, 0.3, [note])[0]!;
    expect(rms(high, 0, 0.1)).toBeGreaterThan(rms(low, 0, 0.1) * 2);
    expect(spectralCentroid(high)).toBeGreaterThan(spectralCentroid(low));
    const dark = renderPerc({ model: 1, tone: 1500 }, 0.3, [note])[0]!, bright = renderPerc({ model: 1, tone: 14000 }, 0.3, [note])[0]!;
    expect(spectralCentroid(bright)).toBeGreaterThan(spectralCentroid(dark));
    const mono = renderPerc({ pan_spread: 0 }, 0.3, [note]); expect(mono[0]).toEqual(mono[1]);
    const wide = renderPerc({ pan_spread: 1 }, 0.3, [{ ...note, pitch: 60 }]); expect(difference(wide[0]!, wide[1]!)).toBeGreaterThan(1e-5);
  });
  it("sync ends inside the 1/16 at both tempo extremes and tempo events reach the instrument", () => {
    for (const bpm of [70, 145, 250]) {
      const x = renderPerc({ sync: 1, sync_decay: 1, bpm, choke_group: 0 }, 0.5, [note], [], 1, envelopeCode)[0]!;
      expect(x.subarray(Math.ceil(15 / bpm * SR) + 2).every((v) => v === 0)).toBe(true);
    }
    const song = applyCommands(psyTemplate(), addTrackCommands(psyTemplate(), "perc")!).song;
    song.tempo = [{ beat: 0, bpm: 121 }, { beat: 2, bpm: 180 }];
    const compiled = compileSong(song, installedModules());
    const key = `${song.channels.at(-1)!.id}/inst`;
    expect(songEvents(song, compiled, 0, 4, SR).filter((e) => e.key === key && e.param === "bpm").map((e) => e.value)).toEqual([121, 180]);
  });
  it("fast repeated hats and four overlapping voices are sample-identical across event-span chunks", () => {
    const notes = Array.from({ length: 40 }, (_, i) => ({ start: i * 0.0067, duration: 0.12, pitch: 42 + i % 5, velocity: [1, 0.3, 0.6][i % 3] }));
    const program = percProgram({ choke_group: 0, decay: 0.6 });
    const events = noteEvents(notes);
    expect(renderProgram(program, 0.9, events, [1, 17, 128, 63])).toEqual(renderProgram(program, 0.9, events));
  });
});
