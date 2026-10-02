// The live engine of an armed channel takes control and macro nodes too (A16): a node slot belongs to every armed channel, and with the engine's
// controls on the live engine evaluates the control's cables itself.
import { describe, expect, it } from "vitest";
import { buildLiveProgram, createShared, LIVE_NOTE, LivePlayer, NODE_KEY, pushLiveNote, Song, views, writeParam } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const mod = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });

function song(cabled: boolean) {
  return Song.parse({
    schemaVersion: 1, id: "n", title: "N", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [
      { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [mod("inst", "psybass", { cutoff: 400, reso: 0.3, env_amount: 0, sustain: 1 })] } },
      { id: "lead", name: "Lead", kind: "instrument", instrument: { nodes: [mod("inst", "psybass", { cutoff: 400 })] } },
    ],
    surface: { controls: [{ id: "s1", type: "slider", x: 0, y: 0, value: 0 }], pages: 1 },
    connections: cabled ? [
      { id: "c1", source: { kind: "control", ref: "s1" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 200, max: 6000, mode: "set" },
      { id: "c2", source: { kind: "control", ref: "s1" }, target: { kind: "instrument", channel: "lead", param: "cutoff" }, min: 200, max: 6000, mode: "set" },
    ] : [],
  });
}

function run(engine: boolean, value: number, cabled = true) {
  const infos = installedModules();
  const v = views(createShared(65536));
  const built = buildLiveProgram(song(cabled), "bass", infos, loadModules(infos.keys()), { binds: [{ slot: 0, key: NODE_KEY, param: "control:s1" }] })!;
  expect(built.live.binds).toEqual([{ slot: 0, key: NODE_KEY, param: "control:s1" }]); // a node slot belongs to every armed channel
  const player = new LivePlayer(v, SR);
  player.setEngineControls(engine);
  writeParam(v, 0, value);
  player.arm(built.live);
  pushLiveNote(v, LIVE_NOTE.ON, 45, 100);
  const all: number[] = [];
  for (let q = 0; q < 60; q++) { const out = [new Float32Array(128), new Float32Array(128)]; player.process(out, 128, 1); all.push(...out[0]!); }
  return { x: Float32Array.from(all), player };
}
const bright = (x: Float32Array) => { let d = 0, e = 1e-20; for (let k = 2000; k < x.length; k++) { d += (x[k]! - x[k - 1]!) ** 2; e += x[k]! ** 2; } return Math.sqrt(d / e); };

describe("the live engine of an armed channel (A16)", () => {
  it("keeps the cables into its own targets and drops those of the other channel", () => {
    const infos = installedModules();
    const built = buildLiveProgram(song(true), "bass", infos, loadModules(infos.keys()))!;
    expect(built.compiled.program.bay?.rows.map((r) => r.id)).toEqual(["c1"]);
    expect(built.compiled.program.bay?.nodes).toEqual([{ key: "control:s1", value: 0 }]);
  });
  it("with the engine's controls on, a control moved before arming opens the cutoff in the live engine; off, the page's cables stay the page's", () => {
    const on = run(true, 1), off = run(false, 1), none = run(true, 1, false);
    expect(on.player.core!.appliedValue("bass/inst", "cutoff")).toBeCloseTo(6000, 0);
    expect(bright(on.x)).toBeGreaterThan(1.3 * bright(off.x));
    expect(Array.from(off.x).every((v, i) => v === none.x[i])).toBe(true); // off: exactly as if there were no cable
  });
  it("the armed channel's engine reads the control's value back too", () => {
    expect(run(true, 0.25).player.core!.appliedValue(NODE_KEY, "control:s1")).toBeCloseTo(0.25, 6);
  });
});
