// Extracted, never typed: kg-rag-cookbook's dump/assert_positive/anchor doctrine (Apache-2.0).
// Semantic source hashes omit measured/clock fields; LABS hashes cover the exact section text.
import { verifiedExcerpt } from "./evidence.ts";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalDump, compare, contentHash, declare, integrity, nodeId, stableJson, verifyAnchors, type Edge, type Graph, type IntegrityCheck, type Issue, type Node } from "@creation-studio/glassbox";
import { commandCatalog, listModules, moduleInfo } from "../agent.ts";
import { factoryPresets, factorySounds } from "../presets.ts";
import { COPILOT_OPS } from "../copilot-ops.ts";
import { addSagSurface } from "./sag.ts";
import { CATEGORY_ACCEPTS, surfaceSchema } from "./schema.ts";
import { STRIP_MODULE, STRIP_PARAMS } from "./strip.ts";
import { findingFacts, findingEvidenceCheck } from "./findings.ts";

export const surfaceRoot = fileURLToPath(new URL("../../../../../", import.meta.url));
export const surfaceGraphPath = path.join(surfaceRoot, "packages/synth/surface-graph.json");
const agentFile = "packages/synth/src/node/agent.ts";
const read = (file: string) => fs.readFileSync(path.join(surfaceRoot, file), "utf8");
const lineRange = (file: string): [number, number] => [1, read(file).split("\n").length];
function sourceLine(file: string, predicate: (line: string) => boolean): [number, number] {
  const index = read(file).split("\n").findIndex(predicate);
  if (index < 0) throw new Error(`Source contract missing in ${file}`);
  return [index + 1, index + 1];
}
function makeNode(type: string, qualname: string, name: string, file_path: string, lines: [number, number], summary: string, extra: Record<string, unknown>, tags: string[] = []): Node {
  return { id: nodeId(type, qualname), type, qualname, name, file_path, lines, summary, tags, extra, source_hash: contentHash(stableJson({ name, summary, extra, tags: [...tags].sort(compare) })), admission: "admitted" };
}
export function labsNodes(text: string): Node[] {
  const lines = text.split("\n"), sections = lines.flatMap((line, i) => {
    const match = /^## (\d+)\. (.+)$/.exec(line);
    return match ? [{ section: match[1], title: match[2], start: i }] : [];
  });
  return sections.map((s, i) => {
    const end = sections[i + 1]?.start ?? lines.length, content = lines.slice(s.start, end).join("\n");
    const n = makeNode("labs", s.section, `LABS §${s.section}: ${s.title}`, "LABS.md", [s.start + 1, end], s.title, { section: Number(s.section), title: s.title }, ["labs"]);
    n.source_hash = contentHash(content); return n;
  });
}

