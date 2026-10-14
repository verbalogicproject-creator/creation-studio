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
import { barsAt, beatAt, bpmAt, songPosition, type TempoMap } from "../time.ts";
import type { Shape, ShapeLayer, ShapePoint } from "../schema/bay.ts";
import { layerValue } from "../shape.ts";
import { Modulator, type ModClock, type ModPlan } from "./modulators.ts";
import { MACRO_SPEC, sortConnections, resolve, specFromParam, specOf, type ConnSpec, type Converter, type ParamFacts } from "./convert.ts";
import { allNodes } from "../schema/address.ts";
import { CHAIN_CANVAS, ChainCanvasData } from "../schema/chaincanvas.ts";
import { canvasTarget } from "../canvas/target.ts";
import type { Song } from "../schema/song.ts";
import type { Unit } from "./core.ts";
import type { ModuleInfo } from "./compile.ts";

/** Sources change by less than this between blocks: the target is not evaluated again. */
export const EPSILON = 1e-4;
/** Engine block (frames): the runtime evaluates at its edges. Equals core.ts's BLOCK. */
const BLOCK = 128;

export type NoteRef = "velocity" | "pitch" | "accent" | "accent_build";

/**
 * The accent circuit of a TB-303 does not discharge fully between accents, so a row of accents pushes the sweep higher each time.
 * Model: x jumps toward 1 by `step` of the way on each accented note-on (x += (1 - x) * step) and decays as exp(-dt / tauSeconds)
 * in between. Fixed constants (a faithful 303 is about 150 to 250 ms; 200 ms and a step of one half give 0.5, 0.65, 0.69 on consecutive
 * 16ths at 145 BPM: a rise that flattens, as the 303's does). The value depends only on the accented note-on frames, so it is the same at any
 * chunk size, and after a seek the transport re-anchors it from the notes before the seek (events.ts, `accentAnchor`).
 */
export const ACCENT_BUILD = { step: 0.5, tauSeconds: 0.2, /** How far back the notes are replayed to anchor it (5 time constants: under 1 %). */ lookbackSeconds: 1 } as const;
/** The accent value after `dtSeconds` of decay. */
export const accentDecay = (x: number, dtSeconds: number) => x * Math.exp(-dtSeconds / ACCENT_BUILD.tauSeconds);
/** The accent value just after an accented note-on that finds the value `x` (already decayed to that moment). */
export const accentHit = (x: number) => x + (1 - x) * ACCENT_BUILD.step;

export type BaySource =
  /**
   * A note's velocity, pitch or accent (0..1) taken at note-on, for the instrument unit `unit`; `accent` is 1 on an accented note and 0
   * otherwise (per voice); `accent_build` is the 303 accent circuit: one value per instrument that jumps toward 1 on every accented
   * note-on and falls back with a time constant (ACCENT_BUILD), read at every block edge.
   */
  | { kind: "note"; unit: string; ref: NoteRef }
  /** The post-fader level of a strip (the last block's peak, linear). */
  | { kind: "level"; strip: string }
  /** The gain reduction bargraph of the compressor or limiter unit `unit`. */
  | { kind: "reduction"; unit: string }
  /** The song's motion. */
  | { kind: "song"; ref: "section" | "bar" | "beat"; every?: number }
  /** A modulator (LFO, envelope follower, random; modulators.ts) of the plan's `modulators`, by its unit key `${channel}/${node}`. */
  | { kind: "modulator"; key: string }
  /** A painted shape's layer on one axis, by its plan key (`shape:<id>/<layer>/<axis>`, a key of the plan's `shapes`). */
  | { kind: "shape"; key: string }
  /** The effective value of a control or macro node (a key of the plan's `nodes`: `control:<id>`, `control:<id>/y`, `macro:<channel>/<id>`, `midi:<id>`). */
  | { kind: "node"; key: string }
  /** Canvas sliders are engine-owned sources, including when cabled themselves. */
  | { kind: "canvasMacro"; unit: string; param: string };

/**
 * One axis of one layer of a painted shape (schema/bay.ts), as the runtime reads it. The points, length and clock are VALUES (a
 * repaint or a new length, mode, start needs no rebuild); only `key`, `unit` and `voices` are structure. The plan lists every
 * painted axis of every layer, cabled or not, so the page can always read its value (`modulatorValue`).
 */
