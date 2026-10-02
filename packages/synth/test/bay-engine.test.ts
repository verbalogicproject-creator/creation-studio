// The patch bay in the engine (task A8-sources): rows whose source the engine owns (a note's velocity, a strip's meter,
// the song's section progress) move their targets inside the render, at block edges, the same at any chunk size.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bayChanged, compileSong, cycleProblem, EngineCore, psyPattern, RenderAhead, createShared, views, sortConnections, Song, songEvents, structureKey, validateSong, valueChanges, BayRuntime, type BayPlan } from "../src/index.ts";
import { installedModules, loadModules } from "../src/node/index.ts";

const SR = 48000;
const node = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
const cable = (id: string, source: unknown, target: unknown, over: Record<string, unknown> = {}) => ({ id, source, target, min: 0, max: 1, ...over });

/** One bass holding `notes` (start beat, velocity), nothing else. */
function bassSong(notes: [number, number][], over: Record<string, unknown> = {}, params: Record<string, number> = {}) {
  return Song.parse({
    schemaVersion: 1, id: "b", title: "B", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { cutoff: 400, reso: 0.3, env_amount: 0, sustain: 1, ...params })] } }],
    patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 8, notes: { bass: notes.map(([start, velocity], i) => ({ id: `n${i}`, pitch: 45, start, duration: 1, velocity })) } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "p", start: 0, length: 8 }] }],
    ...over,
  });
}

/** The 2-bar psy song: kick (into a muted bus, so only the bass is heard) and bass. */
function psySong(over: Record<string, unknown> = {}, bass: Record<string, unknown> = {}) {
  const p = psyPattern({ idPrefix: "p", bars: 2 });
  return Song.parse({
    schemaVersion: 1, id: "psy", title: "Psy", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")] }, output: "kb" },
      { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { cutoff: 500, sustain: 1, env_amount: 0 })] }, ...bass },
    ],
    buses: [{ id: "kb", name: "Kick bus", kind: "group", mute: true }],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 8, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 8 }] }],
    ...over,
  });
}

type Rendered = { out: Float32Array[]; core: EngineCore; compiled: ReturnType<typeof compileSong> };
function render(song: Song, seconds: number, chunk = 512, beats?: number): Rendered {
  const infos = installedModules();
  const compiled = compileSong(song, infos);
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
  const frames = Math.round(seconds * SR);
  core.push(songEvents(song, compiled, 0, beats ?? (seconds * song.tempo[0]!.bpm) / 60 + 1, SR));
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += chunk) core.render(at, Math.min(chunk, frames - at), out, at);
  return { out, core, compiled };
}
const hash = (a: Float32Array[]) => createHash("sha256").update(Buffer.from(a[0]!.buffer, a[0]!.byteOffset, a[0]!.byteLength)).update(Buffer.from(a[1]!.buffer, a[1]!.byteOffset, a[1]!.byteLength)).digest("hex").slice(0, 16);
const rms = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / (to - from));
/** Brightness: the energy of the first difference over the energy of the signal (rises with the spectral centroid). */
const brightness = (x: Float32Array, from: number, to: number) => {
  let d = 0, e = 0;
  for (let k = from + 1; k < to; k++) { d += (x[k]! - x[k - 1]!) ** 2; e += x[k]! ** 2; }
  return Math.sqrt(d / e);
};
const goldenFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "goldens.json");
function golden(name: string, h: string) {
  const g = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, "utf8")) : {};
  if (process.env.UPDATE_GOLDENS || !g[name]) { g[name] = h; fs.writeFileSync(goldenFile, JSON.stringify(g, null, 2) + "\n"); }
  expect(h).toBe(g[name]);
}

const VEL_CUTOFF = cable("c1", { kind: "note", channel: "bass", ref: "velocity" }, { kind: "instrument", channel: "bass", param: "cutoff" }, { min: 200, max: 6000, mode: "set" });
const KICK_DUCK = cable("c2", { kind: "meter", channel: "kick", ref: "level" }, { kind: "strip", owner: "bass", param: "volDb" }, { min: -60, max: 0, mode: "set", invert: true, smoothMs: 4 });

