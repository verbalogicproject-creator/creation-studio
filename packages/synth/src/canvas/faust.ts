// A canvas is one sample graph. This file handles structure and Faust text only;
// it does no sample mathematics in TypeScript and has no host/Node dependencies.
import { ChainCanvasData, CANVAS_FEEDBACK_MAX_GAIN } from "../schema/chaincanvas.ts";
import type { PlannedInput } from "../engine/graph.ts";
import { planCanvas } from "./plan.ts";
import type { PortSpec } from "../schema/spec.ts";
import { canvasEnvironment, canvasParam, isolateCanvasControls } from "./source.ts";

export class CanvasProgramError extends Error {}

export type CanvasParameter = {
  name: string; min: number; max: number; default: number; step?: number;
  type?: string; unit?: string; curve?: "lin" | "log"; hidden?: boolean;
  label?: string; plate?: string; meta?: Record<string, string>;
};
export type CanvasDescriptor = {
  parameters: CanvasParameter[]; latency: number; licence: string; licenceDetail?: unknown;
  inputs: number; outputs: number; ports: PortSpec[];
};
export type CanvasSource = { code: string; descriptor: CanvasDescriptor };
export type CanvasSources = Readonly<Record<string, CanvasSource>>;
export type CanvasProgram = {
  code: string; params: CanvasParameter[]; ports: PortSpec[]; latency: number;
  licence: { licence: string; licences: string[]; modules: { id: string; licence: string; detail?: unknown }[] };
};

export const CANVAS_PORTS: PortSpec[] = [
  { name: "in", kind: "audio", direction: "in", channels: 2, role: "main", optional: false },
  { name: "out", kind: "audio", direction: "out", channels: 2, role: "main", optional: false },
  { name: "tap", kind: "audio", direction: "out", channels: 2, role: "main", optional: true },
];
const pick = (channel: number, count: number) => `(${Array.from({ length: count }, (_, i) => i === channel ? "_" : "!").join(",")})`;
const sum = (xs: string[]) => xs.length === 0 ? "0" : xs.length === 1 ? xs[0]! : `(${xs.join("+")})`;
const delayed = (signal: string, n: number) => n === 0 ? signal : `(${signal})@${n}`;
const quote = (text: string) => JSON.stringify(text);
const ranks: Record<string, number> = { "LicenseRef-Creation-Studio-Original": 0, MIT: 0, "BSD-3-Clause": 0, "LicenseRef-LGPL-2.1-or-later-with-Faust-exception": 1, "LicenseRef-STK-4.3": 2 };

/** Structure-only Faust source: changing values, positions or macro mappings
 * gives exactly the same code. Descriptor defaults, not song values, are baked. */
