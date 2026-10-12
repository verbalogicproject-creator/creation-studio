// Design contract from the SG0 brief: Eyal Nof's NLKE_kg_toolkit/kg_toolkit/schema.py
// (Apache-2.0). Upstream file unavailable; TypeScript adaptation, not a source copy. See NOTICE.
export type NodeType = { name: string; description?: string };
export type EdgeType = {
  name: string;
  sourceTypes: readonly string[];
  targetTypes: readonly string[];
  directed?: boolean;
  acyclic?: boolean;
  traversable?: boolean;
  description?: string;
};
export type SchemaDefinition = { name: string; nodeTypes: readonly NodeType[]; edgeTypes: readonly EdgeType[] };
export type Admission = "admitted" | "candidate" | "rejected" | "quarantined";
export type Node = {
  id: string;
  type: string;
  qualname: string;
  name: string;
  file_path: string;
  /** Inclusive, one-based source lines. */
  lines: [number, number];
  summary: string;
  tags: string[];
  extra: Record<string, unknown>;
  source_hash: string;
  admission: Admission;
};
export type Edge = {
  type: string;
  src: string;
  tgt: string;
  confidence: number;
  origin: string;
  admission: Admission;
  extra: Record<string, unknown>;
};
export type Graph = { schema: string; nodes: Node[]; edges: Edge[] };
export const compare = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
export const nodeId = (type: string, qualname: string): string => `${type}::${qualname}`;
/** Tuple encoding is unambiguous even when ids contain separators. */
export const edgeId = (edge: Pick<Edge, "type" | "src" | "tgt">): string => JSON.stringify([edge.type, edge.src, edge.tgt]);

export class KGSchema {
  readonly definition: SchemaDefinition;
  constructor(definition: SchemaDefinition) {
    if (!definition.name.trim()) throw new Error("Schema name is required.");
    const unique = (names: string[], kind: string) => {
      if (names.some((n) => !/^[a-z][a-z0-9_]*$/.test(n)) || new Set(names).size !== names.length) throw new Error(`Invalid or duplicate ${kind} types.`);
    };
    unique(definition.nodeTypes.map((n) => n.name), "node");
    unique(definition.edgeTypes.map((e) => e.name), "edge");
    if (!definition.nodeTypes.length) throw new Error("Schema needs node types.");
    const nodes = new Set(definition.nodeTypes.map((n) => n.name));
    for (const edge of definition.edgeTypes) {
      for (const ends of [edge.sourceTypes, edge.targetTypes]) {
        if (!ends.length || new Set(ends).size !== ends.length || ends.some((n) => !nodes.has(n))) throw new Error(`Undeclared or empty endpoints for ${edge.name}.`);
      }
      if (edge.acyclic && edge.directed === false) throw new Error(`Acyclic edge ${edge.name} must be directed.`);
    }
    this.definition = structuredClone(definition);
    // The schema's validated contracts must not change underneath a graph.
    for (const n of this.definition.nodeTypes) Object.freeze(n);
    for (const e of this.definition.edgeTypes) {
      Object.freeze(e.sourceTypes); Object.freeze(e.targetTypes); Object.freeze(e);
    }
    Object.freeze(this.definition.nodeTypes); Object.freeze(this.definition.edgeTypes); Object.freeze(this.definition);
  }
  get name(): string { return this.definition.name; }
  nodeType(name: string): NodeType | undefined { return this.definition.nodeTypes.find((n) => n.name === name); }
  edgeType(name: string): EdgeType | undefined { return this.definition.edgeTypes.find((e) => e.name === name); }
}
