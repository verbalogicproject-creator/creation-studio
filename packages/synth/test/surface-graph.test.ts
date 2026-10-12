import fs from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { canonicalDump, contentHash, integrity } from "@creation-studio/glassbox";
import { Command } from "../src/commands.ts";
import { Song } from "../src/index.ts";
import { listModules, moduleInfo } from "../src/node/agent.ts";
import { COPILOT_OPS, validateProposal } from "../src/node/copilot.ts";
import { factoryPresets, factorySounds } from "../src/node/presets.ts";
import { extractSurfaceGraph, labsNodes, surfaceChecks, surfaceGraphPath, surfaceRoot } from "../src/node/surface/extract.ts";
import { surfaceSchema } from "../src/node/surface/schema.ts";

const graph = extractSurfaceGraph();
const modules = listModules().map((m) => moduleInfo(m.id));
const owner = { kind: "channel", id: "target" }, address = { owner, patch: "inserts", node: "selected" };
const moduleRef = (id: string) => ({ id, version: moduleInfo(id).version });
const audioEdge = (id: string, from: string, to: string) => ({ id, kind: "audio", from: { node: from, port: "out" }, to: { node: to, port: "in" } });
function fixture(module: string, inInstrument = false) {
  const selected = { id: "selected", module: moduleRef(module) };
  const root = { id: "root", module: moduleRef("kick") }, mid = { id: "mid", module: moduleRef("eq3") };
  return Song.parse({ schemaVersion: 2, id: "surface-test", title: "Surface fixture", created: "fixture", updated: "fixture",
    channels: [
      { id: "target", name: "Target", kind: "instrument",
        instrument: { nodes: inInstrument ? [root, mid, selected] : [root], edges: inInstrument ? [audioEdge("first", "root", "mid"), audioEdge("second", "mid", "selected"), audioEdge("last", "selected", "out")] : [audioEdge("root-out", "root", "out")] },
        inserts: inInstrument ? {} : { nodes: [selected], edges: [audioEdge("first", "in", "selected"), audioEdge("last", "selected", "out")] },
      },
      { id: "source", name: "Source", kind: "audio" },
    ], surface: { controls: [{ id: "motion", name: "Motion", type: "knob", value: 0.5, x: 0, y: 0 }] },
  });
}
const preview = async (song: Song, command: unknown) => {
  // Static acceptance mirrors validation only; proposal grounding additionally requires packed facts.
  try { validateProposal(song, [Command.parse(command)]); return true; } catch { return false; }
};
const acceptsCategory = (op: string, category: string) => graph.edges.some((e) => e.type === "accepts" && e.src === `op::${op}` && e.tgt === `category::${category}`);

