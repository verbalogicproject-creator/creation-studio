import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EngineCore, psyPattern, type EngineEvent, type Program } from "../src/index.ts";
import { loadModules } from "../src/node/index.ts";

const SR = 48000;
const hash = (a: Float32Array[]) => createHash("sha256").update(Buffer.from(a[0]!.buffer)).update(Buffer.from(a[1]!.buffer)).digest("hex").slice(0, 16);
const render = (core: EngineCore, frames: number, chunk = 512, start = 0) => {
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(start + at, Math.min(chunk, frames - at), out, at);
  return out;
};

// kick + psybass → strips → mix bus → zita → master strip → out.
function psyProgram(): Program {
  return {
    modules: loadModules(["kick", "psybass", "zita"]),
    buffers: 5,
    output: 4,
    units: [
      { kind: "instrument", key: "kick", type: "kick", voices: 2, out: 0 },
      { kind: "instrument", key: "bass", type: "psybass", voices: 4, out: 1 },
      { kind: "clear", buf: 2 },
      { kind: "strip", key: "kick-strip", in: 0, out: 2 },
      { kind: "strip", key: "bass-strip", in: 1, out: 2, gainDb: -3 },
      { kind: "effect", key: "verb", type: "zita", in: [2], out: 3 },
      { kind: "clear", buf: 4 },
      { kind: "strip", key: "master", in: 3, out: 4 },
    ],
    params: { verb: { wet: 0.15 } },
  };
}

// Two bars at 145 BPM from the ported psy pattern.
function psyEvents(): EngineEvent[] {
  const p = psyPattern({ idPrefix: "t", bars: 2 });
  const fpb = (60 / 145) * SR;
  const ev: EngineEvent[] = [];
  for (const [key, notes] of [["kick", p.kick], ["bass", p.bass]] as const) {
    for (const n of notes) {
      ev.push({ frame: Math.round(n.start * fpb), key, midi: [0x90, key === "kick" ? 36 : 31, 110] });
      ev.push({ frame: Math.round((n.start + n.duration) * fpb), key, midi: [0x80, key === "kick" ? 36 : 31, 0] });
    }
  }
  return ev;
}

describe("engine core", () => {
  it("renders the same samples whatever the chunk size", () => {
    const frames = Math.round(SR * 1.5);
    const hashes = [128, 100, 37, 1000].map((chunk) => {
      const core = new EngineCore(psyProgram(), SR);
      core.push(psyEvents());
      return hash(render(core, frames, chunk));
    });
    expect(new Set(hashes).size).toBe(1);
  });

  it("applies a parameter change at its exact frame, effects included (F06)", () => {
    const run = (withChange: boolean) => {
      const core = new EngineCore(psyProgram(), SR);
      core.push(psyEvents());
      render(core, SR / 2, 128);
      if (withChange) core.push([{ frame: SR / 2 + 64, key: "verb", param: "level", value: -40 }]);
      return render(core, 128, 128, SR / 2);
    };
    const a = run(false), b = run(true);
    for (let k = 0; k < 64; k++) expect(b[0]![k]).toBe(a[0]![k]);
    let differs = 0;
    for (let k = 64; k < 128; k++) if (b[0]![k] !== a[0]![k]) differs++;
    expect(differs).toBeGreaterThan(50);
  });

  it("keeps a retrigger in order and ignores it once the voice was reassigned (F06)", () => {
    const core = new EngineCore({ modules: loadModules(["psybass"]), buffers: 1, output: 0, units: [{ kind: "instrument", key: "bass", type: "psybass", voices: 1, out: 0 }] }, SR);
    core.push([
      { frame: 0, key: "bass", midi: [0x90, 40, 100] },
      { frame: 10, key: "bass", midi: [0x90, 43, 100] }, // steals the only voice → retrigger at 11
      { frame: 11, key: "bass", param: "cutoff", value: 500 },
      { frame: 12, key: "bass", midi: [0x80, 43, 0] },
    ]);
    render(core, 11, 11);
    const q = core.pending();
    expect(q.map((e) => e.frame)).toEqual([...q.map((e) => e.frame)].sort((x, y) => x - y));
    expect(q[0]).toMatchObject({ frame: 11 });
    expect(() => render(core, 200, 64, 11)).not.toThrow();
  });

  it("puts voices to sleep only when silent, and panics on CC 120", () => {
    const core = new EngineCore(psyProgram(), SR);
    core.push([{ frame: 0, key: "bass", midi: [0x90, 31, 100] }, { frame: 4800, key: "bass", midi: [0x80, 31, 0] }]);
    render(core, 4800);
    expect(core.stats.activeVoices).toBe(1);
    render(core, SR, 512, 4800);
    expect(core.stats.activeVoices).toBe(0);
    const p = new EngineCore({ modules: loadModules(["psybass"]), buffers: 1, output: 0, units: [{ kind: "instrument", key: "bass", type: "psybass", voices: 2, out: 0 }], params: { bass: { sustain: 1, release: 2 } } }, SR);
    p.push([{ frame: 0, key: "bass", midi: [0x90, 40, 100] }, { frame: 2400, key: "bass", midi: [0xb0, 120, 0] }]);
    const out = render(p, 4800, 128);
    expect(Math.max(...out[0]!.subarray(1000, 2000).map(Math.abs))).toBeGreaterThan(0.01);
    expect(Math.max(...out[0]!.subarray(2500).map(Math.abs))).toBe(0);
  });

  it("mixes strips with gain, pan, mute, duck ramps and delays", () => {
    const one = (extra: EngineEvent[], strip: Partial<{ gainDb: number; pan: number; mute: boolean }> = {}, delay = 0) => {
      const units: Program["units"] = [
        { kind: "instrument", key: "bass", type: "psybass", voices: 1, out: 0 },
        ...(delay ? [{ kind: "delay" as const, key: "d", buf: 0, samples: delay }] : []),
        { kind: "clear", buf: 1 },
        { kind: "strip", key: "s", in: 0, out: 1, ...strip },
      ];
      const core = new EngineCore({ modules: loadModules(["psybass"]), buffers: 2, output: 1, units, params: { bass: { sustain: 1 } } }, SR);
      core.push([{ frame: 0, key: "bass", midi: [0x90, 40, 100] }, ...extra]);
      return render(core, 4096, 256);
    };
    const ref = one([]);
    const half = one([], { gainDb: -6.0206 });
    expect(half[0]![3000]! / ref[0]![3000]!).toBeCloseTo(0.5, 3);
    expect(Math.max(...one([], { mute: true })[0]!.map(Math.abs))).toBe(0);
    const left = one([], { pan: -1 });
    expect(Math.max(...left[1]!.map(Math.abs))).toBe(0);
    const ducked = one([{ frame: 2000, key: "s", param: "duck", value: 0.5, rampFrames: 48 }]);
    expect(ducked[0]![3000]! / ref[0]![3000]!).toBeCloseTo(0.5, 4);
    expect(ducked[0]![1999]).toBe(ref[0]![1999]);
    const late = one([], {}, 100);
    expect(late[0]![1100]).toBe(ref[0]![1000]);
  });

  it("matches the golden render (a DSP change must update goldens on purpose)", () => {
    const core = new EngineCore(psyProgram(), SR);
    core.push(psyEvents());
    const h = hash(render(core, SR * 2));
    const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "goldens.json");
    const goldens = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    if (process.env.UPDATE_GOLDENS || !goldens["psy-2bars"]) {
      goldens["psy-2bars"] = h;
      fs.writeFileSync(file, JSON.stringify(goldens, null, 2) + "\n");
    }
    expect(h).toBe(goldens["psy-2bars"]);
  });
});
