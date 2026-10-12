import { describe, expect, it } from "vitest";
import { canonicalDump, contentHash, declare, edgesOf, integrity, KGSchema, CHECK_ORDER, nodeId, stableJson, traverse, treeHash, type Edge, type Graph, type Node } from "../src/index.ts";

const schema = new KGSchema({ name: "test", nodeTypes: [{ name: "fact" }, { name: "source" }], edgeTypes: [
  { name: "links", sourceTypes: ["fact"], targetTypes: ["fact"], directed: true, acyclic: true },
  { name: "cites", sourceTypes: ["fact"], targetTypes: ["source"] },
  { name: "contradicts", sourceTypes: ["fact"], targetTypes: ["fact"], directed: false, traversable: false },
  { name: "related", sourceTypes: ["fact"], targetTypes: ["source"], directed: false },
] });
const node = (id: string, type = "fact", admission: Node["admission"] = "admitted"): Node => ({ id: nodeId(type, id), type, qualname: id, name: id, file_path: "source.txt", lines: [1, 1], summary: id, tags: [], extra: {}, source_hash: contentHash(id), admission });
const edge = (src: string, tgt: string, over: Partial<Edge> = {}): Edge => ({ type: "links", src: nodeId("fact", src), tgt: nodeId("fact", tgt), confidence: 1, origin: "declared", admission: "admitted", extra: {}, ...over });
const nodes = [node("a"), node("b"), node("c"), node("s", "source")];

