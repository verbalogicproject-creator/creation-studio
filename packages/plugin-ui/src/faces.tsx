// The face registry and AutoFace (DK3 K3, `docs/design/plugin-spec.md` §2 and §5). `faceFor(spec)` returns the hand-made
// face a module registered, else AutoFace: the module's layout (layouts/) laid out with the kit under the module's tint.
// A face is driven by a ParamBridge only; it never imports the web app or a store.
import type { ComponentType } from "react";
import { Delay3dFace } from "./delay3d/Delay3dFace.tsx";
import type { ModuleSpec, ParamSpecN } from "@creation-studio/synth";
import type { ParamBridge } from "./bridge.ts";
import { faceOf, TINTS } from "./manifest.ts";
import {
  COMP_MAIN_ITEMS, COMP_MORE_ITEMS, DELAY_ITEMS, DELAY_TIME_ITEM, EQ_FREQ_ITEMS, EQ_GAIN_ITEMS, LAYOUTS, LIMITER_ITEMS, MOD_ITEMS, REVERB_LAYOUTS,
  type Item, type LayoutMap, type PlateDef,
} from "./layouts/index.ts";
import { Glass } from "./kit/Glass.tsx";
import { Knob } from "./kit/Knob.tsx";
import { Latch } from "./kit/Latch.tsx";
import { SpectrumGlass } from "./kit/Spectrum.tsx";
import { PresetStrip } from "./kit/PresetStrip.tsx";
import { Segments } from "./kit/Segments.tsx";
import { useParam } from "./kit/state.ts";
import { AutoPanFace } from "./autopan/AutoPanFace.tsx";

/** The host's undo history, for the preset strip's Undo and Redo (the bridge has no undo of its own). */
export type FaceHistory = { onUndo(): void; onRedo(): void; canUndo: boolean; canRedo: boolean };
export type FaceProps = { bridge: ParamBridge; /** `vst` hides the port anchors. */ host?: "vst"; history?: FaceHistory; /** Open the host's table tool; omitted in standalone hosts. */ onOpenTool?: (tool: "wavetables") => void };
export type FaceComponent = ComponentType<FaceProps>;

// ---------- the registry ----------

const registry = new Map<string, FaceComponent>();

/** Register the hand-made face of a module (Pro EQ, Pro Filter, Acid, FM, Drum Kit). Returns a function that removes it again. */
export function registerFace(module: string, face: FaceComponent): () => void {
  registry.set(module, face);
  return () => { if (registry.get(module) === face) registry.delete(module); };
}

registerFace("autopan", AutoPanFace);

export const hasCustomFace = (module: string) => registry.has(module);

/** The face to mount for a module: the registered one, else AutoFace. */
export function faceFor(spec: Pick<ModuleSpec, "id">): FaceComponent {
  return registry.get(spec.id) ?? AutoFace;
}

registerFace("delay3d", Delay3dFace);

// ---------- the layout of an auto module ----------

const plate = (id: string, title: string, items: Item[]): PlateDef => ({ id, title, items });

/** The plates of an auto module: its layout map, or the effect and modulator item lists joined into plates. */
export function platesFor(module: string): PlateDef[] {
  const face = faceOf(module);
  if (face?.layout === "mod-items") return [plate("controls", "Controls", (MOD_ITEMS as Record<string, Item[]>)[module] ?? [])];
  if (face?.layout === "fx-items") {
    switch (module) {
      case "eq3": return [plate("gain", "Gain", EQ_GAIN_ITEMS), plate("frequency", "Frequency", EQ_FREQ_ITEMS)];
      case "comp": return [plate("main", "Dynamics", COMP_MAIN_ITEMS), plate("timing", "Timing", COMP_MORE_ITEMS)];
      case "limiter": return [plate("main", "Limiter", LIMITER_ITEMS)];
      case "delay": return [plate("time", "Time", [DELAY_TIME_ITEM]), plate("feedback", "Feedback", DELAY_ITEMS)];
      default: {
        const r = (REVERB_LAYOUTS as Record<string, { main: Item[]; more: Item[] }>)[module];
        return r ? [plate("main", "Reverb", r.main), ...(r.more.length ? [plate("more", "More", r.more)] : [])] : [];
      }
    }
  }
  const map: LayoutMap | undefined = LAYOUTS[module];
  if (!map) return [];
  // Quick parameters that no plate carries still get a place.
  const placed = new Set(map.plates.flatMap((p) => platesItems(p).map((i) => i.param)));
  const extra = (map.quick ?? []).filter((i) => !placed.has(i.param));
  return [...map.plates, ...(extra.length ? [plate("quick", "Quick", extra)] : [])];
}

const sentence = (name: string) => { const t = name.replace(/[_/]+/g, " ").trim(); return t.charAt(0).toUpperCase() + t.slice(1); };

/** Every item a plate places, an envelope's stages included. */
export function platesItems(p: PlateDef): Item[] {
  const items: Item[] = [...(p.items ?? [])];
  const stages = [p.envelope, ...(p.tabs ?? []).map((t) => t.envelope)];
  for (const env of stages) {
    if (!env) continue;
    for (const [stage, param] of Object.entries(env)) if (param) items.push({ param, label: sentence(stage === "syncDecay" ? "Slope decay" : stage === "syncRelease" ? "Slope release" : stage === "sync" ? "Tempo sync" : stage) });
  }
  if (p.link) items.push({ param: p.link.param, label: sentence(p.link.param), control: "switch" });
  const seen = new Set<string>();
  return items.filter((i) => (seen.has(i.param) ? false : (seen.add(i.param), true)));
}

