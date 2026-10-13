// Numeric port writes are enough: a route is one multi-parameter gesture, no new bridge method.
import { WT_MOD_SOURCES, WT_MOD_TARGETS } from "@creation-studio/synth";
import type { ParamBridge } from "../../bridge.ts";
import type { ModRoute, ModSource, Modulation } from "../../kit/modulation.ts";

const COLORS = Array.from({ length: 21 }, (_, i) => `hsl(${Math.round(i * 137.508) % 360} 55% 67%)`);
const labels: Record<string, string> = { env2: "Env 2", env3: "Env 3", env4: "Env 4", velocity: "Vel", key: "Key", mod_wheel: "Wheel", aftertouch: "AT", pitch_bend: "Bend", random: "Rand" };
export const MOD_SOURCES: ModSource[] = WT_MOD_SOURCES.slice(1).map((name, i) => ({
  id: i + 1, label: labels[name] ?? name.replace(/^(lfo|macro)(\d)$/, (_, prefix, n) => `${prefix === "lfo" ? "LFO" : "Macro"} ${n}`),
  color: COLORS[i % COLORS.length]!, meter: `mod_value_${name}`, signed: /^lfo/.test(name) || name === "pitch_bend",
}));
export const CHIP_SOURCES = [...MOD_SOURCES].sort((a, b) => {
  const order = ["env2", "env3", "env4", "lfo1", "lfo2", "lfo3", "lfo4", "random", ...Array.from({ length: 8 }, (_, i) => `macro${i + 1}`), "velocity", "key", "mod_wheel", "aftertouch", "pitch_bend"];
  return order.indexOf(WT_MOD_SOURCES[a.id]!) - order.indexOf(WT_MOD_SOURCES[b.id]!);
});
export const read = (bridge: ParamBridge, param: string) => { const v = bridge.get(param); return v.gesture ?? v.base; };
const slotCache = new WeakMap<ParamBridge["spec"], number[]>();
export const matrixSlots = (bridge: ParamBridge) => {
  let slots = slotCache.get(bridge.spec);
  if (!slots) { const names = new Set(bridge.spec.params.map((p) => p.name)); slots = Array.from({ length: 16 }, (_, i) => i + 1).filter((slot) => names.has(`mod${slot}_source`)); slotCache.set(bridge.spec, slots); }
  return slots;
};
const createdRoutes = new WeakMap<ParamBridge, Map<number, number>>();
let creation = 0;
const rememberRoute = (bridge: ParamBridge, slot: number) => { let routes = createdRoutes.get(bridge); if (!routes) { routes = new Map(); createdRoutes.set(bridge, routes); } routes.set(slot, ++creation); };
function routeRange(bridge: ParamBridge, slot: number): [number, number] {
  const depth = read(bridge, `mod${slot}_depth`), source = MOD_SOURCES.find((s) => s.id === read(bridge, `mod${slot}_source`));
  const signed = source?.signed && read(bridge, `mod${slot}_bipolar`) > .5;
  const aux = MOD_SOURCES.find((s) => s.id === read(bridge, `mod${slot}_aux_source`)), amount = aux ? read(bridge, `mod${slot}_aux_depth`) : 1;
  const values = (signed ? [-1, 1] : [0, 1]).flatMap((s) => (aux ? aux.signed ? [-1, 1] : [0, 1] : [1]).map((a) => s * depth * a * amount));
  return [Math.min(...values), Math.max(...values)];
}
export const activeRoute = (bridge: ParamBridge, slot: number) => read(bridge, `mod${slot}_source`) > 0 && read(bridge, `mod${slot}_target`) > 0;
export async function writeRoute(bridge: ParamBridge, slot: number, values: Record<string, number>): Promise<boolean> {
  if (!matrixSlots(bridge).includes(slot)) return false;
  const entries = Object.entries(values).map(([key, value]) => [`mod${slot}_${key}`, value] as const);
  if (entries.some(([param, value]) => !Number.isFinite(value) || !bridge.spec.params.some((p) => p.name === param && p.caps.editable && value >= p.min && value <= p.max))) return false;
  const g = bridge.begin(entries.map(([param]) => param));
  try { for (const [param, value] of entries) g.set(param, value); return await g.commit() === true; }
  catch (error) { g.cancel(); throw error; }
}
export function routesFor(bridge: ParamBridge, param: string): ModRoute[] {
  return matrixSlots(bridge).filter((slot) => activeRoute(bridge, slot) && WT_MOD_TARGETS[read(bridge, `mod${slot}_target`)] === param).map((slot) => ({
    slot, source: MOD_SOURCES.find((s) => s.id === read(bridge, `mod${slot}_source`))!,
    depth: read(bridge, `mod${slot}_depth`), bipolar: read(bridge, `mod${slot}_bipolar`) > .5, bypass: read(bridge, `mod${slot}_bypass`) > .5,
    range: routeRange(bridge, slot), depthParam: `mod${slot}_depth`, bipolarParam: `mod${slot}_bipolar`,
    remove: async () => { const ok = await writeRoute(bridge, slot, { source: 0, target: 0, depth: 0 }); if (ok) createdRoutes.get(bridge)?.delete(slot); return ok; },
  })).filter((route) => route.source).sort((a, b) => (createdRoutes.get(bridge)?.get(a.slot) ?? -16 + a.slot) - (createdRoutes.get(bridge)?.get(b.slot) ?? -16 + b.slot));
}
export function matrixModulation(bridge: ParamBridge, select: Modulation["select"], selected?: number): Modulation {
  return { bridge, sources: MOD_SOURCES, selected, select,
    accepts: (param) => WT_MOD_TARGETS.includes(param) && param !== "off" && bridge.spec.params.some((p) => p.name === param && p.caps.editable && p.control === "continuous"),
    routes: (param) => routesFor(bridge, param),
    async add(source, param) {
      if (!this.accepts(param) || !MOD_SOURCES.some((s) => s.id === source)) return false;
      const slot = matrixSlots(bridge).find((slot) => !activeRoute(bridge, slot));
      if (slot === undefined) return false;
      const ok = await writeRoute(bridge, slot, { source, target: WT_MOD_TARGETS.indexOf(param), depth: .5, curve: 0,
        bipolar: MOD_SOURCES.find((s) => s.id === source)!.signed ? 1 : 0, aux_source: 0, aux_depth: 1, bypass: 0 });
      if (ok) rememberRoute(bridge, slot);
      return ok;
    },
  };
}

/** Cosmetic ordering only: the slot IDs in the song and the evaluation order never change. */
export function reorderRoutes(order: readonly number[], from: number, to: number): number[] {
  if (from === to || !order.includes(from) || !order.includes(to)) return [...order];
  const next = order.filter((slot) => slot !== from);
  next.splice(order.indexOf(to), 0, from);
  return next;
}