describe("surface artifact", () => {
  it("rebuilds byte-identically twice and matches the committed graph; UPDATE_SURFACE_GRAPH=1 rewrites", () => {
    const first = canonicalDump(graph), second = canonicalDump(extractSurfaceGraph());
    expect(second).toBe(first);
    if (process.env.UPDATE_SURFACE_GRAPH === "1") fs.writeFileSync(surfaceGraphPath, first);
    expect(fs.readFileSync(surfaceGraphPath, "utf8"), "Surface drift: regenerate SAG with UPDATE_SAG_SURFACE=1 first, then run UPDATE_SURFACE_GRAPH=1 npx vitest run packages/synth/test/surface-graph.test.ts").toBe(first);
    expect(first).not.toMatch(/"(?:cpu|timestamp|generatedAt|created_at|createdAt|updatedAt)"\s*:/);
    expect(integrity(graph, surfaceSchema, surfaceChecks).filter((i) => i.severity === "error")).toEqual([]);
  });
  it("has positive structure and exactly the loader facts, with resolvable source ranges", () => {
    expect(graph.nodes.length).toBeGreaterThan(0); expect(graph.edges.length).toBeGreaterThan(0);
    expect(new Set(graph.nodes.map((n) => n.id)).size).toBe(graph.nodes.length);
    expect(graph.nodes.filter((n) => n.type === "module" && n.extra.strip !== true).map((n) => n.qualname).sort()).toEqual(modules.map((m) => m.id).sort());
    for (const m of modules) {
      expect(graph.edges.some((e) => e.src === `module::${m.id}` && e.type === "in_category" && e.tgt === `category::${m.category}`)).toBe(true);
      expect(graph.nodes.filter((n) => n.type === "param" && n.extra.module === m.id).map((n) => n.qualname).sort()).toEqual(m.params.map((p) => `${m.id}#${p.name}`).sort());
      expect(graph.nodes.filter((n) => n.type === "port" && n.extra.module === m.id).map((n) => n.qualname).sort()).toEqual(m.ports.map((p) => `${m.id}/${p.name}`).sort());
    }
    for (const n of graph.nodes) {
      const lines = fs.readFileSync(`${surfaceRoot}/${n.file_path}`, "utf8").split("\n");
      expect(n.lines[0]).toBeGreaterThan(0); expect(n.lines[1]).toBeLessThanOrEqual(lines.length);
      expect(n.source_hash).toMatch(/^sha256:[a-f0-9]{64}$/);
    }
    expect(graph.edges.every((e) => e.confidence === 1 && e.origin === "declared" && e.admission === (graph.nodes.find((n) => n.id === e.src)?.type === "finding" ? graph.nodes.find((n) => n.id === e.src)!.admission : "admitted"))).toBe(true);
    for (const op of COPILOT_OPS) expect(graph.nodes.find((n) => n.id === `op::${op}`)?.extra.copilot).toBe(true);
    expect(graph.nodes.some((n) => n.type === "finding")).toBe(true);
    // Tracks exist only in the per-request overlay, never in the artifact.
    expect(graph.nodes.some((n) => n.type === "track")).toBe(false);
  });
  it("keeps presets/Sounds slim, with only id/name and the loader's module relationship", () => {
    for (const [type, values] of [["preset", factoryPresets()], ["sound", factorySounds()]] as const) {
      const actual = graph.nodes.filter((n) => n.type === type);
      expect(actual.map((n) => [n.qualname, n.name]).sort()).toEqual(values.map((p) => [`${p.module.id}/${p.id}`, p.name]).sort());
      for (const n of actual) {
        expect(Object.keys(n.extra)).toEqual(["id"]);
        expect(graph.edges.some((e) => e.src === n.id && e.tgt === `module::${n.qualname.split("/")[0]}` && e.type === (type === "preset" ? "preset_for" : "sound_uses"))).toBe(true);
      }
    }
  });
  it("splits LABS on numbered headings with exact inclusive lines and section hashes", () => {
    const text = "# LABS\n\n## 1. First\nalpha\n\n## 9. Later\nbeta\n";
    const sections = labsNodes(text);
    expect(sections.map((n) => [n.id, n.lines])).toEqual([["labs::1", [3, 5]], ["labs::9", [6, 8]]]);
    expect(sections[0].extra).toEqual({ section: 1, title: "First" });
    expect(sections.every((n) => !("content" in n.extra))).toBe(true);
    expect(sections[0].source_hash).toBe(contentHash("## 1. First\nalpha\n"));
    expect(labsNodes(text.replace("alpha", "changed"))[0].source_hash).not.toBe(sections[0].source_hash);
    const stale = structuredClone(graph); stale.nodes.find((n) => n.type === "labs")!.source_hash = contentHash("changed");
    expect(integrity(stale, surfaceSchema, surfaceChecks).some((i) => i.check === "stale_evidence")).toBe(true);
  });
  it("does not import web code or another catalogue, and keeps findings as a separate SG1 input", () => {
    const extract = fs.readFileSync(new URL("../src/node/surface/extract.ts", import.meta.url), "utf8");
    expect(extract).not.toMatch(/(?:from\s+|import\s*\()["'][^"']*(?:apps\/web|desk\/catalog|faces\.tsx)/);
    expect(Array.isArray(JSON.parse(fs.readFileSync(new URL("../src/node/surface/findings.json", import.meta.url), "utf8")))).toBe(true);
    const schema = JSON.parse(fs.readFileSync(new URL("../src/node/surface/findings.schema.json", import.meta.url), "utf8"));
    expect(schema.items.required).toContain("evidence"); expect(schema.items.required).toContain("admission");
  });
  it("caller checks reject unsourced findings, unresolved anchors and missing Copilot coverage", () => {
    const broken = structuredClone(graph);
    const source = broken.nodes.find((n) => n.type === "module")!;
    broken.nodes.push({ ...source, id: "finding::unsourced", type: "finding", qualname: "unsourced", summary: "[[node:invented]]" });
    broken.nodes.find((n) => n.id === `op::${COPILOT_OPS[0]}`)!.extra.copilot = false;
    const errors = integrity(broken, surfaceSchema, surfaceChecks).filter((i) => i.severity === "error");
    expect(errors.some((i) => i.check === "unsourced_finding")).toBe(true);
    expect(errors.some((i) => i.check === "unresolved_anchor")).toBe(true);
    expect(errors.some((i) => i.check === "copilot_op_coverage")).toBe(true);
  });
  it("the findings schema accepts LABS and named Copilot sections, and requires evidence/admission", () => {
    const schema = JSON.parse(fs.readFileSync(new URL("../src/node/surface/findings.schema.json", import.meta.url), "utf8"));
    const validate = new Ajv2020({ strict: false }).compile(schema);
    const finding = { id: "sidechain-direction", section: "71", claim: "The ducked track takes the key.", status: "ESTABLISHED", verified_here: false, evidence: { source: "LABS.md#71", lines: [1, 2], quote: "the ducked track" }, about: ["module::comp", "op::set_key"], admission: "candidate" };
    expect(validate([finding])).toBe(true);
    expect(validate([{ ...finding, section: "copilot.ts", status: "CONVENTION", evidence: { ...finding.evidence, source: "packages/synth/src/node/copilot.ts" } }])).toBe(true);
    expect(validate([{ ...finding, section: 71 }])).toBe(true);
    const { evidence: _e, ...unsourced } = finding, { admission: _a, ...unreviewed } = finding;
    expect(validate([unsourced])).toBe(false); expect(validate([unreviewed])).toBe(false);
    expect(validate([{ ...finding, admission: "guessed" }])).toBe(false);
  });
});

describe("accepts mirrors validateProposal via runtime command fixtures (no model)", () => {
  it("agrees on add_insert and add_branch for every module category", async () => {
    const seen = new Set<string>();
    for (const m of modules) {
      if (seen.has(m.category)) continue; seen.add(m.category);
      for (const op of ["add_insert", "add_branch"]) {
        const song = fixture("comp");
        const command = { op, owner, node: { id: "new", module: moduleRef(m.id) }, ...(op === "add_branch" ? { edge: "last", blend: { id: "new-blend", version: moduleInfo("blend").version } } : {}) };
        expect(await preview(song, command), `${op} ${m.id}`).toBe(acceptsCategory(op, m.category));
      }
    }
  });
  it("agrees on remove/move category restrictions inside the instrument patch", async () => {
    for (const module of ["comp", "utility", "fm", "lfo"]) for (const op of ["remove_insert", "move_insert"]) {
      const command = { op, address: { ...address, patch: "instrument" }, ...(op === "move_insert" ? { onEdge: "first" } : {}) };
      expect(await preview(fixture(module, true), command), `${op} ${module}`).toBe(acceptsCategory(op, moduleInfo(module).category));
    }
  });
  it("agrees on all installed key inputs and distinguishes clearing a key", async () => {
    for (const m of modules) {
      const admitted = graph.edges.some((e) => e.type === "accepts" && e.src === "op::set_key" && graph.nodes.find((n) => n.id === e.tgt)?.extra.module === m.id);
      expect(await preview(fixture(m.id), { op: "set_key", address, from: { kind: "channel", id: "source" } }), m.id).toBe(admitted);
      expect(await preview(fixture(m.id), { op: "set_key", address, from: null }), `clear ${m.id}`).toBe(true);
      expect(await preview(fixture(m.id), { op: "set_bypass", address, on: true }), `bypass ${m.id}`).toBe(acceptsCategory("set_bypass", m.category));
    }
  });
  it("agrees on editable parameters and cablable targets, including host/note/read-only refusals", async () => {
    for (const module of ["comp", "kick", "lfo", "utility"]) {
      const m = moduleInfo(module), song = fixture(module);
      for (const p of m.params) {
        const n = graph.nodes.find((n) => n.id === `param::${module}#${p.name}`)!;
        const caps = n.extra.caps as { editable: boolean; cablable: boolean };
        expect(await preview(song, { op: "set_params", address, params: { [p.name]: p.default } }), `${module}.${p.name} edit`).toBe(acceptsCategory("set_params", m.category) && caps.editable);
        expect(await preview(song, { op: "apply_preset", address, preset: { id: "fixture", name: "Fixture", module: moduleRef(module), params: { [p.name]: p.default }, created: "fixture" } }), `${module}.${p.name} preset`).toBe(acceptsCategory("apply_preset", m.category) && caps.editable);
        expect(await preview(song, { op: "add", coll: "connections", item: { id: "fixture-cable", source: { kind: "control", ref: "motion" }, target: { kind: "insert", owner: "target", node: "selected", param: p.name }, min: p.min, max: p.max } }), `${module}.${p.name} cable`).toBe(caps.cablable);
      }
    }
  });
  it("agrees on modulator cable-source categories, without restricting non-module sources", async () => {
    const seen = new Set<string>();
    for (const m of modules) {
      if (seen.has(m.category)) continue; seen.add(m.category);
      const base = fixture("comp");
      const song = Song.parse({ ...base, channels: base.channels.map((c) => c.id !== "source" ? c : { ...c, kind: "instrument", instrument: { nodes: [{ id: "root-source", module: moduleRef("kick") }, { id: "mod-source", module: moduleRef(m.id) }], edges: [audioEdge("root-source-out", "root-source", "out")] } }) });
      const p = moduleInfo("comp").params.find((p) => p.name === "ratio")!;
      const command = { op: "add", coll: "connections", item: { id: "source-fixture", source: { kind: "modulator", channel: "source", ref: "mod-source" }, target: { kind: "insert", owner: "target", node: "selected", param: "ratio" }, min: p.min, max: p.max } };
      expect(await preview(song, command), `cable source ${m.id}`).toBe(acceptsCategory("add", m.category));
    }
  });
});