export type ShapePlan = {
  key: string; axis: "y" | "z"; points: ShapePoint[]; lengthBeats: number; clock: Shape["clock"];
  /** Note clock: the instrument unit whose note-ons restart the shape. */
  unit?: string;
  /** The unit is a Faust instrument with voices: a cable into one of its own parameters runs per voice. */
  voices?: boolean;
  /**
   * Clock `blocks` (a modulation block): where the shape is placed, from the song's lanes in lane then block order (muted blocks left out). A block is
   * half-open [start, start + length); inside it the shape's clock is (position - start + offset) mod patternLength, the pattern repeating as notes do.
   * The list is a VALUE: moving or repeating a block needs no rebuild.
   */
  placements?: BlockPlacement[];
};

export type BlockPlacement = { start: number; length: number; offset: number; patternLength: number };

/**
 * The shape's own clock (beats) at loop-folded song position `pos` for a `blocks` clock, or undefined outside every placement. Where placements overlap the
 * later start wins, and for equal starts the later one in the list (lane, then block order).
 */
export function blockClock(placements: readonly BlockPlacement[] | undefined, pos: number): number | undefined {
  let best: BlockPlacement | undefined;
  for (const p of placements ?? []) if (pos >= p.start && pos < p.start + p.length && (best === undefined || p.start >= best.start)) best = p;
  if (best === undefined || !(best.patternLength > 0)) return undefined;
  const t = pos - best.start + best.offset;
  return ((t % best.patternLength) + best.patternLength) % best.patternLength;
}

/** What a sounding voice is playing, for the per-voice rows: the engine frame its note began (a note clock's zero), the note and its velocity (MIDI units). */
export type VoiceInfo = { on: number; note: number; vel: number; accent?: boolean };

/** A target as the runtime needs it: a parameter of a unit (by its facts) or a strip's fader, pan or send. */
export type BaySpec = { kind: "param"; facts: ParamFacts } | { kind: "strip"; param: "volDb" | "pan" | "sendLevel" }
  /** A control or macro node (nodes.ts) as a target: its own resting value is the base, the cables into it move it, readers see the result. */
  | { kind: "node" };

/** Reserved live events: `@node` changes a node; `@hold` holds/releases a node key or a parameter target id (`unit\0param`). */
export const NODE_KEY = "@node";
export const HOLD_KEY = "@hold";
/** The target id of a node (unit key `node`, param = the node key). */
export const nodeTargetId = (nodeKey: string) => `node\0${nodeKey}`;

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
  /**
   * The id of a target whose modulation this one carries: a post-fader send follows its channel's fader, so when a cable moves the
   * fader by x dB the send's gain moves by x dB too (as it does through a song edit). The send's own rows and base still apply.
   */
  follow?: string;
  /** The target is a parameter of a Faust instrument with voices: a cable from that instrument's own notes runs per voice (each voice has its own velocity and pitch). */
  voices?: boolean;
};

export type BayRowPlan = { id: string; source: BaySource; target: string; c: Converter; smoothMs: number; on: boolean };

/** Canvas macro mappings are ordinary converter rows, never Faust structure. */
export function canvasMacroRows(song: Song, units: readonly Unit[], modules: ReadonlyMap<string, ModuleInfo>, params: Record<string, Record<string, number>>): { rows: BayRowPlan[]; targets: BayTargetPlan[] } {
  const rows: BayRowPlan[] = [], targets = new Map<string, BayTargetPlan>();
  for (const { address, node } of allNodes(song)) {
    if (node.module.id !== CHAIN_CANVAS) continue;
    const owner = address.owner.kind === "master" ? "master" : address.owner.id, key = `${owner}/${node.id}`;
    if (!units.some((u) => "key" in u && u.key === key)) continue;
    for (let slot = 1; slot <= 8; slot++) {
      const param = `macro${slot}`, id = `${key}\0${param}`;
      targets.set(id, { id, key, param, spec: { kind: "param", facts: { min: 0, max: 1 } }, offset: 0, initial: params[key]?.[param] ?? 0 });
    }
    for (const macro of ChainCanvasData.parse(node.state.data).macros) for (const [index, target] of macro.targets.entries()) {
      const resolved = canvasTarget(owner, `${node.id}:${target.node}`, target.param, song, (type) => modules.has(type));
      const param = resolved.param, unit = units.find((u) => "key" in u && u.key === resolved.key);
      const fact = unit && "type" in unit ? modules.get(unit.type)?.params?.find((f) => f.name === param) : undefined;
      if (!fact) throw new Error(`Canvas macro ${macro.slot} targets unknown parameter ${target.node}/${target.param}.`);
      const id = `${resolved.key}\0${param}`;
      targets.set(id, { id, key: resolved.key, param, spec: { kind: "param", facts: fact }, offset: 0, initial: params[resolved.key]?.[param] ?? fact.default ?? fact.min });
      rows.push({ id: `canvas:${key}/macro${macro.slot}/${index}`, source: { kind: "canvasMacro", unit: key, param: `macro${macro.slot}` }, target: id,
        c: { min: target.min, max: target.max, curve: target.curve, invert: target.invert, mode: "set", depth: 1 }, smoothMs: 0, on: true });
    }
  }
  return { rows, targets: [...targets.values()] };
}