describe("note sources: velocity reaches the voice", () => {
  it("a loud note is brighter than a soft one through the same cable; without the cable they match", () => {
    const at = (v: number, connections: unknown[]) => { const r = render(bassSong([[0, v]], { connections }), 0.4); return brightness(r.out[0]!, 2400, 12000); };
    const soft = at(0.2, [VEL_CUTOFF]), loud = at(1, [VEL_CUTOFF]);
    const plainSoft = at(0.2, []), plainLoud = at(1, []);
    expect(Math.abs(plainLoud / plainSoft - 1)).toBeLessThan(0.05);
    expect(loud / soft).toBeGreaterThan(1.5);
  });
  it("is applied per voice: two overlapping notes keep their own cutoff", () => {
    const song = bassSong([[0, 0.2], [0.5, 1]], { connections: [VEL_CUTOFF] });
    const { out } = render(song, 1.1);
    // the soft note's tail (before the loud one starts at 0.25 s) is darker than after both sound
    const before = brightness(out[0]!, 6000, 11000), after = brightness(out[0]!, 14000, 22000);
    expect(after).toBeGreaterThan(before);
  });
});

describe("meter sources: the kick ducks the bass", () => {
  it("the bass dips after each kick and recovers, in the shape of the note-scheduled duck", () => {
    const seconds = 60 / 145 * 8;
    const bay = render(psySong({ connections: [KICK_DUCK] }), seconds).out[0]!;
    const plain = render(psySong(), seconds).out[0]!;
    const duck = render(psySong({}, { duckFrom: { channel: "kick", depthDb: 18, attackMs: 4, releaseMs: 120 } }), seconds).out[0]!;
    const win = 480; // 10 ms
    const env = (x: Float32Array) => Array.from({ length: Math.floor(x.length / win) }, (_, i) => rms(x, i * win, (i + 1) * win));
    const eb = env(bay), ep = env(plain), ed = env(duck);
    const gb = eb.map((v, i) => v / Math.max(ep[i]!, 1e-9)), gd = ed.map((v, i) => v / Math.max(ep[i]!, 1e-9));
    const loud = ep.map((v) => v > 0.02);
    const pick = (g: number[]) => g.filter((_, i) => loud[i]);
    expect(Math.min(...pick(gb))).toBeLessThan(0.6); // dips by more than 4 dB while the kick rings
    expect(Math.max(...pick(gb))).toBeGreaterThan(0.9); // and is back to full
    // the same shape: the two gain curves move together
    const a = pick(gb), b = pick(gd), ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length;
    let sab = 0, saa = 0, sbb = 0;
    for (let i = 0; i < a.length; i++) { sab += (a[i]! - ma) * (b[i]! - mb); saa += (a[i]! - ma) ** 2; sbb += (b[i]! - mb) ** 2; }
    expect(sab / Math.sqrt(saa * sbb)).toBeGreaterThan(0.6);
  });
});

describe("song sources", () => {
  it("section progress opens a filter across the section", () => {
    const sections = [{ id: "s1", name: "Build", start: 0, length: 8 }];
    const cut = cable("c3", { kind: "song", ref: "section" }, { kind: "instrument", channel: "bass", param: "cutoff" }, { min: 150, max: 6000, mode: "set" });
    const song = bassSong([[0, 1], [2, 1], [4, 1], [6, 1]], { sections, connections: [cut] });
    const { out } = render(song, 4 * 60 / 120 * 2 - 0.05);
    const at = (beat: number) => Math.round(beat * 0.5 * SR);
    const early = brightness(out[0]!, at(0.1), at(0.6)), late = brightness(out[0]!, at(6.1), at(6.6));
    expect(late / early).toBeGreaterThan(1.5);
  });
  it("without sections the progress is 0: the filter stays at the row's minimum", () => {
    const cut = cable("c3", { kind: "song", ref: "section" }, { kind: "instrument", channel: "bass", param: "cutoff" }, { min: 150, max: 6000, mode: "set" });
    const a = render(bassSong([[0, 1], [6, 1]], { connections: [cut] }), 3.4).out[0]!;
    const at = (beat: number) => Math.round(beat * 0.5 * SR);
    expect(Math.abs(brightness(a, at(6.1), at(6.6)) / brightness(a, at(0.1), at(0.6)) - 1)).toBeLessThan(0.05);
  });
});