export function extractSurfaceGraph(): Graph {
  const nodes: Node[] = [], edges: Edge[] = [];
  const edge = (type: string, src: string, tgt: string, extra: Record<string, unknown> = {}) => edges.push({ type, src, tgt, confidence: 1, origin: "declared", admission: "admitted", extra });
  const modules = listModules().map((m) => moduleInfo(m.id));
  for (const category of [...new Set(modules.map((m) => m.category))].sort(compare)) {
    nodes.push(makeNode("category", category, category, agentFile, sourceLine(agentFile, (line) => line.startsWith("export function moduleInfo")), `Module category: ${category}.`, {}, [category]));
  }
  for (const m of modules) {
    const file = `apps/web/public/wam/${m.id}/descriptor.json`, lines = lineRange(file), id = nodeId("module", m.id);
    // The shared loader is the only module-fact authority. Never hash raw descriptor bytes (cpu churn).
    const { params, ports, cablableParams: _cablable, ...facts } = m;
    void _cablable;
    nodes.push(makeNode("module", m.id, m.name, file, lines, `${m.name}: ${m.category}.`, facts, [m.category]));
    edge("in_category", id, nodeId("category", m.category));
    for (const p of params) {
      const paramId = nodeId("param", `${m.id}#${p.name}`);
      nodes.push(makeNode("param", `${m.id}#${p.name}`, p.label ?? p.name, file, lines, `${m.name} ${p.name}: ${p.min}..${p.max}${p.unit ? ` ${p.unit}` : ""}.`, { ...p, module: m.id }, [m.category, ...(p.caps.editable ? ["editable"] : []), ...(p.caps.cablable ? ["cablable"] : [])]));
      edge("has_param", id, paramId);
    }
    for (const p of ports) {
      const portId = nodeId("port", `${m.id}/${p.name}`);
      nodes.push(makeNode("port", `${m.id}/${p.name}`, p.name, file, lines, `${m.name} ${p.direction} ${p.kind} ${p.role} port.`, { ...p, module: m.id }, [p.kind, p.role, p.direction]));
      edge("has_port", id, portId);
      if (p.role === "key" && p.direction === "in") edge("accepts", nodeId("op", "set_key"), portId, { condition: "from is non-null; clearing a key needs no key port" });
    }
  }
  // Mixer strip parameters are cable targets (`target.kind === "strip"`) with the specs of the desk mixer
  // (apps/web/src/desk/windows/mixer.tsx PAN and SEND over pages/Synth/params.ts VOLUME_DB); a test pins these values to that source.
  const stripFile = "apps/web/src/desk/windows/mixer.tsx", stripLines = sourceLine(stripFile, (line) => line.startsWith("const PAN"));
  const stripId = nodeId("module", STRIP_MODULE);
  nodes.push(makeNode("module", STRIP_MODULE, "Mixer strip", stripFile, stripLines, "Mixer strip: the level, pan and send level of a channel, bus or master.", { id: STRIP_MODULE, name: "Mixer strip", category: "strip", version: "1", strip: true }, ["strip"]));
  for (const p of STRIP_PARAMS) {
    const caps = { editable: true, automatable: true, cablable: true, hostOwned: false, noteDriven: false, readOnly: false };
    nodes.push(makeNode("param", `${STRIP_MODULE}#${p.name}`, p.label, stripFile, stripLines, `Mixer strip ${p.name}: ${p.min}..${p.max}${p.unit ? ` ${p.unit}` : ""}.`, { ...p, module: STRIP_MODULE, caps, control: "continuous" }, ["strip", "editable", "cablable"]));
    edge("has_param", stripId, nodeId("param", `${STRIP_MODULE}#${p.name}`));
  }
  const copilotOps = new Set<string>(COPILOT_OPS);
  for (const op of commandCatalog()) {
    const extra: Record<string, unknown> = { copilot: copilotOps.has(op.op), ...(op.op === "add" ? { copilot_cable: true, collection: "connections", target_cap: "cablable", source_category: "modulator" } : {}) };
    if (op.op === "set_params" || op.op === "apply_preset") extra.parameter_cap = "editable";
    nodes.push(makeNode("op", op.op, op.op, agentFile, sourceLine(agentFile, (line) => line.startsWith(`  ${op.op}:`)), op.description, extra, copilotOps.has(op.op) ? ["copilot"] : []));
    for (const category of CATEGORY_ACCEPTS[op.op] ?? []) {
      if (modules.some((m) => m.category === category)) edge("accepts", nodeId("op", op.op), nodeId("category", category), {
        ...(op.op === "remove_insert" || op.op === "move_insert" ? { patch: "instrument" } : {}),
        ...(op.op === "add" ? { collection: "connections", source_kind: "modulator", role: "cable_source" } : {}),
      });
    }
  }
  // Loader values are deliberately projected to id/name and the module relationship only.
  for (const [type, values] of [["preset", factoryPresets()], ["sound", factorySounds()]] as const) for (const value of values) {
    const qualname = `${value.module.id}/${value.id}`, file = `apps/web/public/${type === "preset" ? "presets" : "sounds"}/index.json`;
    nodes.push(makeNode(type, qualname, value.name, file, sourceLine(file, (line) => line.includes(`"${value.id}"`)), value.name, { id: value.id }, []));
    edge(type === "preset" ? "preset_for" : "sound_uses", nodeId(type, qualname), nodeId("module", value.module.id));
  }
  const labs = labsNodes(read("LABS.md"));
  if (!modules.length || !labs.length || !nodes.some((n) => n.type === "preset") || !nodes.some((n) => n.type === "sound")) throw new Error("Surface extraction produced no modules, LABS, presets or Sounds: absence is not a result.");
  nodes.push(...labs);
  addSagSurface(surfaceRoot, nodes, edges);
  const findings = findingFacts(surfaceRoot);
  nodes.push(...findings.nodes); edges.push(...findings.edges);
  return declare(surfaceSchema, nodes, edges, surfaceChecks);
}