export type BaySong = { tempo: TempoMap; loop: { enabled: boolean; start: number; end: number }; sections: { start: number; length: number }[]; meter: { beat: number; numerator: number; denominator: number }[] };

export type BayPlan = { targets: BayTargetPlan[]; rows: BayRowPlan[]; song: BaySong;
  /** The control and macro nodes the rows read or drive, with their resting value (unit space), in an order where a node that drives another comes first (their targets are `nodeTargetId`). */
  nodes?: { key: string; value: number }[];
  /** The modulator nodes of the song (they run whether or not a cable uses them, so the page can show their value). */
  modulators?: ModPlan[];
  /** The painted shapes' layer axes (shape.ts reads them): they run whether or not a cable uses them. */
  shapes?: ShapePlan[] };

/** What the runtime reads from the engine. */
export interface BaySink {
  /** The largest post-fader sample of a strip (either channel) in the block that just ended. */
  stripPeak(key: string): number;
  readParam(key: string, name: string): number | undefined;
}

/** A parameter for the engine to set. `ramp` is in frames (strips); a Faust parameter has its own smoothing. */
export type BayOut = { key: string; param: string; value: number; ramp?: number };

type NodeState = { /** The value as of the last block edge (what readers see). NaN before the first evaluation. */ value: number; /** The plan's resting value as of the last plan: a plan with another value is a song edit, which becomes the base. */ planValue: number; /** A hand holds the node: its own value wins over the cables into it. */ held: boolean };
type TargetState = { held?: boolean; node?: NodeState; plan: BayTargetPlan; spec: ConnSpec; base: number; rows: RowState[]; dirty: boolean; applied: boolean; /** The target this one carries (`follow`), and the targets that carry this one. */ leader?: TargetState; followers: TargetState[] };
type RowState = { plan: BayRowPlan; target: TargetState; /** A note-clock shape, or the instrument's own note velocity and pitch, into a parameter of that voiced instrument: each voice has its own value. */ perVoice?: boolean; /** The source as the row last saw it (NaN until there is one). */ src: number; /** The value it was last evaluated with. */ last: number; /** The smoothed source. */ smooth: number };

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The target's converter spec. */
export function specOfTarget(s: BaySpec): ConnSpec {
  if (s.kind === "node") return MACRO_SPEC;
  return s.kind === "strip"
    ? specFromParam(s.param === "pan" ? { min: -1, max: 1, kind: "pan" } : { min: -96, max: 12, taper: "db" })
    : specOf(s.facts);
}

type ShapeState = { plan: ShapePlan; shape: Shape; layer: ShapeLayer; /** Playback frame (engine frame + offset) of the last note-on that started the clock; NaN before the first. */ noteAbs: number; /** The value as of the last block edge; NaN while a note clock has not started. */ value: number; rows: RowState[] };