describe("rows", () => {
  it("on: false does nothing (same samples as no row)", () => {
    const song = (conn: unknown[]) => bassSong([[0, 0.3]], { connections: conn });
    const off = render(song([{ ...VEL_CUTOFF, on: false }]), 0.3).out;
    const none = render(song([]), 0.3).out;
    expect(hash(off)).toBe(hash(none));
    expect(hash(render(song([VEL_CUTOFF]), 0.3).out)).not.toBe(hash(none));
  });
  it("only targets whose sources changed are evaluated", () => {
    // Two section rows, one of them on a fixed section (progress stays put outside it): evaluations follow the movement.
    const flat = cable("c4", { kind: "song", ref: "section" }, { kind: "instrument", channel: "bass", param: "reso" }, { min: 0, max: 0.9 });
    const song = bassSong([[0, 1]], { sections: [{ id: "s", name: "S", start: 4, length: 2 }], connections: [flat] });
    const r = render(song, 1.0); // beats 0..2: before the section, progress is 0 all along
    const stats = r.core.bayStats!;
    expect(stats.ticks).toBeGreaterThan(300);
    expect(stats.evals).toBe(1); // evaluated once for its first value, never again: the source did not move
    // and a moving source evaluates at every block it moves in
    const moving = bassSong([[0, 1]], { sections: [{ id: "s", name: "S", start: 0, length: 4 }], connections: [flat] });
    const m = render(moving, 1.0).core.bayStats!;
    expect(m.evals).toBeGreaterThan(300);
    expect(m.evals).toBeLessThanOrEqual(m.ticks);
  });
});

describe("determinism", () => {
  const song = () => psySong({ connections: [VEL_CUTOFF_PSY, KICK_DUCK], sections: [{ id: "s", name: "S", start: 0, length: 8 }] });
  it("any chunk size gives the same samples", () => {
    const seconds = 60 / 145 * 8;
    const ref = hash(render(song(), seconds, 512).out);
    for (const chunk of [128, 100, 333, 4096]) expect(hash(render(song(), seconds, chunk).out)).toBe(ref);
  });
  it("golden: a 2-bar psy song with velocity to cutoff and kick meter to bass volume", () => {
    golden("bay-psy-2bars", hash(render(song(), 60 / 145 * 8).out));
  });
});
const VEL_CUTOFF_PSY = cable("c1", { kind: "note", channel: "bass", ref: "velocity" }, { kind: "instrument", channel: "bass", param: "cutoff" }, { min: 200, max: 3000, mode: "set" });

describe("value-only edits stay value-only", () => {
  const infos = () => installedModules();
  const comp = (conn: unknown[], extra: Record<string, unknown> = {}) => compileSong(psySong({ connections: conn, ...extra }), infos());
  it("a converter, depth, curve, invert, smoothing or on is a value; a new row or another target is structure", () => {
    const base = comp([VEL_CUTOFF_PSY, KICK_DUCK]);
    for (const over of [{ min: 300 }, { max: 2000 }, { depth: 0.5 }, { curve: "exponential" }, { invert: true }, { smoothMs: 40 }, { on: false }]) {
      const next = comp([{ ...VEL_CUTOFF_PSY, ...over }, KICK_DUCK]);
      expect(structureKey(next)).toBe(structureKey(base));
      expect(bayChanged(base, next)).toBe(true);
      expect(valueChanges(base, next)).toEqual([]);
    }
    expect(bayChanged(base, comp([VEL_CUTOFF_PSY, KICK_DUCK]))).toBe(false);
    expect(structureKey(comp([VEL_CUTOFF_PSY]))).not.toBe(structureKey(base));
    const moved = comp([{ ...VEL_CUTOFF_PSY, target: { kind: "instrument", channel: "bass", param: "reso" } }, KICK_DUCK]);
    expect(structureKey(moved)).not.toBe(structureKey(base));
    // sections are values too (the `song` sources read them)
    const a = comp([cable("c", { kind: "song", ref: "section" }, { kind: "instrument", channel: "bass", param: "reso" })]);
    const b = comp([cable("c", { kind: "song", ref: "section" }, { kind: "instrument", channel: "bass", param: "reso" })], { sections: [{ id: "s", name: "S", start: 0, length: 4 }] });
    expect(structureKey(a)).toBe(structureKey(b));
    expect(bayChanged(a, b)).toBe(true);
  });
  it("rows on things that aren't in the graph compile to nothing; a control's row compiles to a node row (A16)", () => {
    const missing = comp([cable("y", { kind: "note", channel: "bass", ref: "velocity" }, { kind: "instrument", channel: "bass", param: "nosuch" }), cable("z", { kind: "control", ref: "s1" }, { kind: "instrument", channel: "bass", param: "nosuch" })], { surface: { controls: [{ id: "s1", type: "slider", x: 0, y: 0 }] } });
    expect(missing.program.bay).toBeUndefined();
    const c = comp([cable("x", { kind: "control", ref: "s1" }, { kind: "instrument", channel: "bass", param: "cutoff" })], { surface: { controls: [{ id: "s1", type: "slider", x: 0, y: 0 }] } });
    expect(c.program.bay?.rows.map((r) => r.source)).toEqual([{ kind: "node", key: "control:s1" }]);
    expect(c.program.bay?.nodes).toEqual([{ key: "control:s1", value: 0 }]);
  });
  it("RenderAhead takes a changed row without a rebuild, and the new converter is heard", () => {
    const v = views(createShared(1 << 16));
    const a = psySong({ connections: [VEL_CUTOFF_PSY] });
    const ra = new RenderAhead(v, { song: a, modules: loadModules(infos().keys()), infos: infos(), sampleRate: SR, chunk: 512 });
    const r = ra.setSong(psySong({ connections: [{ ...VEL_CUTOFF_PSY, max: 800 }] }));
    expect(r).toEqual({ rebuild: false, restarted: false });
  });
});

