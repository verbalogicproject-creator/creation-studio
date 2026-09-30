// Connections: a source (a macro, later an LFO or an envelope) moving a target parameter, through a
// CONVERTER built from the target's own spec. Pure, no DOM, no React, no imports: unit space in and out,
// so the engine can reuse it later for LFOs.
//
// UNIT SPACE is the parameter's own track, 0..1: a frequency moves on its log taper (so an even source sweep is an even
// musical one), a level in dB is straight in dB, a time is log, a percent is straight. A connection says where along
// that track it reaches (`min` to `max`, in the parameter's own units), and how:
//   mode "add" (default)  base + depth * shape(source) * (umax - umin)   the macro MODULATES around the knob's own value
//   mode "set"            umin + (umax - umin) * shape(source)           the macro REPLACES it (absolute)
//   invert                the source runs backwards (1 - source) before the curve
//   bipolar (pan)         "add" swings both ways around the centre: depth * (2 * shape - 1) * (umax - umin) / 2
// Several connections on one target SUM in unit space and the total is clamped to 0..1. The result then goes through the
// target's own rules: a SWITCH is a threshold at 0.5 (on above it), a STEPPED parameter snaps to its step.
//
// Sources that are themselves macros chain: `sortConnections` orders them once (topologically) and refuses a cycle.

// GAIN CURVES (A8-gain). On a target in dB, `gain` moves the source linearly in AMPLITUDE between min and max (as gains; a
// minimum of -96 dB or lower is true silence), so a "set" cable reaches silence; `equal-power` runs the amplitude as sin(u*pi/2)
// (an inverted cable gives the cos half, so two cables make a crossfade whose powers sum to 1). Both work on "set" cables in dB;
// on an "add" cable, and on a target that is not in dB, `gain` is linear and `equal-power` is sin(u*pi/2) in unit space.

export type ConvCurve = "linear" | "exponential" | "logarithmic" | "hold" | "gain" | "equal-power";
/** The curves a cable offers (the schema's `hold` is an automation curve: here it is a step that opens at the top of the source). */
export const CURVES: readonly ConvCurve[] = ["linear", "exponential", "logarithmic"];
/** The curves the converter understands, including the gain pair (the schema's `Curve` enum takes `gain` and `equal-power`; the cable sheet still lists `CURVES`). */
export const ALL_CURVES: readonly ConvCurve[] = [...CURVES, "gain", "equal-power"];

/** The track of a parameter. */
export type Track = { toPos(value: number): number; fromPos(pos: number): number };

/** What the converter needs to know about a target. */
export type ConnSpec = {
  min: number;
  max: number;
  track: Track;
  /** A grid the value snaps to (Faust's step); omitted or 0 for continuous. */
  step?: number;
  /** A two-state parameter: the result is `min` or `max`, switching at 0.5 of unit space. */
  kind: "continuous" | "switch";
  /** Centre-based (pan): an "add" connection swings both ways around the knob. */
  bipolar?: boolean;
  /** The value is a level in dB: the gain curves work in amplitude. */
  db?: boolean;
};

export type Converter = { min: number; max: number; curve: ConvCurve; mode: "set" | "add"; depth: number; invert: boolean };
export const DEFAULT_CONNECTION: Pick<Converter, "mode" | "depth" | "invert"> = { mode: "add", depth: 1, invert: false };

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);

// ---------- tracks and specs ----------

export const straightTrack = (min: number, max: number): Track => ({
  toPos: (v) => (max === min ? 0 : clamp01((v - min) / (max - min))),
  fromPos: (p) => min + clamp01(p) * (max - min),
});

export const logTrack = (min: number, max: number): Track => {
  const lo = Math.max(min, 1e-9), span = Math.log(max / lo);
  return { toPos: (v) => (v <= lo || span <= 0 ? 0 : clamp01(Math.log(v / lo) / span)), fromPos: (p) => lo * Math.exp(clamp01(p) * span) };
};

/** A parameter as a descriptor gives it. Frequencies and times run on a log track when the range allows it (minimum above zero). */
export type ParamFacts = { name?: string; min: number; max: number; unit?: string; curve?: "lin" | "log"; step?: number };