export function canvasProgram(input: unknown, sources: CanvasSources): CanvasProgram {
  const data = ChainCanvasData.parse(input), { nodes, edges } = data.graph;
  if (nodes.length > 64 || edges.length > 256) throw new CanvasProgramError("A canvas supports at most 64 nodes and 256 wires.");
  if (edges.some((e) => e.kind !== "audio" || "param" in e.to)) throw new CanvasProgramError("Canvas wires must connect audio ports.");
  if (new Set(edges.map((e) => e.id)).size !== edges.length) throw new CanvasProgramError("Canvas wire ids must be unique.");
  const byId = new Map(nodes.map((n, i) => [n.id, { node: n, i, src: sources[n.module.id] }]));
  const descriptors = nodes.map((n) => {
    const src = sources[n.module.id];
    if (!src) throw new CanvasProgramError(`No Faust source for canvas module ${n.module.id}.`);
    if (n.module.id === "chaincanvas" || src.descriptor.inputs === 0) throw new CanvasProgramError("A canvas contains effects, with no nested canvas or instrument.");
    if (n.key) throw new CanvasProgramError("Wire a canvas sidechain to its key port inside the canvas.");
    const d = src.descriptor;
    const inputs = d.ports.filter((p) => p.direction === "in" && p.kind === "audio");
    const outputs = d.ports.filter((p) => p.direction === "out" && p.kind === "audio");
    if (inputs[0]?.name !== "in" || outputs[0]?.name !== "out" || inputs[0].channels !== 2 || outputs[0].channels !== 2) throw new CanvasProgramError(`Canvas module ${n.module.id} needs stereo main ports.`);
    if (inputs.reduce((s, p) => s + p.channels, 0) !== d.inputs || outputs.reduce((s, p) => s + p.channels, 0) !== d.outputs) throw new CanvasProgramError(`Canvas module ${n.module.id} has inconsistent port metadata.`);
    if (!Number.isInteger(d.latency) || d.latency < 0) throw new CanvasProgramError(`Canvas module ${n.module.id} has no valid latency.`);
    return { id: n.id, ports: d.ports, latency: d.latency };
  });
  const audio = edges.map((e) => {
    if (!("port" in e.to)) throw new CanvasProgramError("Canvas wires must end at audio ports.");
    return { ...e, to: e.to };
  });
  const plan = planCanvas(descriptors, audio);
  if (plan.problems.length) throw new CanvasProgramError(plan.problems.join(" "));
  // Every solo point shares one fixed timeline, including a branch that does
  // not feed out. Changing solo must never change host compensation.
  const latency = Math.max(plan.latency, ...Object.values(plan.latencyOut));
  const planned = new Map(Object.values(plan.inputs).flatMap((ports) => Object.values(ports).flat()).map((e) => [e.edge, e]));
  const feedback = audio.filter((e) => planned.get(e.id)?.feedback);
  const fbIndex = new Map(feedback.map((e, i) => [e.id, i]));
  const edgeIndex = new Map(edges.map((e, i) => [e.id, i]));
  for (const e of feedback) if ((e.gain ?? 1) > CANVAS_FEEDBACK_MAX_GAIN) throw new CanvasProgramError(`Feedback wire ${e.id} needs gain at most ${CANVAS_FEEDBACK_MAX_GAIN}.`);
  const params: CanvasParameter[] = [];
  const declarations: string[] = [];
  const slider = (symbol: string, name: string, min: number, max: number, value: number, step: number, hidden = false) => {
    const unit = name === "out_gain" ? "dB" : undefined;
    params.push({ name, min, max, default: value, step, type: "hslider", ...(hidden ? { hidden: true } : {}), ...(unit ? { unit } : {}) });
    // UI path segments are groups, never Faust identifiers, so hyphens/dots in ids are safe.
    const parts = name.split("/"), leaf = parts.pop()!;
    let widget = `hslider(${quote(leaf + (hidden ? "[hidden:1]" : "") + (unit ? `[unit:${unit}]` : ""))},${value},${min},${max},${step})`;
    for (const part of parts.reverse()) widget = `vgroup(${quote(part)},${widget})`;
    declarations.push(`${symbol} = ${widget};`);
  };
  slider("cc_mix", "mix", 0, 1, 1, 0.001);
  slider("cc_gain", "out_gain", -24, 12, 0, 0.1);
  slider("cc_solo", "solo", 0, nodes.length, 0, 1, true);
  slider("cc_tap", "tap", 0, edges.length, 0, 1, true);
  for (let i = 1; i <= 8; i++) slider(`cc_macro${i}`, `macro${i}`, 0, 1, 0, 0.001);
  const environments: string[] = [];
  const moduleSymbols = new Map<string, string>();
  for (const n of nodes) {
    const src = sources[n.module.id]!;
    if (!moduleSymbols.has(n.module.id)) {
      const symbol = `cc_module${moduleSymbols.size}`;
      moduleSymbols.set(n.module.id, symbol);
      environments.push(canvasEnvironment(symbol, isolateCanvasControls(src.code)));
    }
    const index = byId.get(n.id)!.i;
    for (const p of src.descriptor.parameters) params.push({ ...p, name: canvasParam(n.id, p.name) });
    slider(`cc_bypass${index}`, `${n.id}/bypass`, 0, 1, 0, 1);
    slider(`cc_mix${index}`, `${n.id}/mix`, 0, 1, 1, 0.001);
  }
  for (const e of edges) slider(`cc_edge${edgeIndex.get(e.id)!}`, `e/${e.id}/gain`, 0, planned.get(e.id)?.feedback ? CANVAS_FEEDBACK_MAX_GAIN : 4, planned.get(e.id)?.feedback ? 0.5 : 1, 0.001);
  let zeroGroup = "__canvas_zero";
  while (byId.has(zeroGroup)) zeroGroup += "_";
  const defs: string[] = [];
  const portSignal = (node: string, port: string, channel: number): string => {
    if (node === "in") return channel === 0 ? "L" : "R";
    const entry = byId.get(node);
    if (!entry?.src) throw new CanvasProgramError(`Unknown canvas node ${node}.`);
    const ports = entry.src.descriptor.ports.filter((p) => p.direction === "out" && p.kind === "audio");
    let offset = 0;
    for (const p of ports) { if (p.name === port) return `cc_n${entry.i}c${offset + Math.min(channel, p.channels - 1)}`; offset += p.channels; }
    throw new CanvasProgramError(`Canvas node ${node} has no output ${port}.`);
  };
  const wire = (p: PlannedInput, c: number) => {
    const fb = fbIndex.get(p.edge);
    const raw = fb === undefined ? portSignal(p.from.node, p.from.port, c) : `F${fb * 2 + c}`;
    const gain = `cc_edge${edgeIndex.get(p.edge)!}`;
    return fb === undefined ? delayed(`(${raw})*${gain}`, p.delay + p.align) : raw;
  };
  const inputSignal = (node: string, port: string, channel: number) => sum((plan.inputs[node]?.[port] ?? []).map((p) => {
    if (p.convert === "stereo-to-mono") return `0.5*(${wire(p, 0)}+${wire(p, 1)})`;
    return wire(p, p.convert === "mono-to-stereo" ? 0 : channel);
  }));
  for (const id of plan.order) {
    const { i, node, src } = byId.get(id)!;
    const d = src!.descriptor;
    const rawInputs = d.ports.filter((p) => p.direction === "in" && p.kind === "audio").flatMap((p) => Array.from({ length: p.channels }, (_, c) => inputSignal(id, p.name, c)));
    // Distinct locked-zero anchors prevent Faust pruning native widgets for
    // silent ports or identical mono inputs. They are hidden implementation
    // controls, initialized to zero and excluded from host parameter targets.
    const inputSignals = rawInputs.map((signal, c) => {
      const symbol = `cc_zero${i}_${c}`;
      slider(symbol, `${zeroGroup}/${i}/${c}`, -1, 1, 0, 1, true);
      return signal === "0" ? symbol : `(${signal}+${symbol})`;
    });
    defs.push(`cc_wet${i} = (${inputSignals.join(",")}) : vgroup(${quote(id)}, ${moduleSymbols.get(node.module.id)}.process);`);
    defs.push(`cc_amount${i} = (cc_mix${i}*(1-cc_bypass${i})) : cc_fade;`);
    for (let c = 0; c < d.outputs; c++) {
      const dry = delayed(inputSignals[c % 2]!, d.latency);
      defs.push(`cc_n${i}c${c} = cc_blend(cc_amount${i},${dry},cc_wet${i}:${pick(c, d.outputs)});`);
    }
  }
  const ordinary = (c: number) => delayed(nodes.length === 0 && edges.length === 0 ? (c === 0 ? "L" : "R") : inputSignal("out", "in", c), latency - plan.latency);
  for (let c = 0; c < 2; c++) {
    // Listening to any node keeps its timeline aligned with the program output.
    const solos = nodes.map((n, i) => `select2(cc_solo==${i + 1},0,${delayed(portSignal(n.id, "out", c), latency - (plan.latencyOut[n.id] ?? 0))})`);
    defs.push(`cc_selected${c} = select2(cc_solo==0,${sum(solos)},${ordinary(c)});`);
    const taps = audio.map((e) => {
      const p = planned.get(e.id)!;
      return `select2(cc_tap==${edgeIndex.get(e.id)! + 1},0,${wire(p, c)})`;
    });
    defs.push(`cc_observe${c} = ${sum(taps)};`);
  }
  const returns = feedback.flatMap((e) => [0, 1].map((c) => portSignal(e.from.node, e.from.port, c)));
  const retained = ["cc_solo", "cc_tap", ...Array.from({ length: 8 }, (_, i) => `cc_macro${i + 1}`), ...nodes.flatMap((_, i) => [`cc_bypass${i}`, `cc_mix${i}`]), ...edges.map((_, i) => `cc_edge${i}`)].join("+");
  defs.push("cc_global_amount = cc_mix:cc_fade;");
  // Nonzero dry/wet is latency-aligned. Exactly zero is the explicit,
  // undelayed dry bypass required by the canvas contract.
  const out = [0, 1].map((c) => {
    const dry = c === 0 ? "L" : "R";
    return `attach(select2((cc_mix==0)&(cc_global_amount==0),cc_blend(cc_global_amount,${delayed(dry, latency)},cc_selected${c}),${dry})*(cc_gain:ba.db2linear),${retained})`;
  });
  const forward = `cc_forward(${[...feedback.flatMap((_, i) => [`F${i * 2}`, `F${i * 2 + 1}`]), "L", "R"].join(",")}) = ${[...returns, ...out, "cc_observe0", "cc_observe1"].join(",")} with {\n${defs.join("\n")}\n};`;
  const feedbackExpr = feedback.flatMap((e) => [0, 1].map(() => `(*(cc_edge${edgeIndex.get(e.id)!}) : @(${e.delaySamples - 1}))`));
  const process = feedback.length === 0 ? "process = cc_forward;" : `process = (cc_forward ~ (${feedbackExpr.join(",")})) : (${Array(feedback.length * 2).fill("!").concat(["_", "_", "_", "_"]).join(",")});`;
  const ids = [...new Set(nodes.map((n) => n.module.id))].sort();
  const modules = ids.map((id) => ({ id, licence: sources[id]!.descriptor.licence, ...(sources[id]!.descriptor.licenceDetail === undefined ? {} : { detail: sources[id]!.descriptor.licenceDetail }) }));
  const licences = [...new Set(modules.map((m) => m.licence))].sort();
  if (licences.some((l) => !(l in ranks))) throw new CanvasProgramError("A canvas cannot compile a module with an unknown or non-permissive descriptor licence.");
  const licence = licences.reduce((a, b) => (ranks[b]! > ranks[a]! ? b : a), licences[0] ?? "LicenseRef-Creation-Studio-Original");
  const code = `declare name "ChainCanvas";\ndeclare license ${quote(licence)};\nimport("stdfaust.lib");\n${environments.join("\n")}\n${declarations.join("\n")}\n// Finite 5 ms ramp, initialized at the first sample to the current slider value.\ncc_first = 1-1';\ncc_fade(x) = (loop ~ (_,_,_)) : (_,!,!) with { N=max(1,int(0.005*ma.SR)); changed=x!=x'; loop(y,s,r)=next,step,left with { step=select2(changed,s,(x-y)/N); left=select2(cc_first,max(0,select2(changed,r-1,N-1)),0); next=select2(cc_first|((changed==0)&(r<=1)),y+step,x); }; };\ncc_blend(w,dry,wet) = select2(w==0,select2(w==1,dry+w*(wet-dry),wet),dry);\n${forward}\n${process}\n`;
  if (new Set(params.map((p) => p.name)).size !== params.length) throw new CanvasProgramError("A canvas module's parameter names collide with its wrapper controls.");
  return { code, params, ports: CANVAS_PORTS.map((p) => ({ ...p })), latency, licence: { licence, licences, modules } };
}