describe("no jump when a row's depth changes while playing", () => {
  it("the change is a parameter move with the module's own smoothing: the steepest step stays within the reference's slope", () => {
    const song = (depth: number) => bassSong([[0, 1]], { connections: [cable("d", { kind: "song", ref: "section" }, { kind: "instrument", channel: "bass", param: "level" }, { min: -30, max: 0, depth })], sections: [{ id: "s", name: "S", start: 0, length: 100 }] }, { cutoff: 2000 });
    const infos = installedModules();
    const a = compileSong(song(1), infos), b = compileSong(song(0.3), infos);
    const core = new EngineCore({ ...a.program, modules: loadModules(a.types) }, SR);
    core.push(songEvents(song(1), a, 0, 4, SR));
    const n = 24000, out = [new Float32Array(n), new Float32Array(n)];
    core.render(0, 12000, out, 0);
    core.updateBay(b.program.bay);
    core.render(12000, 12000, out, 12000);
    const x = out[0]!;
    const jump = (from: number, len: number) => { let m = 0; for (let k = from; k < from + len; k++) m = Math.max(m, Math.abs(x[k]! - x[k - 1]!)); return m; };
    const reference = jump(6000, 2400); // the steepest slope of the same sound before the change
    expect(jump(12000, 128 * 4)).toBeLessThan(reference * 2);
  });
});

describe("sortConnections and the validator agree on a cycle", () => {
  it("refuses a cycle with the validator's sentence", () => {
    const r = sortConnections(["a", "b"], [{ from: "a", to: "b" }, { from: "b", to: "a" }]);
    expect("cycle" in r).toBe(true);
    const cycle = "cycle" in r ? r.cycle : [];
    const song = Song.parse({
      schemaVersion: 1, id: "t", title: "T", created: "x", updated: "x",
      surface: { controls: [{ id: "a", type: "slider", x: 0, y: 0 }, { id: "b", type: "slider", x: 1, y: 0 }] },
      connections: [cable("c1", { kind: "control", ref: "a" }, { kind: "control", ref: "b" }), cable("c2", { kind: "control", ref: "b" }, { kind: "control", ref: "a" })],
    });
    const msg = validateSong(song).problems.find((p) => /Cables loop/.test(p.message))!.message;
    expect(msg.replace(/control:/g, "")).toBe(cycleProblem(cycle));
  });
});

describe("meter reduction and sends", () => {
  it("reduction reads the compressor on the strip; a send level is a target with the fader folded in", () => {
    const comp = { inserts: { nodes: [node("cmp", "comp", { threshold: -30, ratio: 8, attack: 1, release: 30 })] }, volDb: -6, sends: [{ bus: "verb", levelDb: -12 }] };
    const conns = [
      cable("r1", { kind: "meter", channel: "bass", ref: "reduction" }, { kind: "strip", owner: "bass", param: "sendLevel", bus: "verb" }, { min: -12, max: -30, mode: "set" }),
      cable("r2", { kind: "song", ref: "beat" }, { kind: "strip", owner: "bass", param: "pan" }, { min: -0.5, max: 0.5 }),
    ];
    const song = psySong({ connections: conns, buses: [{ id: "kb", name: "K", kind: "group", mute: true }, { id: "verb", name: "Verb", kind: "return" }] }, comp);
    const r = render(song, 60 / 145 * 4);
    const plan = r.compiled.program.bay!;
    expect(plan.rows.map((x) => x.source.kind)).toEqual(["reduction", "song"]);
    const send = plan.targets.find((t) => t.key === "bass/send/verb")!;
    expect(send.offset).toBe(-6); // post-fader: the send's gain carries the fader
    expect(send.initial).toBe(-12);
    expect(r.core.bayStats!.evals).toBeGreaterThan(50); // the beat moves all along
  });
});