export function specOf(p: ParamFacts): ConnSpec {
  const log = p.min > 0 && (p.curve === "log" || p.unit === "Hz" || p.unit === "s");
  const step = p.step !== undefined && p.step > 0 ? p.step : undefined;
  const kind = p.min === 0 && p.max === 1 && step === 1 ? "switch" : "continuous";
  const bipolar = p.min < 0 && p.max > 0 && p.min === -p.max && p.unit === undefined;
  return { min: p.min, max: p.max, track: log ? logTrack(p.min, p.max) : straightTrack(p.min, p.max), ...(step === undefined ? {} : { step }), kind, ...(bipolar ? { bipolar } : {}), ...(p.unit === "dB" ? { db: true } : {}) };
}

/** A macro's own 0..1 value, as a target of another macro. */
export const MACRO_SPEC: ConnSpec = { min: 0, max: 1, track: straightTrack(0, 1), kind: "continuous" };

/** A parameter value to unit space (0..1). */
export const toUnit = (spec: ConnSpec, value: number): number => clamp01(spec.track.toPos(Math.min(Math.max(value, Math.min(spec.min, spec.max)), Math.max(spec.min, spec.max))));

/** Unit space back to a parameter value: through the track, then the target's rules (a switch, a step). */
export function fromUnit(spec: ConnSpec, unit: number): number {
  const u = clamp01(unit);
  if (spec.kind === "switch") return u >= 0.5 ? spec.max : spec.min;
  let v = spec.track.fromPos(u);
  if (spec.step !== undefined) v = spec.min + Math.round((v - spec.min) / spec.step) * spec.step;
  v = Math.min(Math.max(v, Math.min(spec.min, spec.max)), Math.max(spec.min, spec.max));
  // A snapped value carries no float dust (0.1 + 0.2).
  return Number(v.toPrecision(12));
}

/**
 * A target parameter as the engine knows it (a module descriptor's parameter, or a strip's range): `taper` log for
 * frequencies and times, `lin` for a straight range, `db` for a level in dB (straight in dB). `kind` says how values behave:
 * `switch` (two states), `stepped` (snaps to `step`), `pan` (centre-based), `continuous`.
 */
export type TargetSpec = { min: number; max: number; taper?: "lin" | "log" | "db"; step?: number; kind?: "continuous" | "switch" | "stepped" | "pan" };

/** The converter's spec from a TargetSpec. */
export function specFromParam(p: TargetSpec): ConnSpec {
  const log = p.taper === "log" && p.min > 0;
  const step = p.step !== undefined && p.step > 0 ? p.step : undefined;
  const kind = p.kind === "switch" ? "switch" : "continuous";
  return { min: p.min, max: p.max, track: log ? logTrack(p.min, p.max) : straightTrack(p.min, p.max), ...(step === undefined || p.kind === "switch" ? {} : { step }), kind, ...(p.kind === "pan" ? { bipolar: true } : {}), ...(p.taper === "db" ? { db: true } : {}) };
}

/** The strip targets' ranges: fader and send level in dB, pan from -1 to 1. */
export const STRIP_SPECS: Record<"volDb" | "pan" | "sendLevel", ConnSpec> = {
  volDb: specFromParam({ min: -96, max: 12, taper: "db" }),
  pan: specFromParam({ min: -1, max: 1, kind: "pan" }),
  sendLevel: specFromParam({ min: -96, max: 12, taper: "db" }),
};

// ---------- the converter ----------

/** The shape of the source before it is scaled: where along the reach a source value lands, 0..1 in and out. */
export function shapeCurve(curve: ConvCurve, u: number): number {
  const x = clamp01(u);
  return curve === "linear" || curve === "gain" ? x : curve === "exponential" ? x * x : curve === "hold" ? (x >= 1 ? 1 : 0) : curve === "equal-power" ? Math.sin((x * Math.PI) / 2) : Math.sqrt(x);
}

/** A "set" cable with a gain curve on a dB target: the amplitude between the ends' gains, back to dB (silence at or below -96 dB: the spec's floor). */
function gainUnit(spec: ConnSpec, c: Converter, s: number): number {
  const gain = (db: number) => (db <= -96 ? 0 : 10 ** (db / 20));
  const g0 = gain(c.min), g1 = gain(c.max);
  const g = g0 + (g1 - g0) * s; // s is already shaped: linear for gain, sin for equal-power
  return toUnit(spec, g <= 1e-5 ? Math.min(spec.min, spec.max) : 20 * Math.log10(g));
}

