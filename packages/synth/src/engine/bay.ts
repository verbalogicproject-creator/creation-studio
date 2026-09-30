// The patch bay in the engine (the plan: docs/synth/PLAN.md, task A8-sources). The page owns the rows whose source is a
// control or a macro; the engine owns the rows whose source it can measure itself: a note's velocity and pitch, a strip's
// meter (level, or a compressor's gain reduction) and the song's own motion (section progress, bar, beat).
//
// `compileSong` turns `song.connections` into a BayPlan (plain data); the EngineCore builds a BayRuntime from it. The
// runtime works at ABSOLUTE BLOCK EDGES (every BLOCK frames, before the block renders), so any chunk size gives the same
// audio: it reads its sources, and re-evaluates ONLY the targets whose sources moved by more than EPSILON since they were
// last evaluated. Note sources are taken at note-on instead (the value goes in at the note's own frame, per voice where the
// unit has voices). The result per target is `resolve(spec, base, rows)` (convert.ts): `base` is the target's own stored
// value (a parameter's song value, a strip's fader), `add` rows modulate around it, `set` rows replace it.
//
// The engine tells the runtime about every ordinary parameter event (`base`): a song edit or a knob move on a cabled
// target is a new BASE, and what is applied is the modulated value, so a knob and a cable compose instead of fighting.
import { beatAt, bpmAt, songPosition, type TempoMap } from "../time.ts";
import { Modulator, type ModClock, type ModPlan } from "./modulators.ts";
import { resolve, specFromParam, specOf, type ConnSpec, type Converter, type ParamFacts } from "./convert.ts";

/** Sources change by less than this between blocks: the target is not evaluated again. */
export const EPSILON = 1e-4;
/** Engine block (frames): the runtime evaluates at its edges. Equals core.ts's BLOCK. */
const BLOCK = 128;

export type BaySource =
  /** A note's velocity or pitch (0..1) taken at note-on, for the instrument unit `unit`. */
  | { kind: "note"; unit: string; ref: "velocity" | "pitch" }
  /** The post-fader level of a strip (the last block's peak, linear). */
  | { kind: "level"; strip: string }
  /** The gain reduction bargraph of the compressor or limiter unit `unit`. */
  | { kind: "reduction"; unit: string }
  /** The song's motion. */
  | { kind: "song"; ref: "section" | "bar" | "beat"; every?: number }
  /** A modulator (LFO, envelope follower, random; modulators.ts) of the plan's `modulators`, by its unit key `${channel}/${node}`. */
  | { kind: "modulator"; key: string };

/** A target as the runtime needs it: a parameter of a unit (by its facts) or a strip's fader, pan or send. */
export type BaySpec = { kind: "param"; facts: ParamFacts } | { kind: "strip"; param: "volDb" | "pan" | "sendLevel" };

export type BayTargetPlan = {
  /** `${key}\0${param}`: unique per engine parameter. */
  id: string;
  /** The unit key and the engine parameter name (a strip takes `gainDb` or `pan`). */
  key: string;
  param: string;
  spec: BaySpec;
  /** Added to the converted value to give the engine's value (a post-fader send's gain carries the fader). 0 otherwise. */
  offset: number;
  /** The value the target has when the engine starts (its base). */
  initial: number;
};

export type BayRowPlan = { id: string; source: BaySource; target: string; c: Converter; smoothMs: number; on: boolean };

export type BaySong = { tempo: TempoMap; loop: { enabled: boolean; start: number; end: number }; sections: { start: number; length: number }[]; meter: { beat: number; numerator: number; denominator: number }[] };

export type BayPlan = { targets: BayTargetPlan[]; rows: BayRowPlan[]; song: BaySong;
  /** The modulator nodes of the song (they run whether or not a cable uses them, so the page can show their value). */
  modulators?: ModPlan[] };

/** What the runtime reads from the engine. */
export interface BaySink {
  /** The largest post-fader sample of a strip (either channel) in the block that just ended. */
  stripPeak(key: string): number;
  readParam(key: string, name: string): number | undefined;
}

/** A parameter for the engine to set. `ramp` is in frames (strips); a Faust parameter has its own smoothing. */
export type BayOut = { key: string; param: string; value: number; ramp?: number };

type TargetState = { plan: BayTargetPlan; spec: ConnSpec; base: number; rows: RowState[]; dirty: boolean; applied: boolean };
type RowState = { plan: BayRowPlan; target: TargetState; /** The source as the row last saw it (NaN until there is one). */ src: number; /** The value it was last evaluated with. */ last: number; /** The smoothed source. */ smooth: number };

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The target's converter spec. */
export function specOfTarget(s: BaySpec): ConnSpec {
  return s.kind === "strip"
    ? specFromParam(s.param === "pan" ? { min: -1, max: 1, kind: "pan" } : { min: -96, max: 12, taper: "db" })
    : specOf(s.facts);
}

