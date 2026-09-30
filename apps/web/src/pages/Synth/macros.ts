// Macros: four knobs per instrument channel, each driving any number of the instrument's parameters between
// a minimum and a maximum along a curve. Stored in the instrument patch's `macros` (the schema's
// `Patch.macros`: id, name, value 0..1, targets { target: { node, param }, min, max, curve }).
//
// WHERE THE DERIVED VALUES LIVE. The song stores the macro's VALUE and its targets, never the parameter values
// the macro makes. A target's value is computed by `paramValue` (params.ts): a macro beats the parameter's own
// stored value (the schema's precedence: live touch > automation > macro > stored value). So
//  - undo, redo, a reload and an agent's edit need nothing special: the song changes, `paramValue` reads the
//    new macro value, and audio.ts (pushBound) sends what it says to the engine;
//  - every macro target gets an engine slot as soon as it is in the song (audio.ts bindMacroSlots), because the engine
//    itself reads only the parameter's stored value from the song;
//  - while a macro knob is dragged, every target gets a live value (`liveParam`), and the song is edited once when it is let go.
// No test or engine code needs macros: the page derives.
//
// No DOM here.
import type { Command, Song } from "@creation-studio/synth";
import { clamp, clamp01, logTaper, type Taper } from "./controls/logic.ts";
import { defaultTaper, straightTaper, type ControlModel, type PanelModel } from "./layouts.ts";
import { moduleFacts, type ModuleParam } from "./modules.ts";

export const MACRO_COUNT = 4;
export type MacroCurve = "linear" | "exponential" | "logarithmic" | "hold";
export const MACRO_CURVES: readonly MacroCurve[] = ["linear", "exponential"];

export type MacroTarget = { target: { node: string; param: string }; min: number; max: number; curve: MacroCurve };
export type MacroModel = { id: string; name: string; value: number; targets: MacroTarget[] };

export const macroId = (n: number) => `m${n}`;
export const defaultMacroName = (n: number) => `Macro ${n}`;

const headOf = (song: Song, channelId: string) => song.channels.find((c) => c.id === channelId)?.instrument?.nodes[0];

/** The four macros of a channel, made up (value 0, no targets) where the song has none yet. */
export function macrosOf(song: Song, channelId: string): MacroModel[] {
  const have = song.channels.find((c) => c.id === channelId)?.instrument?.macros ?? [];
  return Array.from({ length: MACRO_COUNT }, (_, i) => {
    const m = have.find((x) => x.id === macroId(i + 1)) ?? have[i];
    return m === undefined ? { id: macroId(i + 1), name: defaultMacroName(i + 1), value: 0, targets: [] } : { id: m.id, name: m.name, value: m.value, targets: m.targets.map((t) => ({ target: { ...t.target }, min: t.min, max: t.max, curve: t.curve })) };
  });
}

/** The shape of the curve: where along min..max a macro value lands (0..1 in, 0..1 out). `hold` steps at the middle. */
export function shape(curve: MacroCurve, v: number): number {
  const x = clamp01(v);
  switch (curve) {
    case "linear":
      return x;
    case "exponential":
      return x * x;
    case "logarithmic":
      return Math.sqrt(x);
    case "hold":
      return x >= 0.5 ? 1 : 0;
  }
}

/** The track of a parameter as the page draws it: log for frequencies and times (when the range allows), else straight. */
export function nativeTaper(p: Pick<ModuleParam, "min" | "max" | "unit" | "curve">): Taper {
  return defaultTaper(p as ModuleParam) === "log" ? logTaper(p) : straightTaper(p);
}

/**
 * The value a macro at `value` gives one target. The interpolation runs along the parameter's own track (`taper`), so a
 * cutoff macro from 200 Hz to 6 kHz sweeps evenly by ear; without a taper it is straight. The result is inside the
 * parameter's range (`bounds`) and inside min..max whichever way round those are.
 */
export function deriveTarget(value: number, t: Pick<MacroTarget, "min" | "max" | "curve">, taper?: Taper, bounds?: { min: number; max: number }): number {
  const s = shape(t.curve, value);
  let v: number;
  if (taper === undefined) v = t.min + (t.max - t.min) * s;
  else {
    const a = taper.toPos(t.min), b = taper.toPos(t.max);
    v = taper.fromPos(a + (b - a) * s);
  }
  const lo = Math.min(t.min, t.max), hi = Math.max(t.min, t.max);
  v = clamp(v, lo, hi);
  return bounds === undefined ? v : clamp(v, bounds.min, bounds.max);
}

/** What the facts know about a parameter of the channel's instrument (range and track), if they have loaded. */
function paramOf(song: Song, channelId: string, param: string): ModuleParam | undefined {
  const id = headOf(song, channelId)?.module.id;
  return id === undefined ? undefined : moduleFacts(id)?.parameters.find((p) => p.name === param);
}