describe("self-validating schema", () => {
  it("refuses duplicate, unknown, empty and undirected acyclic contracts", () => {
    const d = schema.definition;
    for (const definition of [
      { ...d, nodeTypes: [...d.nodeTypes, d.nodeTypes[0]] },
      { ...d, edgeTypes: [...d.edgeTypes, d.edgeTypes[0]] },
      { ...d, edgeTypes: [{ name: "bad", sourceTypes: ["missing"], targetTypes: ["fact"] }] },
      { ...d, edgeTypes: [{ name: "bad", sourceTypes: [], targetTypes: ["fact"] }] },
      { ...d, edgeTypes: [{ name: "bad", sourceTypes: ["fact"], targetTypes: ["fact"], directed: false, acyclic: true }] },
    ]) expect(() => new KGSchema(definition)).toThrow();
    expect(Object.isFrozen(schema.definition.edgeTypes[0].sourceTypes)).toBe(true);
  });
});
describe("strict declaration", () => {
  it("refuses absence, dangling, self-loop, undeclared types, bad endpoints and cycles", () => {
    const bad: Edge[][] = [[], [edge("a", "missing")], [edge("a", "a")], [edge("a", "b", { type: "unknown" })], [edge("a", "b", { type: "cites" })], [edge("a", "b"), edge("b", "a")]];
    for (const edges of bad) expect(() => declare(schema, nodes, edges)).toThrow();
    expect(() => declare(schema, [], [edge("a", "b")])).toThrow();
    expect(() => declare(schema, [...nodes, { ...node("a"), name: "other" }], [edge("a", "b")])).toThrow(/Conflicting/);
    expect(() => declare(schema, nodes, [edge("a", "b", { confidence: NaN })])).toThrow(/Malformed/);
  });
  it("dedupes by type/src/tgt, keeps higher confidence and preserves the first tie", () => {
    const low = edge("a", "b", { confidence: 0.6, admission: "candidate", origin: "regex" });
    const high = edge("a", "b", { extra: { source: "human" } });
    const tie = edge("a", "b", { extra: { source: "later" } });
    const g = declare(schema, [node("a"), node("b"), node("a")], [low, high, tie]);
    expect(g.nodes).toHaveLength(2); expect(g.edges).toEqual([high]);
    const undirected = declare(schema, nodes, [edge("a", "b", { type: "contradicts", confidence: 0.6 }), edge("b", "a", { type: "contradicts" })]);
    expect(undirected.edges).toHaveLength(1); expect(undirected.edges[0].confidence).toBe(1);
  });
  it("runs caller checks and refuses their errors", () => {
    expect(() => declare(schema, nodes, [edge("a", "b")], [() => [{ check: "caller", severity: "error", subject: "a", message: "No evidence", detail: {} }]])).toThrow(/caller/);
  });
});
it("emits all six integrity checks in fixed order, then caller checks", () => {
  const graph: Graph = { schema: "test", nodes: [...nodes, node("orphan"), node("unknown", "bad")], edges: [edge("a", "missing"), edge("a", "b", { type: "bad" }), edge("a", "b", { type: "cites" }), edge("a", "b"), edge("b", "a"), edge("b", "b", { type: "contradicts" })] };
  const issues = integrity(graph, schema, [() => [{ check: "caller", severity: "error", message: "Check", subject: "a", detail: {} }]]);
  expect([...new Set(issues.map((i) => i.check))]).toEqual([...CHECK_ORDER, "caller"]);
  expect(issues.filter((i) => i.check === "orphans" || i.check === "self_loops").every((i) => i.severity === "warning")).toBe(true);
  expect(issues.filter((i) => ["dangling", "undeclared_types", "endpoint_types", "cycles"].includes(i.check)).every((i) => i.severity === "error")).toBe(true);
  expect(integrity(graph, schema)).toEqual(integrity({ ...graph, nodes: [...graph.nodes].reverse(), edges: [...graph.edges].reverse() }, schema));
});
it("reads admitted edges only and traverses in sorted hops with direction and nontraversable rules", () => {
  const graph = declare(schema, [node("a"), node("b"), node("c"), node("d", "fact", "candidate"), node("s", "source")], [edge("a", "c"), edge("a", "b"), edge("b", "c"), edge("a", "d", { admission: "candidate", confidence: 0.6, origin: "regex" }), edge("c", "a", { type: "contradicts" }), edge("b", "s", { type: "related", tgt: "source::s" })]);
  expect(edgesOf(graph, "fact::a").some((e) => e.tgt === "fact::d")).toBe(false);
  expect(traverse(graph, schema, "fact::a", 2)).toEqual(["fact::b", "fact::c", "source::s"]);
  expect(traverse(graph, schema, "fact::c", 2)).toEqual([]);
  expect(traverse(graph, schema, "source::s", 1)).toEqual(["fact::b"]);
  expect(traverse(graph, schema, "fact::a", 1, true)).toEqual(["fact::b", "fact::c", "fact::d"]);
  expect(traverse(graph, schema, "fact::d", 2)).toEqual([]);
});
it("canonicalises keys, node/edge order and tags without a clock; hashes sorted relative files", () => {
  const graph = declare(schema, nodes, [edge("a", "b"), edge("b", "c")]);
  const reordered = { ...graph, nodes: [...graph.nodes].reverse().map((n) => ({ ...n, extra: { z: 2, a: 1 }, tags: ["z", "a"] })), edges: [...graph.edges].reverse() };
  expect(canonicalDump(reordered)).toBe(canonicalDump({ ...reordered, nodes: [...reordered.nodes].reverse().map((n) => ({ ...n, extra: { a: 1, z: 2 }, tags: ["a", "z"] })) }));
  for (const key of ["cpu", "timestamp", "generatedAt", "created_at"]) expect(() => stableJson({ nested: { [key]: 1 } })).toThrow(/Volatile/);
  expect(() => stableJson({ lost: undefined })).toThrow();
  const files = [{ path: "a.ts", content: "a" }, { path: "b.ts", content: "b" }];
  expect(treeHash(files)).toBe(treeHash([...files].reverse()));
  expect(treeHash(files)).not.toBe(treeHash([{ ...files[0], content: "c" }, files[1]]));
  expect(() => treeHash([{ path: "../a.ts", content: "a" }])).toThrow();
});

it("validates every runtime node and edge field before use", () => {
  const parsed = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  for (const [field, value] of Object.entries({ id: 4, type: [], qualname: null, name: {}, file_path: false, summary: 9, source_hash: 2, admission: "unknown", tags: "cpu", extra: [], lines: "12" })) {
    expect(() => declare(schema, [parsed({ ...node("a"), [field]: value }), node("b")], [edge("a", "b")]), field).toThrow(/Malformed/);
  }
  for (const value of [null, [1], ["cpu", 1]]) expect(() => declare(schema, [parsed({ ...node("a"), tags: value }) as Node, node("b")], [edge("a", "b")])).toThrow(/Malformed/);
  for (const [field, value] of Object.entries({ type: 1, src: [], tgt: null, origin: false, admission: "unknown", confidence: "1", extra: null })) {
    expect(() => declare(schema, [node("a"), node("b")], [parsed({ ...edge("a", "b"), [field]: value })]), field).toThrow(/Malformed/);
  }
  for (const confidence of [NaN, Infinity, -Infinity]) expect(() => declare(schema, [node("a"), node("b")], [edge("a", "b", { confidence })])).toThrow(/Malformed/);
  for (const extra of [new Date(), new Map()]) expect(() => declare(schema, [{ ...node("a"), extra: extra as unknown as Node["extra"] }, node("b")], [edge("a", "b")])).toThrow(/Malformed/);
});