export class BayRuntime {
  readonly stats = { ticks: 0, evals: 0 };
  /** Engine frame + this = the playback frame (export starts its engine at a beat, with latency). */
  offsetFrames = 0;
  private targets = new Map<string, TargetState>();
  private rows: RowState[] = [];
  private byNote = new Map<string, RowState[]>();
  private mods = new Map<string, Modulator>();
  /** Modulators by the instrument unit whose note-ons may restart them, and the rows that read a modulator by its key. */
  private byInstrument = new Map<string, Modulator[]>();
  private modRows = new Map<string, RowState[]>();
  private song!: BaySong;
  private dt: number;

  constructor(plan: BayPlan, private sampleRate: number) {
    this.dt = BLOCK / sampleRate;
    this.update(plan);
  }

  /**
   * A new plan with the same structure (same rows, same targets): converters, `on`, smoothing, offsets, sections and the
   * like. Bases and source state are kept; every target is evaluated again at the next block edge.
   */
  update(plan: BayPlan) {
    this.song = plan.song;
    const oldRows = new Map(this.rows.map((r) => [r.plan.id, r]));
    const oldTargets = this.targets;
    this.targets = new Map();
    for (const t of plan.targets) {
      const before = oldTargets.get(t.id);
      this.targets.set(t.id, { plan: t, spec: specOfTarget(t.spec), base: before?.base ?? t.initial, rows: [], dirty: true, applied: before?.applied ?? false });
    }
    this.rows = [];
    this.byNote.clear();
    this.byInstrument.clear();
    this.modRows.clear();
    const oldMods = this.mods;
    this.mods = new Map();
    for (const m of plan.modulators ?? []) {
      const before = oldMods.get(m.key);
      const mod = before && before.type === m.type ? before : new Modulator(m, this.dt * 1000);
      mod.setPlan(m);
      this.mods.set(m.key, mod);
      if (m.instrument) this.byInstrument.set(m.instrument, [...(this.byInstrument.get(m.instrument) ?? []), mod]);
    }
    for (const p of plan.rows) {
      const target = this.targets.get(p.target);
      if (!target || (p.source.kind === "modulator" && !this.mods.has(p.source.key))) continue;
      const before = oldRows.get(p.id);
      const r: RowState = { plan: p, target, src: before?.src ?? NaN, last: before?.last ?? NaN, smooth: before?.smooth ?? NaN };
      this.rows.push(r);
      target.rows.push(r);
      if (p.source.kind === "note") this.byNote.set(p.source.unit, [...(this.byNote.get(p.source.unit) ?? []), r]);
      else if (p.source.kind === "modulator") this.modRows.set(p.source.key, [...(this.modRows.get(p.source.key) ?? []), r]);
    }
  }

  /** True when any row needs the runtime. */
  get active() { return this.rows.length > 0 || this.mods.size > 0; }

  /** The current value (unit space) of modulator `key`, for the page's rings; undefined for an unknown key. */
  modulatorValue(key: string): number | undefined { return this.mods.get(key)?.value; }

  /** A parameter event for modulator `key`: true when `key` is one (the engine has nothing else to do with it). */
  modulatorParam(key: string, param: string, value: number): boolean {
    const m = this.mods.get(key);
    if (!m) return false;
    m.setParam(param, value);
    return true;
  }

  /** The song's clock at `frame` (an engine frame) for the modulators. */
  private clock(frame: number): ModClock {
    const s = this.song, seconds = (frame + this.offsetFrames) / this.sampleRate, beat = beatAt(s.tempo, seconds), pos = songPosition(beat, s.loop);
    return { seconds, beat, pos, bpm: bpmAt(s.tempo, pos) };
  }

  private value(t: TargetState): number | undefined {
    const inputs: { c: Converter; source: number }[] = [];
    for (const r of t.rows) if (r.plan.on && !Number.isNaN(r.src)) inputs.push({ c: r.plan.c, source: r.src });
    return inputs.length === 0 ? undefined : resolve(t.spec, t.base, inputs);
  }

  private out(t: TargetState, value: number): BayOut {
    return { key: t.plan.key, param: t.plan.param, value: value + t.plan.offset, ...(t.plan.spec.kind === "strip" ? { ramp: BLOCK } : {}) };
  }

  /** What to apply for a target now: the modulated value, or its base when it has just lost its last active row. */
  private evaluate(t: TargetState, into: BayOut[]) {
    this.stats.evals++;
    const v = this.value(t);
    if (v === undefined) {
      if (t.applied) { t.applied = false; into.push(this.out(t, t.base)); }
      return;
    }
    t.applied = true;
    into.push(this.out(t, v));
  }