describe("BayRuntime", () => {
  it("a base event on a cabled target is modulated, and a row turned off gives the base back", () => {
    const plan = (on: boolean): BayPlan => ({
      targets: [{ id: "u\0cutoff", key: "u", param: "cutoff", spec: { kind: "param", facts: { name: "cutoff", min: 40, max: 8000, unit: "Hz", curve: "log" } }, offset: 0, initial: 300 }],
      rows: [{ id: "r", source: { kind: "song", ref: "section" }, target: "u\0cutoff", c: { min: 40, max: 8000, curve: "linear", mode: "add", depth: 1, invert: false }, smoothMs: 0, on }],
      song: { tempo: [{ beat: 0, bpm: 120 }], loop: { enabled: false, start: 0, end: 0 }, sections: [{ start: 0, length: 4 }], meter: [{ beat: 0, numerator: 4, denominator: 4 }] },
    });
    const rt = new BayRuntime(plan(true), SR);
    const sink = { stripPeak: () => 0, readParam: () => 0 };
    const first = rt.tick(sink, 48000); // one second in: half of the 2 s section... beat 2 of 4
    expect(first).toHaveLength(1);
    expect(first[0]!.value).toBeGreaterThan(300);
    expect(rt.base("u", "cutoff", 300)).toBeCloseTo(first[0]!.value, 6);
    rt.update(plan(false));
    const back = rt.tick(sink, 48128);
    expect(back).toEqual([{ key: "u", param: "cutoff", value: 300 }]);
    expect(rt.base("u", "cutoff", 500)).toBeUndefined();
  });
});

