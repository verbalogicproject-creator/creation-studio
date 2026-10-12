// The instrument panels are built from the module's parameter list (its descriptor.json), not by
// hand. A layout map says, per module, which parameter goes on which plate, in which order, under
// which label, as which control and on which taper. buildPanel() joins the map to the parameter
// list and adds a last plate, "More", with a generic knob for every parameter the map does not
// place. So a parameter the DSP gains shows up at once, and giving it a proper place later is one
// line in the map below.
//
// HOW TO PLACE A PARAMETER: add `{ param: "<short name>", label: "…" }` to the `items` of the plate
// it belongs on (short name = the descriptor's `name`, the address without the module prefix).
// Optional fields: `control` (knob | fader | switch | entry), `taper` (lin | log), `percent`
// (a 0..1 value shown as 0..100 %), `unit` (a display unit for a bare number), `note` (a pitch in Hz).
//
// No DOM and no React here, so vitest checks the maps against the real descriptors.
import { HOST_WRITTEN, NOTE_DRIVEN } from "@creation-studio/synth";
import { clamp01, logTaper, type ParamSpec, type Taper } from "./controls/logic.ts";
import type { ModuleFacts, ModuleParam } from "./modules.ts";

export type { ControlKind, TaperKind, Item, EnvelopeStages, PlateLink, PlateDef, LayoutMap } from "@creation-studio/plugin-ui/layouts";
import type { ControlKind, Item, EnvelopeStages, PlateDef, PlateLink, LayoutMap, TaperKind } from "@creation-studio/plugin-ui/layouts";
import { LAYOUTS } from "@creation-studio/plugin-ui/layouts";

// NOTE_DRIVEN (an instrument's per-note parameters) and HOST_WRITTEN (tempo, slide retrigger) live in the module spec (`@creation-studio/synth`, schema/spec.ts), one list for the page, the faces and the engine.
export { HOST_WRITTEN, NOTE_DRIVEN };
// The maps themselves live in @creation-studio/plugin-ui/layouts (DK1e); re-exported here so the page's imports stay as they were.
export * from "@creation-studio/plugin-ui/layouts";

/** The module's facts reduced to one pad's parameters. */
/** The pad's own parameters for the knobs and plates. `mute` is not among them: the panel has its own Mute key for it. */
export const padFacts = (facts: ModuleFacts, pad: number): ModuleFacts => ({ ...facts, parameters: facts.parameters.filter((p) => p.name.startsWith(`pad${pad}/`) && p.name !== `pad${pad}/mute`) });

// ---------- the panel model ----------

/** One control on a plate: everything a component needs, already joined to the descriptor. */
export type ControlModel = {
  param: string;
  label: string;
  control: ControlKind;
  /** The range, unit and decimals as the control shows them (a percent parameter is 0..100 here). */
  spec: ParamSpec;
  taper: TaperKind;
  /** Display value = song value × scale (100 for percent, else 1). */
  scale: number;
  /** The descriptor's own values, untouched, in the parameter's units. */
  native: ModuleParam;
  /** For `steps`: the words of each value, from the parameter's minimum up. */
  choices?: string[];
};

export type EnvelopeModel = {
  /** The five stages, by the parameter that drives each; `hold` only when the module has one. */
  params: { attack: ControlModel; hold?: ControlModel; decay: ControlModel; sustain: ControlModel; release: ControlModel };
  /** Tempo sync: the switch, and decay and release as shares of the step (shown as percent). Present when the module has all three. */
  sync?: { on: ControlModel; decay: ControlModel; release: ControlModel };
};

export type PlateModel = {
  id: string;
  title: string;
  hint?: string;
  controls: ControlModel[];
  envelope?: EnvelopeModel;
  tabs?: { label: string; envelope: EnvelopeModel }[];
  link?: PlateLink;
  diagram?: "fm";
};

export type PanelModel = { module: string; plates: PlateModel[]; /** True when the last plate is "More". */ hasMore: boolean; /** The Quick plate's controls (empty when the layout has none). */ quick: ControlModel[] };