  /** The playback position's song motion, for the block that starts at `frame`. */
  private motion(frame: number) {
    const s = this.song;
    const playback = beatAt(s.tempo, (frame + this.offsetFrames) / this.sampleRate);
    const pos = songPosition(playback, s.loop);
    let section = 0;
    for (const x of s.sections) if (pos >= x.start && pos < x.start + x.length) { section = (pos - x.start) / x.length; break; }
    // Bars: from the meter map (each point starts counting where the last one's whole bars ended).
    let barsBefore = 0, len = 4, beatInBar = 0, bars = 0;
    const m = s.meter;
    for (let k = 0; k < m.length; k++) {
      const pt = m[k]!, next = m[k + 1]?.beat ?? Infinity;
      len = (pt.numerator * 4) / pt.denominator;
      if (pos < next || k === m.length - 1) {
        const into = Math.max(0, pos - pt.beat) / len;
        bars = barsBefore + into;
        beatInBar = (into - Math.floor(into)) * len;
        break;
      }
      barsBefore += Math.floor((next - pt.beat) / len);
    }
    return { section, bars, beatInBar, len };
  }

  /**
   * Once per block, at its first frame: read the sources, evaluate the targets whose sources moved, return what the
   * engine must set (at this frame).
   */
  tick(sink: BaySink, frame: number): BayOut[] {
    this.stats.ticks++;
    const outs: BayOut[] = [];
    let motion: ReturnType<BayRuntime["motion"]> | undefined;
    const peaks = new Map<string, number>();
    const peak = (strip: string) => { let x = peaks.get(strip); if (x === undefined) peaks.set(strip, (x = sink.stripPeak(strip))); return x; };
    if (this.mods.size > 0) {
      const clock = this.clock(frame);
      for (const m of this.mods.values()) m.tick(clock, m.strip ? peak(m.strip) : 0);
    }
    for (const r of this.rows) {
      const p = r.plan;
      if (!p.on || p.source.kind === "note") continue;
      let raw: number;
      const s = p.source;
      if (s.kind === "level") {
        raw = clamp01(peak(s.strip));
      } else if (s.kind === "reduction") raw = clamp01(sink.readParam(s.unit, "reduction") ?? 0);
      else if (s.kind === "song") {
        motion ??= this.motion(frame);
        if (s.ref === "section") raw = clamp01(motion.section);
        else if (s.ref === "bar") { const n = s.every ?? 1; raw = clamp01((motion.bars % n) / n); }
        else { const n = s.every ?? motion.len; raw = clamp01((motion.beatInBar % n) / n); }
      } else if (s.kind === "modulator") raw = clamp01(this.mods.get(s.key)!.value);
      else continue;
      // A one-pole at the block rate (a fixed step: the same at any chunk size).
      const v = p.smoothMs > 0 && !Number.isNaN(r.smooth) ? r.smooth + (1 - Math.exp(-(this.dt * 1000) / p.smoothMs)) * (raw - r.smooth) : raw;
      r.smooth = v;
      if (Number.isNaN(r.last) || Math.abs(v - r.last) > EPSILON) { r.last = v; r.src = v; r.target.dirty = true; }
    }
    for (const t of this.targets.values()) if (t.dirty) { t.dirty = false; this.evaluate(t, outs); }
    return outs;
  }

  /**
   * A note-on of instrument unit `unit`: its note rows take the new value and the targets they drive are evaluated
   * now, for the engine to set at the note's frame (the core applies a parameter of the unit itself to the one voice).
   */
  noteOn(unit: string, note: number, velocity: number, frame = 0, legato = false): BayOut[] {
    const outs: BayOut[] = [];
    const hit = new Set<TargetState>();
    // Modulators that restart on a note: the new cycle starts at the note's frame, and the cables that read an
    // unsmoothed one see its new value now (a smoothed one takes it at the next block edge).
    const mods = legato ? undefined : this.byInstrument.get(unit);
    if (mods) {
      const clock = this.clock(frame);
      for (const m of mods) {
        if (!m.retriggers) continue;
        m.retrig(clock, frame + this.offsetFrames);
        const v = clamp01(m.tick(clock, 0, false));
        for (const r of this.modRows.get(m.key) ?? []) {
          if (!r.plan.on || r.plan.smoothMs > 0) continue;
          r.src = r.last = v;
          hit.add(r.target);
        }
      }
    }
    for (const r of this.byNote.get(unit) ?? []) {
      if (!r.plan.on) continue;
      const s = r.plan.source as Extract<BaySource, { kind: "note" }>;
      r.src = r.last = s.ref === "velocity" ? clamp01(velocity / 127) : clamp01(note / 127);
      hit.add(r.target);
    }
    for (const t of hit) this.evaluate(t, outs);
    return outs;
  }

  /**
   * An ordinary parameter event (a song edit, a knob) for `key`/`param`: if the target is cabled it is the new base, and
   * the value to apply is the modulated one. undefined: not cabled (or nothing active on it): apply the value as it is.
   */
  base(key: string, param: string, value: number): number | undefined {
    const t = this.targets.get(`${key}\0${param}`);
    if (!t) return undefined;
    t.base = value - t.plan.offset;
    const v = this.value(t);
    return v === undefined ? undefined : v + t.plan.offset;
  }
}