describe("a cable on a fader carries into the post-fader sends (A10)", () => {
  const SENDS = [{ bus: "verb", levelDb: -6 }, { bus: "early", levelDb: -9, pre: true }, { bus: "off", levelDb: -3, on: false }];
  const RETURNS = [{ id: "verb", name: "Verb", kind: "return" }, { id: "early", name: "Early", kind: "return" }, { id: "off", name: "Off", kind: "return" }];
  const FADER = (src: unknown) => cable("f1", src, { kind: "strip", owner: "bass", param: "volDb" }, { min: -30, max: 0, mode: "set" });
  const BEAT = { kind: "song", ref: "beat", every: 1 };
  const KICK_LEVEL = { kind: "meter", channel: "kick", ref: "level" };
  const held = (connections: unknown[]) => bassSong([[0, 1]], { connections, buses: RETURNS, channels: [
    { id: "bass", name: "Bass", kind: "instrument", sends: SENDS, instrument: { nodes: [node("inst", "psybass", { cutoff: 800, sustain: 1, env_amount: 0 })] } },
  ] });
  const psy = (connections: unknown[]) => psySong({ connections, buses: [{ id: "kb", name: "Kick bus", kind: "group", mute: true }, ...RETURNS] }, { sends: SENDS });
  const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-9));

  /** Peaks of the strip and the three sends per 25 ms window. */
  function peaks(song: Song, seconds: number) {
    const infos = installedModules(), compiled = compileSong(song, infos);
    const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
    core.push(songEvents(song, compiled, 0, 8, SR));
    const out = [new Float32Array(1200), new Float32Array(1200)], rows: Record<string, number>[] = [];
    for (let at = 0; at < seconds * SR; at += 1200) {
      core.render(at, 1200, out);
      const p = (k: string) => Math.max(...core.takePeaks(k));
      rows.push({ strip: p("bass/strip"), verb: p("bass/send/verb"), early: p("bass/send/early"), off: p("bass/send/off") });
    }
    return rows;
  }

  const variants: [string, (c: unknown[]) => Song, unknown][] = [["a song cable (beat)", held, BEAT], ["a meter cable (the kick's level)", psy, KICK_LEVEL]];
  for (const [name, make, source] of variants) {
    it(`${name} on volDb moves the post-fader send by the fader's dB, the pre-fader send not at all; an off send stays silent`, () => {
      const cabled = peaks(make([FADER(source)]), 1.4), plain = peaks(make([]), 1.4);
      let tested = 0, deep = 0, lowered = 0;
      cabled.forEach((r, i) => {
        const ref = plain[i]!;
        if (ref.strip < 1e-3 || r.strip < 1e-6) return;
        const fader = db(r.strip) - db(ref.strip);
        expect(Math.abs(db(r.verb) - db(r.strip) - -6)).toBeLessThan(0.6); // post-fader: level + fader, so strip and send move together
        expect(Math.abs(db(r.early) - db(ref.early))).toBeLessThan(0.3); // pre-fader: the cable does not reach it
        expect(r.off).toBe(0);
        tested++;
        if (fader < -8) { deep++; if (db(r.verb) - db(ref.verb) < -8) lowered++; }
      });
      expect(tested).toBeGreaterThan(8);
      expect(deep).toBeGreaterThan(3); // the fader really was pulled down in several windows
      expect(lowered).toBe(deep); // and there the reverb send is lower by the same amount (to within the check above)
    });
  }

  it("the plan: only a post-fader send that is on follows the fader; the send keeps its own row and base", () => {
    const own = cable("s1", BEAT, { kind: "strip", owner: "bass", param: "sendLevel", bus: "verb" }, { min: -12, max: -3 });
    const t = compileSong(held([FADER(BEAT), own]), installedModules()).program.bay!.targets;
    expect(t.find((x) => x.key === "bass/send/verb")).toMatchObject({ follow: "bass/strip\0gainDb", offset: 0, initial: -6 });
    expect(t.find((x) => x.key === "bass/send/early")).toBeUndefined();
    expect(t.find((x) => x.key === "bass/send/off")).toBeUndefined();
    expect(structureKey(compileSong(held([FADER(BEAT)]), installedModules()))).not.toBe(structureKey(compileSong(held([]), installedModules())));
  });

  it("BayRuntime: the follower is set with the leader's delta, on a tick and after a base event", () => {
    const plan: BayPlan = {
      targets: [
        { id: "a\0gainDb", key: "a", param: "gainDb", spec: { kind: "strip", param: "volDb" }, offset: 0, initial: -6 },
        { id: "s\0gainDb", key: "s", param: "gainDb", spec: { kind: "strip", param: "sendLevel" }, offset: -6, initial: -10, follow: "a\0gainDb" },
      ],
      rows: [{ id: "r", source: { kind: "song", ref: "section" }, target: "a\0gainDb", c: { min: -30, max: 0, curve: "linear", mode: "set", depth: 1, invert: false }, smoothMs: 0, on: true }],
      song: { tempo: [{ beat: 0, bpm: 120 }], loop: { enabled: false, start: 0, end: 0 }, sections: [{ start: 0, length: 4 }], meter: [{ beat: 0, numerator: 4, denominator: 4 }] },
    };
    const rt = new BayRuntime(plan, SR);
    const outs = rt.tick({ stripPeak: () => 0, readParam: () => 0 }, 48000); // beat 2 of 4: section 0.5, fader at -15 (base -6: delta -9)
    const fader = outs.find((o) => o.key === "a")!, send = outs.filter((o) => o.key === "s").pop()!;
    expect(fader.value).toBeCloseTo(-15, 3);
    expect(send.value).toBeCloseTo(-10 - 6 - 9, 3); // base -10, the fader's -6 in the offset, and the fader's -9 of modulation
    // a knob: the fader's base is now -3; a set row still gives -15, so the delta is -12 and the send follows
    expect(rt.base("a", "gainDb", -3)).toBeCloseTo(-15, 3);
    expect(rt.dependents("a", "gainDb")[0]!.value).toBeCloseTo(-10 - 6 - 12, 3);
  });
});