export class BayRuntime {
  readonly stats = { ticks: 0, evals: 0 };
  /** Engine frame + this = the playback frame (export starts its engine at a beat, with latency). */
  offsetFrames = 0;
  /**
   * The engine applies the cables whose source is a control or a macro (a node). True by default (an offline render, a test). The live
   * transport sets it false until the page hands those cables over (`RenderAhead.setEngineControls`), so a page that still pushes the values
   * its cables make through knob slots is never applied twice: with it false those rows do not run.
   */
  ownNodes = true;
  private targets = new Map<string, TargetState>();
  private nodeOrder: TargetState[] = [];
  private nodeReaders = new Map<string, RowState[]>();
  private rows: RowState[] = [];
  private byNote = new Map<string, RowState[]>();
  private mods = new Map<string, Modulator>();
  /** Modulators by the instrument unit whose note-ons may restart them, and the rows that read a modulator by its key. */
  private byInstrument = new Map<string, Modulator[]>();
  private modRows = new Map<string, RowState[]>();
  private evaluationOrder: string[] = [];
  private modTargets = new Map<string, TargetState[]>();
  private shapes = new Map<string, ShapeState>();
  /** The accent circuit per instrument unit: its value `x` at playback frame `at` (engine frame + offset). */
  private accents = new Map<string, { x: number; at: number }>();
  /** Note-clock shapes by the instrument unit whose note-ons restart them. */
  private shapesByUnit = new Map<string, ShapeState[]>();
  /** Targets that have per-voice shape rows: the engine applies them voice by voice at each block edge. */
  voiceTargets: { id: string; key: string; param: string }[] = [];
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
      // A node's resting value: a plan with another value than the last plan is a song edit (it becomes the base); a live move (`setNode`) survives other edits.
      const node: NodeState | undefined = t.spec.kind === "node" ? { value: before?.node?.value ?? NaN, planValue: t.initial, held: before?.node?.held ?? false } : undefined;
      const base = before === undefined ? t.initial : node && before.node && before.node.planValue !== t.initial ? t.initial : before.base;
      this.targets.set(t.id, { held: before?.held ?? false, plan: t, spec: specOfTarget(t.spec), base, rows: [], dirty: true, applied: before?.applied ?? false, followers: [], ...(node ? { node } : {}) });
    }
    this.nodeOrder = (plan.nodes ?? []).flatMap((n) => { const t = this.targets.get(nodeTargetId(n.key)); return t?.node ? [t] : []; });
    this.nodeReaders.clear();
    for (const t of this.targets.values()) {
      const leader = t.plan.follow === undefined ? undefined : this.targets.get(t.plan.follow);
      if (leader) { t.leader = leader; leader.followers.push(t); }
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
    const oldShapes = this.shapes;
    this.shapes = new Map();
    this.shapesByUnit.clear();
    for (const sp of plan.shapes ?? []) {
      const before = oldShapes.get(sp.key);
      const shape: Shape = { id: sp.key, name: "", lengthBeats: sp.lengthBeats, layers: [], clock: sp.clock, grid: 0.25 };
      const layer: ShapeLayer = { id: "l", name: "", colour: "", points: sp.axis === "y" ? sp.points : [], ...(sp.axis === "z" ? { z: sp.points } : {}), muted: false };
      const st: ShapeState = { plan: sp, shape, layer, noteAbs: before?.noteAbs ?? NaN, value: before?.value ?? NaN, rows: [] };
      this.shapes.set(sp.key, st);
      if (sp.unit && sp.clock.kind === "note") this.shapesByUnit.set(sp.unit, [...(this.shapesByUnit.get(sp.unit) ?? []), st]);
    }
    const voiceTargets = new Map<string, { id: string; key: string; param: string }>();
    for (const p of plan.rows) {
      const target = this.targets.get(p.target);
      if (!target || (p.source.kind === "modulator" && !this.mods.has(p.source.key)) || (p.source.kind === "shape" && !this.shapes.has(p.source.key)) || (p.source.kind === "node" && !this.targets.get(nodeTargetId(p.source.key))?.node)) continue;
      const before = oldRows.get(p.id);
      const r: RowState = { plan: p, target, src: before?.src ?? NaN, last: before?.last ?? NaN, smooth: before?.smooth ?? NaN };
      this.rows.push(r);
      target.rows.push(r);
      if (p.source.kind === "note") {
        this.byNote.set(p.source.unit, [...(this.byNote.get(p.source.unit) ?? []), r]);
        if (p.source.ref !== "accent_build" && target.plan.voices && target.plan.key === p.source.unit && target.plan.spec.kind === "param") {
          r.perVoice = true;
          r.src = r.last = r.smooth = NaN;
          voiceTargets.set(target.plan.id, { id: target.plan.id, key: target.plan.key, param: target.plan.param });
        }
      }
      else if (p.source.kind === "node") this.nodeReaders.set(p.source.key, [...(this.nodeReaders.get(p.source.key) ?? []), r]);
      else if (p.source.kind === "modulator") this.modRows.set(p.source.key, [...(this.modRows.get(p.source.key) ?? []), r]);
      else if (p.source.kind === "shape") {
        const st = this.shapes.get(p.source.key)!;
        st.rows.push(r);
        if (st.plan.voices && st.plan.unit === target.plan.key && target.plan.spec.kind === "param") {
          r.perVoice = true;
          r.src = r.last = r.smooth = NaN;
          voiceTargets.set(target.plan.id, { id: target.plan.id, key: target.plan.key, param: target.plan.param });
        }
      }
    }
    this.voiceTargets = [...voiceTargets.values()];
    const ids = [...this.nodeOrder.map((n) => `node:${n.plan.param}`), ...[...this.mods.keys()].map((key) => `mod:${key}`)];
    const dependencyTarget = (t: TargetState) => t.node ? `node:${t.plan.param}` : this.mods.has(t.plan.key) ? `mod:${t.plan.key}` : undefined;
    const edges = this.rows.flatMap((r) => {
      const from = r.plan.source.kind === "node" ? `node:${r.plan.source.key}` : r.plan.source.kind === "modulator" ? `mod:${r.plan.source.key}` : undefined;
      const to = dependencyTarget(r.target);
      return from && to ? [{ from, to }] : [];
    });
    const sorted = sortConnections(ids, edges);
    if ("cycle" in sorted) throw new Error(`Cables loop: ${sorted.cycle.join(" → ")}. A source can't end up driving itself.`);
    this.evaluationOrder = sorted.order;
    this.modTargets.clear();
    for (const t of this.targets.values()) if (this.mods.has(t.plan.key)) this.modTargets.set(t.plan.key, [...(this.modTargets.get(t.plan.key) ?? []), t]);
  }

  /** True when any row needs the runtime. */
  get active() { return this.rows.length > 0 || this.mods.size > 0 || this.shapes.size > 0; }

  /**
   * The current value (unit space) of modulator `key` (`${channel}/${node}`) or of a shape layer's axis (`shape:<id>/<layer>/<axis>`),
   * as of the last block edge, for the page's rings and tiles; undefined for an unknown key, and for a note-clock shape before its first note.
   */
  modulatorValue(key: string): number | undefined {
    const st = this.shapes.get(key);
    if (st) return Number.isNaN(st.value) ? undefined : st.value;
    return this.mods.get(key)?.value;
  }

  /** Beats of the tempo map between two playback frames (engine frame + offset). */
  private beatsBetween(fromAbs: number, toAbs: number) {
    const t = this.song.tempo;
    return Math.max(0, beatAt(t, toAbs / this.sampleRate) - beatAt(t, fromAbs / this.sampleRate));
  }

  /** A shape axis's value for the block at `frame`: song clock from the (loop-folded) song position, note clock from the last note-on. */
  private shapeAt(st: ShapeState, frame: number, pos: number): number {
    const c = st.plan.clock;
    if (c.kind === "song") return layerValue(st.shape, st.layer, st.plan.axis, pos - c.start) ?? NaN;
    if (c.kind === "blocks") { const local = blockClock(st.plan.placements, pos); return local === undefined ? NaN : (layerValue(st.shape, st.layer, st.plan.axis, local) ?? NaN); }
    if (Number.isNaN(st.noteAbs)) return NaN;
    return layerValue(st.shape, st.layer, st.plan.axis, this.beatsBetween(st.noteAbs, frame + this.offsetFrames)) ?? NaN;
  }

  /**
   * The value (plus the target's offset) of target `id` for one sounding voice, for the block at `frame`: the target's base, the rows
   * that are unit-wide (as of the last block edge) and the voice's own rows (its note clock, its velocity, its pitch). undefined
   * when no row is active.
   */
  voiceOut(id: string, voice: VoiceInfo, frame: number): number | undefined {
    const t = this.targets.get(id);
    return t ? this.valueVoice(t, voice.on + this.offsetFrames, frame + this.offsetFrames, voice) : undefined;
  }

  private valueVoice(t: TargetState, onAbs: number, nowAbs: number, note?: { note: number; vel: number; accent?: boolean }): number | undefined {
    if (t.held) return t.base + t.plan.offset;
    const inputs: { c: Converter; source: number }[] = [];
    for (const r of t.rows) {
      if (!r.plan.on) continue;
      let source = r.src;
      if (r.perVoice) {
        const s = r.plan.source;
        if (s.kind === "shape") { const st = this.shapes.get(s.key)!; source = layerValue(st.shape, st.layer, st.plan.axis, this.beatsBetween(onAbs, nowAbs)) ?? NaN; }
        else if (s.kind === "note") source = !note ? NaN : s.ref === "velocity" ? clamp01(note.vel / 127) : s.ref === "accent" ? (note.accent ? 1 : 0) : clamp01(note.note / 127);
      }
      if (!Number.isNaN(source)) inputs.push({ c: r.plan.c, source });
    }
    return inputs.length === 0 ? undefined : resolve(t.spec, t.base, inputs) + t.plan.offset;
  }

  /** The current native parameter, including a speed edit pending at the next block. */
  modulatorRead(key: string, param: string): number | undefined {
    return this.mods.get(key)?.paramValue(param);
  }

  /** A parameter event for a native modulator; ordinary writes change its cable base. */
  modulatorParam(key: string, param: string, value: number, fromBay = false): boolean {
    const m = this.mods.get(key);
    if (!m) return false;
    m.setParam(param, fromBay ? value : (this.base(key, param, value) ?? value));
    return true;
  }

  /** The song's clock at `frame` (an engine frame) for the modulators. */
  private clock(frame: number): ModClock {
    const s = this.song, seconds = (frame + this.offsetFrames) / this.sampleRate, beat = beatAt(s.tempo, seconds), pos = songPosition(beat, s.loop);
    const b = barsAt(s.meter, pos);
    return { seconds, beat, pos, bpm: bpmAt(s.tempo, pos), bars: b.bars, barsPlay: barsAt(s.meter, beat).bars, barIndex: b.index, inBar: b.inBar };
  }

  private value(t: TargetState): number | undefined {
    if (t.held) return t.base;
    const inputs: { c: Converter; source: number }[] = [];
    for (const r of t.rows) if (r.plan.on && !Number.isNaN(r.src)) inputs.push({ c: r.plan.c, source: r.src });
    return inputs.length === 0 ? undefined : resolve(t.spec, t.base, inputs);
  }

  /** How far the target this one follows is moved off its base by its cables now (dB for a fader); 0 when nothing moves it. */
  private delta(t: TargetState): number {
    const l = t.leader;
    if (!l) return 0;
    const v = this.value(l);
    return v === undefined ? 0 : v - l.base;
  }

  private out(t: TargetState, value: number): BayOut {
    return { key: t.plan.key, param: t.plan.param, value: value + t.plan.offset + this.delta(t), ...(t.plan.spec.kind === "strip" ? { ramp: BLOCK } : {}) };
  }

  /** What to apply for a target now: the modulated value, or its base when it has just lost its last active row. */
  private evaluate(t: TargetState, into: BayOut[]) {
    this.stats.evals++;
    const v = this.value(t);
    if (v === undefined) {
      // A follower whose leader is moved is applied even without rows of its own.
      const moved = this.delta(t) !== 0;
      if (t.applied || moved) { t.applied = moved; into.push(this.out(t, t.base)); }
    } else {
      t.applied = true;
      into.push(this.out(t, v));
    }
    for (const f of t.followers) into.push(this.out(f, this.value(f) ?? f.base));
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
    const clock = this.clock(frame);
    if (this.shapes.size > 0) {
      for (const st of this.shapes.values()) st.value = this.shapeAt(st, frame, clock.pos);
    }
    for (const r of this.rows) {
      const p = r.plan;
      if (!p.on || p.source.kind === "node" || p.source.kind === "modulator" || p.source.kind === "canvasMacro" || (p.source.kind === "note" && p.source.ref !== "accent_build")) continue; // a node's readers are fed below, after the nodes are evaluated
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
      } else if (s.kind === "note") raw = clamp01(this.accentAt(s.unit, frame));
      else if (s.kind === "shape") {
        if (r.perVoice) continue;
        raw = this.shapes.get(s.key)!.value;
        if (Number.isNaN(raw)) {
          // A note clock that has not started, or a modulation block that has ended (or not begun): the row lets go and the target keeps (or returns to) its base.
          if (!Number.isNaN(r.src)) { r.src = r.last = r.smooth = NaN; r.target.dirty = true; }
          continue;
        }
      } else continue;
      this.feed(r, raw);
    }
    // Settle each control/macro or modulator after everything that drives it. Native parameters
    // are applied here, before tick, so a multi-hop chain has no extra block of delay.
    for (const id of this.evaluationOrder) {
      if (id.startsWith("node:")) {
        const n = this.targets.get(nodeTargetId(id.slice(5)))!;
        const changed = n.dirty ? this.evaluateNode(n) : false;
        n.dirty = false;
        if (!this.ownNodes && !n.plan.param.startsWith("midi:")) continue;
        for (const r of this.nodeReaders.get(n.plan.param) ?? []) if (r.plan.on && (changed || r.plan.smoothMs > 0)) this.feed(r, n.node!.value);
      } else {
        const m = this.mods.get(id.slice(4))!;
        for (const t of this.modTargets.get(m.key) ?? []) if (t.dirty) {
          t.dirty = false;
          const writes: BayOut[] = [];
          this.evaluate(t, writes);
          for (const o of writes) this.modulatorParam(o.key, o.param, o.value, true);
        }
        m.tick(clock, m.strip ? peak(m.strip) : 0);
        for (const r of this.modRows.get(m.key) ?? []) if (r.plan.on) this.feed(r, clamp01(m.value));
      }
    }
    // Canvas macros read effective sliders after the ordinary source graph has
    // settled, so a control/LFO cable into a macro also takes effect this block.
    for (const r of this.rows) if (r.plan.on && r.plan.source.kind === "canvasMacro") {
      const s = r.plan.source, target = this.targets.get(`${s.unit}\0${s.param}`);
      const value = target ? this.value(target) ?? target.base : sink.readParam(s.unit, s.param);
      if (value === undefined) throw new Error(`Canvas macro ${s.unit}/${s.param} is unavailable.`);
      this.feed(r, clamp01(value));
    }
    for (const t of this.targets.values()) if (t.dirty) { t.dirty = false; this.evaluate(t, outs); }
    return outs;
  }

  /** A source's value reaches a row: smoothed (a one-pole at the block rate: a fixed step, the same at any chunk size), and when it moved its target is evaluated again. */
  private feed(r: RowState, raw: number) {
    const p = r.plan;
    const v = p.smoothMs > 0 && !Number.isNaN(r.smooth) ? r.smooth + (1 - Math.exp(-(this.dt * 1000) / p.smoothMs)) * (raw - r.smooth) : raw;
    r.smooth = v;
    if (Number.isNaN(r.last) || Math.abs(v - r.last) > EPSILON) { r.last = v; r.src = v; r.target.dirty = true; }
  }

  /** A node's value now: the hand's (its base) when held, else its base with the cables into it. True when it moved by more than EPSILON. */
  private evaluateNode(n: TargetState): boolean {
    const node = n.node!;
    const v = node.held ? n.base : (this.value(n) ?? n.base);
    const changed = Number.isNaN(node.value) || Math.abs(v - node.value) > EPSILON;
    node.value = v;
    return changed;
  }

  /** A control or macro moved (the `@node` event): its resting value is `value` (unit space) and it is evaluated again at the next block edge. */
  setNode(key: string, value: number) {
    const t = this.targets.get(nodeTargetId(key));
    if (!t?.node) return;
    t.base = value < 0 ? 0 : value > 1 ? 1 : value;
    t.dirty = true;
  }

  /** Touch takeover for nodes and parameter target ids: the live base wins while held; release resumes cables at the next block edge. */
  holdNode(key: string, held: boolean) {
    const t = this.targets.get(nodeTargetId(key));
    if (!t?.node) {
      const parameter = this.targets.get(key);
      if (parameter) { parameter.held = held; parameter.dirty = true; }
      return;
    }
    if (t.node.held === held) return;
    t.node.held = held;
    t.dirty = true;
  }

  /** The value of a node as of the last block edge (unit space); undefined for an unknown node or before the first block. */
  nodeValue(key: string): number | undefined {
    const v = this.targets.get(nodeTargetId(key))?.node?.value;
    return v === undefined || Number.isNaN(v) ? undefined : v;
  }

  /** Hand the cables of the nodes to the engine (true) or back to the page (false): the rows that start at a node run or are paused, and the targets are evaluated again. */
  setOwnNodes(own: boolean) {
    if (this.ownNodes === own) return;
    this.ownNodes = own;
    for (const [key, rs] of this.nodeReaders) if (!key.startsWith("midi:")) for (const r of rs) { r.src = r.last = r.smooth = NaN; r.target.dirty = true; }
  }

  /** The accent circuit of instrument `unit` at engine frame `frame`. */
  private accentAt(unit: string, frame: number): number {
    const a = this.accents.get(unit);
    return a ? accentDecay(a.x, Math.max(0, frame + this.offsetFrames - a.at) / this.sampleRate) : 0;
  }

  /** The transport's anchor: the accent circuit of `unit` is `x` at engine frame `frame` (re-derived from the notes before a window, so a seek is exact). */
  anchorAccent(unit: string, x: number, frame: number) {
    this.accents.set(unit, { x, at: frame + this.offsetFrames });
    for (const r of this.byNote.get(unit) ?? []) if (r.plan.source.kind === "note" && r.plan.source.ref === "accent_build" && r.plan.on) { r.src = r.last = clamp01(x); r.target.dirty = true; }
  }

  /**
   * A note-on of instrument unit `unit`: its note rows take the new value and the targets they drive are evaluated
   * now, for the engine to set at the note's frame (the core applies a parameter of the unit itself to the one voice).
   */
  noteOn(unit: string, note: number, velocity: number, frame = 0, legato = false, accent = false): BayOut[] {
    const outs: BayOut[] = [];
    const hit = new Set<TargetState>();
    // The accent circuit: an accented note-on pushes it up from where it has fallen to.
    let build = this.accentAt(unit, frame);
    if (accent) { build = accentHit(build); this.accents.set(unit, { x: build, at: frame + this.offsetFrames }); }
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
    // Shapes on a note clock restart at the note's frame (a slid note does not restart them). The cables that read one see its
    // first value now (unsmoothed ones; a per-voice one is applied to the voice that takes the note), the others at the next edge.
    if (!legato) {
      for (const st of this.shapesByUnit.get(unit) ?? []) {
        st.noteAbs = frame + this.offsetFrames;
        const v0 = layerValue(st.shape, st.layer, st.plan.axis, 0) ?? NaN;
        for (const r of st.rows) {
          if (!r.plan.on) continue;
          if (r.perVoice) { hit.add(r.target); continue; }
          if (r.plan.smoothMs > 0 || Number.isNaN(v0)) continue;
          r.src = r.last = v0;
          hit.add(r.target);
        }
      }
    }
    for (const r of this.byNote.get(unit) ?? []) {
      if (!r.plan.on) continue;
      const s = r.plan.source as Extract<BaySource, { kind: "note" }>;
      if (s.ref === "accent_build") { if (!accent) continue; r.src = r.last = clamp01(build); hit.add(r.target); continue; }
      if (!r.perVoice) r.src = r.last = s.ref === "velocity" ? clamp01(velocity / 127) : s.ref === "accent" ? (accent ? 1 : 0) : clamp01(note / 127);
      hit.add(r.target);
    }
    // A note or a modulator that drives a control: the control and everything that reads it are settled now, in order.
    for (const n of this.nodeOrder) {
      if (!hit.has(n)) continue;
      n.dirty = false;
      const changed = this.evaluateNode(n);
      if (!this.ownNodes) continue;
      for (const r of this.nodeReaders.get(n.plan.param) ?? []) if (r.plan.on && changed) { this.feed(r, n.node!.value); if (r.target.dirty) { r.target.dirty = false; hit.add(r.target); } }
    }
    for (const t of hit) {
      if (t.node) continue;
      if (t.plan.key === unit && t.rows.some((r) => r.perVoice)) {
        // A per-voice target: the new voice starts at its own clock zero; the other rows are as they are.
        this.stats.evals++;
        const v = this.valueVoice(t, frame + this.offsetFrames, frame + this.offsetFrames, { note, vel: velocity, accent });
        if (v !== undefined) { t.applied = true; outs.push({ key: t.plan.key, param: t.plan.param, value: v }); }
      } else this.evaluate(t, outs);
    }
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
    const v = this.value(t), d = this.delta(t);
    if (v === undefined) return d === 0 ? undefined : t.base + t.plan.offset + d;
    return v + t.plan.offset + d;
  }

  /** What the targets that carry `key`/`param` (a post-fader send carries its fader) must be set to after an ordinary event moved it. */
  dependents(key: string, param: string): BayOut[] {
    const t = this.targets.get(`${key}\0${param}`);
    return t ? t.followers.map((f) => this.out(f, this.value(f) ?? f.base)) : [];
  }
}