/** The source as the connection sees it (inverted or not), then shaped. */
const shaped = (c: Converter, source: number) => shapeCurve(c.curve, c.invert ? 1 - clamp01(source) : clamp01(source));

export type Input = { c: Converter; /** The source's value, 0..1. */ source: number };

/**
 * The target's value, in its own units, from its base (the knob's own value) and the connections on it. "set" connections
 * replace the base in unit space (the last one wins), every "add" connection adds its share, the sum is clamped to 0..1,
 * and the target's own rules apply (switch threshold, step).
 */
export function resolve(spec: ConnSpec, base: number, inputs: readonly Input[]): number {
  if (inputs.length === 0) return base;
  let u = toUnit(spec, base);
  let sum = 0;
  for (const { c, source } of inputs) {
    const a = toUnit(spec, c.min), b = toUnit(spec, c.max), s = shaped(c, source);
    if (c.mode === "set") u = spec.db === true && (c.curve === "gain" || c.curve === "equal-power") ? gainUnit(spec, c, s) : a + (b - a) * s;
    else sum += spec.bipolar === true ? c.depth * (2 * s - 1) * ((b - a) / 2) : c.depth * s * (b - a);
  }
  return fromUnit(spec, u + sum);
}

/** The reach of one connection as the ring draws it, in the target's own units: where the value goes as the source runs 0 to 1. */
export function reach(spec: ConnSpec, base: number, c: Converter): [number, number] {
  const at = (source: number) => resolve(spec, base, [{ c, source }]);
  const lo = at(0), hi = at(1);
  return lo <= hi ? [lo, hi] : [hi, lo];
}

// ---------- chaining ----------

export type Edge = { from: string; to: string };

/** Orders the sources so every source is resolved before what it drives; or names the cycle. Stable for equal depth. */
export function sortConnections(ids: readonly string[], edges: readonly Edge[]): { order: string[] } | { cycle: string[] } {
  const order: string[] = [];
  const state = new Map<string, 0 | 1 | 2>(); // 1 = on the path, 2 = done
  const incoming = (id: string) => edges.filter((e) => e.to === id).map((e) => e.from);
  let cycle: string[] | undefined;
  const visit = (id: string, path: string[]) => {
    if (cycle !== undefined || state.get(id) === 2) return;
    if (state.get(id) === 1) {
      cycle = [...path.slice(path.indexOf(id)), id];
      return;
    }
    state.set(id, 1);
    for (const from of incoming(id)) visit(from, [...path, id]);
    state.set(id, 2);
    if (cycle === undefined) order.push(id);
  };
  for (const id of ids) visit(id, []);
  return cycle === undefined ? { order } : { cycle };
}

/** The sentence for the panel: "Macro 1 would drive itself through Macro 2." */
export function cycleMessage(names: readonly string[]): string {
  const unique = names.filter((n, i) => names.indexOf(n) === i);
  return unique.length <= 1 ? `${unique[0] ?? "A macro"} cannot drive itself.` : `${unique[0]} would end up driving itself through ${unique.slice(1).join(" and ")}. Connections cannot go round in a circle.`;
}

/** The validator's sentence for a cycle (`validateSong`, the patch bay rules): the same shape, so the page and the engine say what the validator says. */
export const cycleProblem = (cycle: readonly string[]): string => `Cables loop: ${cycle.join(" → ")}. A source can't end up driving itself.`;

/** Would adding the edge from -> to make a cycle among `edges`? */
export const wouldCycle = (ids: readonly string[], edges: readonly Edge[], add: Edge): string[] | undefined => {
  const r = sortConnections(ids, [...edges, add]);
  return "cycle" in r ? r.cycle : undefined;
};

// ---------- time targets ----------

/** Note values as seconds at a tempo, for "Sync to tempo" on a time target. */
export function tempoPresets(bpm: number): { label: string; seconds: number }[] {
  const beat = 60 / Math.max(1, bpm);
  return [
    ["1/4", 1],
    ["1/8", 0.5],
    ["1/8 dotted", 0.75],
    ["1/16", 0.25],
    ["1/16 dotted", 0.375],
    ["1/32", 0.125],
  ].map(([label, beats]) => ({ label: label as string, seconds: Number((beat * (beats as number)).toFixed(6)) }));
}