/** The value macros give a parameter of the channel's instrument, or undefined when no macro targets it. The last macro that does wins. */
export function macroValueFor(song: Song, channelId: string, nodeId: string, param: string): number | undefined {
  const macros = song.channels.find((c) => c.id === channelId)?.instrument?.macros ?? [];
  let out: number | undefined;
  for (const m of macros) {
    for (const t of m.targets) {
      if (t.target.node !== nodeId || t.target.param !== param) continue;
      const p = paramOf(song, channelId, param);
      out = deriveTarget(m.value, t, p === undefined ? undefined : nativeTaper(p), p === undefined ? undefined : { min: p.min, max: p.max });
    }
  }
  return out;
}

/** Every instrument parameter some macro targets, by channel: the engine slots audio.ts keeps bound. */
export function macroTargetList(song: Song): { channel: string; node: string; param: string }[] {
  const out: { channel: string; node: string; param: string }[] = [];
  for (const c of song.channels) for (const m of c.instrument?.macros ?? []) for (const t of m.targets) if (!out.some((o) => o.channel === c.id && o.param === t.target.param && o.node === t.target.node)) out.push({ channel: c.id, node: t.target.node, param: t.target.param });
  return out;
}

/** The live values to send while a macro is dragged to `value`: one per target, for the panel's own instrument. */
export function liveValues(song: Song, channelId: string, macro: MacroModel, value: number): { param: string; value: number }[] {
  return macro.targets.map((t) => {
    const p = paramOf(song, channelId, t.target.param);
    return { param: t.target.param, value: deriveTarget(value, t, p === undefined ? undefined : nativeTaper(p), p === undefined ? undefined : { min: p.min, max: p.max }) };
  });
}

// ---------- commands ----------

/** Rewrite the channel's macros (all four, made up where missing) as ONE command: the instrument patch copied with `macros` replaced. */
function writeMacros(song: Song, channelId: string, change: (macros: MacroModel[]) => MacroModel[]): Command | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  if (channel?.instrument === undefined || channel.instrument.nodes[0] === undefined) return undefined;
  const instrument = structuredClone(channel.instrument);
  instrument.macros = change(macrosOf(song, channelId)).map((m) => ({ id: m.id, name: m.name, value: m.value, targets: m.targets.map((t) => ({ target: { ...t.target }, min: t.min, max: t.max, curve: t.curve })) }));
  return { op: "update", coll: "channels", id: channelId, patch: { instrument } };
}

const edit = (song: Song, channelId: string, id: string, f: (m: MacroModel) => MacroModel) => writeMacros(song, channelId, (all) => all.map((m) => (m.id === id ? f(m) : m)));

/** The macro's value (0..1): what a released macro knob commits. */
export const macroValueCommand = (song: Song, channelId: string, id: string, value: number) => edit(song, channelId, id, (m) => ({ ...m, value: clamp01(value) }));
export const renameMacroCommand = (song: Song, channelId: string, id: string, name: string) => edit(song, channelId, id, (m) => ({ ...m, name: name.trim() === "" ? m.name : name.trim().slice(0, 40) }));

/** Add a target (a parameter of the channel's instrument) with a range: its full range by default. */
export function addTargetCommand(song: Song, channelId: string, id: string, t: { param: string; min: number; max: number; curve?: MacroCurve }): Command | undefined {
  const node = headOf(song, channelId)?.id;
  if (node === undefined) return undefined;
  return edit(song, channelId, id, (m) => ({ ...m, targets: [...m.targets, { target: { node, param: t.param }, min: t.min, max: t.max, curve: t.curve ?? "linear" }] }));
}
export const removeTargetCommand = (song: Song, channelId: string, id: string, index: number) => edit(song, channelId, id, (m) => ({ ...m, targets: m.targets.filter((_, i) => i !== index) }));
export const setTargetCommand = (song: Song, channelId: string, id: string, index: number, patch: { param?: string; min?: number; max?: number; curve?: MacroCurve }) =>
  edit(song, channelId, id, (m) => ({ ...m, targets: m.targets.map((t, i) => (i === index ? { ...t, ...(patch.param === undefined ? {} : { target: { ...t.target, param: patch.param } }), ...(patch.min === undefined ? {} : { min: patch.min }), ...(patch.max === undefined ? {} : { max: patch.max }), ...(patch.curve === undefined ? {} : { curve: patch.curve }) } : t)) }));

/** The parameters a connections panel can offer for a panel model: every control on the plates and the envelope stages, once each. */
export function paramChoices(panel: PanelModel): ControlModel[] {
  const out: ControlModel[] = [];
  const add = (c: ControlModel) => {
    if (c.control !== "switch" && !out.some((o) => o.param === c.param)) out.push(c);
  };
  for (const p of panel.plates) {
    if (p.envelope !== undefined) {
      for (const c of Object.values(p.envelope.params)) add(c);
      if (p.envelope.sync !== undefined) {
        add(p.envelope.sync.decay);
        add(p.envelope.sync.release);
      }
    }
    for (const c of p.controls) add(c);
  }
  return out;
}