/** "pulse_width" → "Pulse width". */
export function humanize(name: string): string {
  // A Drum Kit parameter is "pad3/tune": the pad number is not part of the label.
  const words = name.replace(/^pad\d+\//, "").replace(/[_-]+/g, " ").trim();
  return words === "" ? name : words.charAt(0).toUpperCase() + words.slice(1);
}

/** The decimals a Faust step implies: 0.001 → 3, 0.5 → 1, 1 → 0. Undefined when there is no step. */
export function decimalsOfStep(step: number | undefined): number | undefined {
  if (step === undefined || !(step > 0)) return undefined;
  for (let d = 0; d <= 5; d++) if (Math.abs(Math.round(step * 10 ** d) - step * 10 ** d) < 1e-9) return d;
  return 5;
}

/** Frequencies and times run on a log track (when the range allows it: the minimum must be above zero); everything else is linear. */
export function defaultTaper(p: ModuleParam): TaperKind {
  if (p.min <= 0) return "lin";
  return p.curve === "log" || p.unit === "Hz" || p.unit === "s" ? "log" : "lin";
}

/** 0.35 × 100 is 35.00000000000001: keep six decimals so a default or a range end stays what the descriptor says. */
const tidy = (v: number) => Number(v.toFixed(6));

/** The control's spec for one parameter: display range, unit, decimals, note handling. */
export function controlFor(p: ModuleParam, item?: Item): ControlModel {
  const percent = item?.percent === true;
  const scale = percent ? 100 : 1;
  const unit = percent ? "%" : (item?.unit ?? p.unit);
  const decimals = percent ? 0 : decimalsOfStep(p.step);
  const spec: ParamSpec = {
    min: tidy(p.min * scale),
    max: tidy(p.max * scale),
    default: tidy(p.default * scale),
    ...(unit === undefined ? {} : { unit }),
    ...(decimals === undefined ? {} : { decimals }),
    ...(item?.note === undefined ? {} : { note: item.note }),
  };
  const control = item?.control ?? "knob";
  return { param: p.name, label: item?.label ?? humanize(p.name), control, spec, taper: item?.taper ?? defaultTaper(p), scale, native: p, ...(item?.choices === undefined ? {} : { choices: item.choices }) };
}

/** A plain linear track: unlike `linearTaper` (which is log for Hz), this is straight for any unit. */
export function straightTaper(spec: { min: number; max: number }): Taper {
  const span = spec.max - spec.min;
  return { toPos: (v) => (span === 0 ? 0 : clamp01((v - spec.min) / span)), fromPos: (p) => spec.min + clamp01(p) * span };
}

/** The Taper object a component gives to a Knob or Fader. */
export const taperOf = (c: Pick<ControlModel, "taper" | "spec">): Taper => (c.taper === "log" ? logTaper(c.spec) : straightTaper(c.spec));

/** The parameters the panel can offer at all: everything but the note-driven ones and buttons. */
export const visibleParams = (facts: ModuleFacts): ModuleParam[] => facts.parameters.filter((p) => p.type !== "button" && p.type !== "meter" && p.hidden !== true && !NOTE_DRIVEN.includes(p.name) && !HOST_WRITTEN.includes(p.name));

/** The envelope editor's model for one set of stage parameters, marking them placed; undefined when the module lacks an A, D, S or R (they then stay for "More"). */
function envelopeModelOf(s: EnvelopeStages, params: Map<string, ModuleParam>, placed: Set<string>): EnvelopeModel | undefined {
  const attack = params.get(s.attack), decay = params.get(s.decay), sustain = params.get(s.sustain), release = params.get(s.release);
  const hold = s.hold === undefined ? undefined : params.get(s.hold);
  if (attack === undefined || decay === undefined || sustain === undefined || release === undefined) return undefined;
  const model: EnvelopeModel = {
    params: {
      attack: controlFor(attack, { param: attack.name, label: "A" }),
      ...(hold === undefined ? {} : { hold: controlFor(hold, { param: hold.name, label: "H" }) }),
      decay: controlFor(decay, { param: decay.name, label: "D" }),
      sustain: controlFor(sustain, { param: sustain.name, label: "S", percent: true }),
      release: controlFor(release, { param: release.name, label: "R" }),
    },
  };
  for (const p of [attack, hold, decay, sustain, release]) if (p !== undefined) placed.add(p.name);
  const sync = s.sync === undefined ? undefined : params.get(s.sync), syncDecay = s.syncDecay === undefined ? undefined : params.get(s.syncDecay), syncRelease = s.syncRelease === undefined ? undefined : params.get(s.syncRelease);
  if (sync !== undefined && syncDecay !== undefined && syncRelease !== undefined) {
    model.sync = {
      on: controlFor(sync, { param: sync.name, label: "Sync", control: "switch" }),
      decay: controlFor(syncDecay, { param: syncDecay.name, label: "D", percent: true }),
      release: controlFor(syncRelease, { param: syncRelease.name, label: "R", percent: true }),
    };
    for (const p of [sync, syncDecay, syncRelease]) placed.add(p.name);
  }
  return model;
}

/**
 * Join a layout map to a module's parameter list. Items naming a parameter the module doesn't have are
 * skipped (the map may be ahead of the DSP); a parameter the map doesn't place goes on the last plate, "More".
 */
export function buildPanel(facts: ModuleFacts, layout: LayoutMap | undefined = LAYOUTS[facts.id]): PanelModel {
  const params = new Map(visibleParams(facts).map((p) => [p.name, p]));
  const placed = new Set<string>();
  const plates: PlateModel[] = [];

  for (const def of layout?.plates ?? []) {
    const plate: PlateModel = { id: def.id, title: def.title, ...(def.hint === undefined ? {} : { hint: def.hint }), ...(def.link === undefined ? {} : { link: def.link }), ...(def.diagram === undefined ? {} : { diagram: def.diagram }), controls: [] };
    if (def.envelope !== undefined) {
      const model = envelopeModelOf(def.envelope, params, placed);
      if (model !== undefined) {
        plate.envelope = model;
        plates.push(plate);
      }
      continue;
    }
    if (def.tabs !== undefined) {
      const tabs = def.tabs.flatMap((t) => { const envelope = envelopeModelOf(t.envelope, params, placed); return envelope === undefined ? [] : [{ label: t.label, envelope }]; });
      if (tabs.length > 0) {
        plate.tabs = tabs;
        plates.push(plate);
      }
      continue;
    }
    for (const item of def.items ?? []) {
      const p = params.get(item.param);
      if (p === undefined || placed.has(p.name)) continue;
      placed.add(p.name);
      plate.controls.push(controlFor(p, item));
    }
    if (plate.controls.length > 0) plates.push(plate);
  }

  const more = [...params.values()].filter((p) => !placed.has(p.name));
  if (more.length > 0) plates.push({ id: "more", title: "More", controls: more.map((p) => controlFor(p)) });
  const quick: ControlModel[] = [];
  for (const item of layout?.quick ?? []) {
    const p = params.get(item.param);
    if (p !== undefined) quick.push(controlFor(p, item));
  }
  return { module: facts.id, plates, hasMore: more.length > 0, quick };
}

/** Every parameter the panel shows, in plate order (for tests and the A/B snapshot). */
const envelopeParams = (e: EnvelopeModel): string[] => [...Object.values(e.params).map((c) => c.param), ...(e.sync === undefined ? [] : [e.sync.on.param, e.sync.decay.param, e.sync.release.param])];
export const panelParams = (panel: PanelModel): string[] =>
  panel.plates.flatMap((p) => [...(p.envelope === undefined ? [] : envelopeParams(p.envelope)), ...(p.tabs ?? []).flatMap((t) => envelopeParams(t.envelope)), ...p.controls.map((c) => c.param)]);