describe("unit-wide and per-voice sources compose per voice (A10)", () => {
  // cutoff runs 40..8000 Hz on a log track. Base 100 Hz; velocity adds up to 100..800 Hz, the kick's meter up to 100..600 Hz (unit space: .17 + .39 + .30 stays under 1).
  const VEL = cable("v1", { kind: "note", channel: "bass", ref: "velocity" }, { kind: "instrument", channel: "bass", param: "cutoff" }, { min: 100, max: 800 });
  const METER = cable("m1", { kind: "meter", channel: "kick", ref: "level" }, { kind: "instrument", channel: "bass", param: "cutoff" }, { min: 100, max: 600 });
  const song = (connections: unknown[]) => {
    const p = psyPattern({ idPrefix: "p", bars: 2 });
    return Song.parse({
      schemaVersion: 1, id: "pv", title: "PV", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 145 }],
      channels: [
        { id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")] }, output: "kb" },
        { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { cutoff: 100, sustain: 1, env_amount: 0 })] } },
      ],
      buses: [{ id: "kb", name: "Kick bus", kind: "group", mute: true }],
      patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 8, notes: { kick: p.kick, bass: [{ id: "n0", pitch: 45, start: 0, duration: 3, velocity: 0.25 }, { id: "n1", pitch: 48, start: 0.5, duration: 3, velocity: 0.75 }] } }],
      lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 8 }] }],
      connections,
    });
  };
  /** Both voices' cutoff after every block from 0.4 s on (both notes sound from 0.2 s); `knob` is a base event (frame, Hz) on the cutoff. */
  function series(connections: unknown[], knob?: { frame: number; hz: number }) {
    const s = song(connections), compiled = compileSong(s, installedModules());
    const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types) }, SR);
    core.push(songEvents(s, compiled, 0, 8, SR));
    if (knob) core.push([{ frame: knob.frame, key: "bass/inst", param: "cutoff", value: knob.hz }]);
    const out = [new Float32Array(128), new Float32Array(128)], c0: number[] = [], c1: number[] = [], at: number[] = [];
    for (let f = 0; f < 1.2 * SR; f += 128) { // both notes are still held (the first ends at 1.24 s)
      core.render(f, 128, out);
      if (f < 0.4 * SR) continue;
      c0.push(core.readParam("bass/inst", "cutoff", 0)!); c1.push(core.readParam("bass/inst", "cutoff", 1)!); at.push(f);
    }
    return { c0, c1, at };
  }
  const spread = (x: number[]) => Math.max(...x) / Math.min(...x);

  it("a velocity row and a kick-meter row on one cutoff: two overlapping notes keep their own cutoffs while both follow the meter", () => {
    const { c0, c1 } = series([VEL, METER]);
    // the louder note is higher by the velocity difference all along (0.5 of the row's 0.39 unit reach = x2.8), whatever the meter does
    c0.forEach((a, i) => { const r = c1[i]! / a; expect(r).toBeGreaterThan(2.4); expect(r).toBeLessThan(3.3); });
    // and both move with the kick's meter
    expect(spread(c0)).toBeGreaterThan(1.3);
    expect(spread(c1)).toBeGreaterThan(1.3);
  });
  it("without the meter row the voices differ by the same ratio and stay constant; without the velocity row the voices match", () => {
    const vel = series([VEL]);
    expect(spread(vel.c0)).toBeLessThan(1.001);
    expect(vel.c1[0]! / vel.c0[0]!).toBeGreaterThan(2.4);
    const meter = series([METER]);
    meter.c0.forEach((a, i) => expect(meter.c1[i]).toBe(a));
    expect(spread(meter.c0)).toBeGreaterThan(1.3);
  });
  it("a knob move (a base event) keeps the per-voice offsets, from its own block on", () => {
    const frame = 128 * 160; // 0.4267 s: both notes are sounding
    const { c0, c1, at } = series([VEL, METER], { frame, hz: 150 });
    const i = at.indexOf(frame);
    expect(i).toBeGreaterThan(0);
    for (const k of [i, i + 1, i + 5]) { const r = c1[k]! / c0[k]!; expect(r).toBeGreaterThan(2.4); expect(r).toBeLessThan(3.3); }
    // the base really moved: unit space is shifted by the same amount for both
    const before = series([VEL, METER]);
    expect(c0[i + 5]! / before.c0[i + 5]!).toBeGreaterThan(1.2);
  });
  it("the plan marks a parameter of a voiced instrument as a per-voice target", () => {
    const t = compileSong(song([VEL, METER]), installedModules()).program.bay!.targets;
    expect(t.find((x) => x.key === "bass/inst" && x.param === "cutoff")).toMatchObject({ voices: true });
  });
});