/** Values are always supplied by the host, so no gesture recompiles Faust.
 * Defaults from the previous compiled program also let it play during an edit. */
export function canvasValues(raw: unknown, parent: Record<string, number>, facts: readonly CanvasParameter[]): Record<string, number> {
  const data = ChainCanvasData.parse(raw);
  const values = Object.fromEntries(facts.map((p) => [p.name, p.default]));
  for (const [p, v] of Object.entries(parent)) if (p in values) values[p] = v;
  for (const n of data.graph.nodes) {
    for (const [p, v] of Object.entries(n.state.params)) if (canvasParam(n.id, p) in values) values[canvasParam(n.id, p)] = v;
    if (`${n.id}/bypass` in values) values[`${n.id}/bypass`] = Number(n.bypass);
    if (`${n.id}/mix` in values) values[`${n.id}/mix`] = data.mix[n.id] ?? 1;
    if (`${n.id}/key_on` in values) values[`${n.id}/key_on`] = Number(data.graph.edges.some((e) => e.to.node === n.id && "port" in e.to && e.to.port === "key"));
  }
  if ("solo" in values) values.solo = data.solo === undefined ? 0 : data.graph.nodes.findIndex((n) => n.id === data.solo) + 1;
  for (const e of data.graph.edges) if (`e/${e.id}/gain` in values) values[`e/${e.id}/gain`] = e.gain ?? 1;
  return values;
}

export function canvasHash(raw: unknown): string | undefined {
  const parsed = ChainCanvasData.safeParse(raw);
  if (!parsed.success) return undefined;
  const compiled = parsed.data.compiled;
  if (typeof compiled !== "object" || compiled === null || !("hash" in compiled) || typeof compiled.hash !== "string") return undefined;
  return /^[a-f0-9]{64}$/.test(compiled.hash) ? compiled.hash : undefined;
}