const issue = (check: string, subject: string, message: string, detail: Record<string, unknown> = {}): Issue => ({ check, severity: "error", subject, message, detail });
export const surfaceChecks: readonly IntegrityCheck[] = [
  findingEvidenceCheck(surfaceRoot),
  (graph) => graph.nodes.filter((n) => n.type === "finding" && !graph.edges.some((e) => e.type === "sourced_from" && e.src === n.id)).map((n) => issue("unsourced_finding", n.id, "A finding must have a source.")),
  (graph) => {
    const current = new Map(labsNodes(read("LABS.md")).map((n) => [n.id, n.source_hash]));
    return graph.nodes.filter((n) => n.type === "labs" && current.get(n.id) !== n.source_hash).map((n) => issue("stale_evidence", n.id, "LABS section content changed."));
  },
  (graph) => {
    const known = new Set(graph.nodes.map((n) => n.id));
    return graph.nodes.flatMap((n) => {
      let text = n.summary;
      if (n.type === "labs") {
        try { text += `\n${verifiedExcerpt(n, surfaceRoot)}`; }
        catch { return [issue("stale_evidence", n.id, "LABS section hash or lines changed.")]; }
      }
      return verifyAnchors(text, known).missing.map((id) => issue("unresolved_anchor", n.id, `Anchor does not resolve: ${id}`, { id }));
    });
  },
  (graph) => COPILOT_OPS.filter((op) => !graph.nodes.some((n) => n.id === nodeId("op", op) && n.extra.copilot === true)).map((op) => issue("copilot_op_coverage", nodeId("op", op), "Copilot op is missing or unflagged.")),
];

export function checkSurfaceGraph() {
  const graph = extractSurfaceGraph(), dump = canonicalDump(graph), rebuilt = canonicalDump(extractSurfaceGraph());
  const issues = integrity(graph, surfaceSchema, surfaceChecks);
  if (dump !== rebuilt) issues.push(issue("determinism", "surface-graph.json", "Two surface builds differ."));
  if (!fs.existsSync(surfaceGraphPath) || fs.readFileSync(surfaceGraphPath, "utf8") !== dump) issues.push(issue("drift", "surface-graph.json", "Surface graph changed; regenerate SAG with UPDATE_SAG_SURFACE=1 first, then run UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts."));
  const counts = <T extends { type: string }>(items: T[]) => Object.fromEntries([...new Set(items.map((n) => n.type))].sort(compare).map((type) => [type, items.filter((n) => n.type === type).length]));
  return { ok: !issues.some((i) => i.severity === "error"), issues, nodes: counts(graph.nodes), edges: counts(graph.edges) };
}
/** Read the committed artifact; the check command separately proves it is current. */
export function loadSurfaceGraph(): Graph {
  const graph = JSON.parse(fs.readFileSync(surfaceGraphPath, "utf8")) as Graph;
  if (graph.schema !== surfaceSchema.name) throw new Error("Unknown surface graph schema.");
  return declare(surfaceSchema, graph.nodes, graph.edges, surfaceChecks);
}
