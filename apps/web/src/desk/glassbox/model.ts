import type { Edge, Node, Issue } from "@creation-studio/glassbox";
import type { FindingStatus } from "./StatusMark.tsx";

export type SearchHit = { id: string; name: string; type: string; status?: FindingStatus; admitted: boolean; signals: { exact: number; text: number; graph: number; context?: number }; rank: number };
export type SearchResult = { hits: SearchHit[]; overlay?: { song: string; revision: number; nodes: Node[]; edges: Edge[] } };
export type EdgeGroup = { type: string; direction: "incoming" | "outgoing"; edges: { edge: Edge; node: Node }[] };
export type NodeResult = { node: Node; groups: EdgeGroup[]; excerpt?: string; stale?: boolean };
export type IntegrityResult = { ok: boolean; issues: Issue[] };
export const statusOf = (node: Node): FindingStatus | undefined => {
  const status = node.extra.status;
  return typeof status === "string" && ["ESTABLISHED", "DIRECTIONAL", "NOT_ESTABLISHED", "REFUTED", "CONVENTION"].includes(status) ? status as FindingStatus : undefined;
};
export function visibleGroups(groups: readonly EdgeGroup[], includeCandidates = false): EdgeGroup[] {
  return groups.map((g) => ({ ...g, edges: g.edges.filter(({ edge, node }) => (edge.admission === "admitted" || includeCandidates && edge.admission === "candidate") && (node.admission === "admitted" || includeCandidates && node.admission === "candidate")) }))
    .filter((g) => g.edges.length).sort((a, b) => a.type.localeCompare(b.type) || a.direction.localeCompare(b.direction));
}
export const orderedIssues = (issues: readonly Issue[]): Issue[] => [...issues].sort((a, b) => (a.severity === "error" ? 0 : 1) - (b.severity === "error" ? 0 : 1) || a.check.localeCompare(b.check) || a.subject.localeCompare(b.subject));
/** Port of graph.html's fixed ellipse. Every edge type occupies its own arc. */
export function neighbourLayout(groups: readonly EdgeGroup[]) {
  const others = groups.flatMap((g) => g.edges.map((entry) => ({ ...entry, type: g.type, direction: g.direction })));
  const types = [...new Set(others.map((o) => o.type))];
  return others.map((o) => {
    const inType = others.filter((x) => x.type === o.type), k = inType.indexOf(o), span = 2 * Math.PI / Math.max(types.length, 1);
    const angle = -Math.PI / 2 + types.indexOf(o.type) * span + span * (k + 0.5) / inType.length;
    return { ...o, x: 380 + 250 * Math.cos(angle), y: 157 + 120 * Math.sin(angle) };
  });
}
export const EDGE_COLOUR: Record<string, string> = { has_param: "var(--cable-macro)", has_port: "var(--cable-modulator)", in_category: "var(--etched)", accepts: "var(--cable-song)", about: "var(--paper)", sourced_from: "var(--cable-note)" };
export const NODE_COLOUR: Record<string, string> = { module: "var(--pulse)", param: "var(--cable-macro)", port: "var(--cable-modulator)", op: "var(--cable-song)", finding: "var(--paper)", labs: "var(--cable-note)", category: "var(--etched)", window: "var(--cable-note)" };