/** True for a parameter the face can show a control for: it has a user to write it. */
const placeable = (p: ParamSpecN | undefined): p is ParamSpecN => !!p && !p.caps.hostOwned && !p.caps.noteDriven && !p.caps.readOnly;

const isSwitch = (p: ParamSpecN) => p.min === 0 && p.max === 1 && p.step === 1;

/** A face's legends are sentence-case words: an arrow or a middle dot in a layout label (the web panel keeps them) reads as "to" or a comma here. */
export const legendOf = (label: string) => label.replace(/\s*\u2192\s*/g, " to ").replace(/\s*\u00b7\s*/g, ", ");

function Control({ bridge, item, spec, size, disabled }: { bridge: ParamBridge; item: Item; spec: ParamSpecN; size: "L" | "S"; disabled?: boolean }) {
  const label = legendOf(item.label);
  const kind = item.control;
  if (kind === "switch" || (kind === undefined && isSwitch(spec))) return <Latch bridge={bridge} param={item.param} label={label} disabled={disabled} />;
  if ((kind === "steps" || kind === "stepper") && item.choices?.length) return <Segments bridge={bridge} param={item.param} label={label} options={item.choices.map(legendOf)} disabled={disabled} />;
  return <Knob bridge={bridge} param={item.param} label={label} size={size} item={item} disabled={disabled} />;
}

function Plate({ bridge, def, repeated }: { bridge: ParamBridge; def: PlateDef; repeated: ReadonlySet<string> }) {
  // A legend that repeats on another plate (FM's three operators each have a Ratio) takes the plate's name: "M2 ratio".
  const items = platesItems(def).filter((i) => placeable(bridge.spec.params.find((p) => p.name === i.param)))
    .map((i) => {
      if (!repeated.has(i.label)) return i;
      const head = i.param.includes("_") ? i.param.split("_")[0]! : "";
      const who = head.length > 0 && head.length <= 3 ? head.toUpperCase() : def.title;
      return { ...i, label: `${who} ${i.label.charAt(0).toLowerCase()}${i.label.slice(1)}` };
    });
  if (!items.length) return null;
  const size = items.length <= 3 ? "L" : "S";
  return (
    <section className="pf-plate" aria-label={def.title} data-plate={def.id}>
      {def.hint && <span className="pf-plate-hint">{legendOf(def.hint)}</span>}
      {def.link ? <CollapsingItems bridge={bridge} def={def} items={items} size={size} /> : items.map((i) => (
        <Control key={i.param} bridge={bridge} item={i} spec={bridge.spec.params.find((p) => p.name === i.param)!} size={size} />
      ))}
    </section>
  );
}

/** A plate whose switch folds other controls away: they stay in place but dim while the switch is on (a face never loses a port). */
function CollapsingItems({ bridge, def, items, size }: { bridge: ParamBridge; def: PlateDef; items: Item[]; size: "L" | "S" }) {
  const v = useParam(bridge, def.link!.param);
  const folded = (v.gesture ?? v.base) >= 0.5;
  return (
    <>
      {items.map((i) => (
        <Control key={i.param} bridge={bridge} item={i} spec={bridge.spec.params.find((p) => p.name === i.param)!} size={size}
          disabled={folded && i.param !== def.link!.param && def.link!.hides.includes(i.param)} />
      ))}
    </>
  );
}

/** A flat line with one soft swell: the generic trace of a modulator (the real shape belongs to a custom face). */
const TRACE = "M0 60 C 40 60, 50 20, 90 20 S 140 100, 180 100 S 230 20, 270 20 S 320 60, 360 60";

/**
 * The generic face of a module without a hand-made one: the preset strip on top, a generic glass (the output spectrum and meter for an
 * effect, a utility or an instrument; a trace area for a modulator), then the module's plates from its
 * layout. It places no parameter the module cannot write and shows no control without a parameter.
 */
export function AutoFace({ bridge, host, history, glass }: FaceProps & { /** A custom glass in place of the generic one (an instrument's signature view). */ glass?: React.ReactNode }) {
  const spec = bridge.spec;
  const face = faceOf(spec.id);
  const tint = face?.tint ?? TINTS.graphite;
  return (
    <div className="pf" data-face="auto" data-module={spec.id} data-host={host} style={{ "--pf-tint": tint } as React.CSSProperties}>
      <div className="pf-face-head">
        <span className="pf-wordmark">{spec.name}</span>
        <PresetStrip bridge={bridge} {...(history ?? {})} />
      </div>
      <div className="pf-display">
        {glass !== undefined ? <Glass tint={tint} label={`${spec.name} display`}>{glass}</Glass> : (<>
        {spec.category === "instrument" ? (
          <Glass tint={tint} label={`${spec.name} output`}><SpectrumGlass bridge={bridge} /></Glass>
        ) : spec.category === "modulator" ? (
          <Glass tint={tint} label={`${spec.name} trace`}>
            <svg className="pf-trace" viewBox="0 0 360 120" preserveAspectRatio="none" role="img" aria-label={`${spec.name} output trace`}><path d={TRACE} /></svg>
          </Glass>
        ) : (
          <Glass tint={tint} label={`${spec.name} output`}>
            <SpectrumGlass bridge={bridge} />
          </Glass>
        )}
        </>)}
      </div>
      <div className="pf-deck">{(() => {
        const plates = platesFor(spec.id), seen = new Map<string, number>();
        for (const d of plates) for (const i of platesItems(d)) seen.set(i.label, (seen.get(i.label) ?? 0) + 1);
        const repeated = new Set([...seen].filter(([, n]) => n > 1).map(([l]) => l));
        return plates.map((d) => <Plate key={d.id} bridge={bridge} def={d} repeated={repeated} />);
      })()}</div>
    </div>
  );
}
