import { useEffect, useState } from "react";
import { registerBody, type WindowBodyProps } from "../bodies.ts";
import { useSynth } from "../../pages/Synth/store.ts";
import { openGlassbox, workspaceSnapshot } from "../workspace.ts";
import { sagIds } from "../sag/ids.ts";
import { FactChip } from "../glassbox/FactChip.tsx";
import { StatusMark, STATUS_WORDS } from "../glassbox/StatusMark.tsx";
import { useGlassboxTarget } from "../glassbox/selection.ts";
import { useSurfaceRead } from "../glassbox/useSurfaceRead.ts";
import { EDGE_COLOUR, NODE_COLOUR, neighbourLayout, orderedIssues, statusOf, visibleGroups, type SearchHit, type SearchResult, type NodeResult, type IntegrityResult } from "../glassbox/model.ts";
import "../glassbox/glassbox.css";

const inspectionContext = () => {
  const workspace = workspaceSnapshot(), focused = workspace.windows.find((w) => w.id === workspace.focused);
  return { ...(focused ? { focusedWindow: sagIds.window(focused.type) } : {}), openWindows: [...new Set(workspace.windows.map((w) => sagIds.window(w.type)))].slice(0, 40) };
};

export function GlassboxWindow({ window }: WindowBodyProps) { return window.minimised ? null : <Glassbox />; }
export function Glassbox() {
  const [query, setQuery] = useState("comp key"), [settled, setSettled] = useState(query);
  const [candidates, setCandidates] = useState(false), [view, setView] = useState<"node" | "integrity">("node");
  const target = useGlassboxTarget((s) => s.nodeId), targetRevision = useGlassboxTarget((s) => s.revision);
  const songId = useSynth((s) => s.song.id), songRevision = useSynth((s) => s.song.revision);
  const [context, setContext] = useState(inspectionContext);
  useEffect(() => { const timer = setTimeout(() => { setSettled(query); setContext(inspectionContext()); }, 180); return () => clearTimeout(timer); }, [query]);
  useEffect(() => { setView("node"); }, [target, targetRevision]);
  const params = new URLSearchParams({ candidates: candidates ? "1" : "0", song: songId });
  // Revision keys refresh the overlay without putting revision into the route's strict query schema.
  const search = useSurfaceRead<SearchResult>(view === "node" ? `search?${params}&q=${encodeURIComponent(settled)}&context=${encodeURIComponent(JSON.stringify(context))}` : undefined, `Glassbox search: ${settled}, song revision ${songRevision}`);
  const node = useSurfaceRead<NodeResult>(view === "node" ? `node/${encodeURIComponent(target)}?${params}` : undefined, `Glassbox node: ${target}, open ${targetRevision}, song revision ${songRevision}`);
  const integrity = useSurfaceRead<IntegrityResult>(view === "integrity" ? "integrity" : undefined, "Glassbox integrity", false);
  return <GlassboxContent query={query} onQuery={setQuery} candidates={candidates} onCandidates={setCandidates} view={view} onView={setView} current={target} hits={search.data?.hits ?? []} node={node.data} integrity={integrity.data} searching={search.loading} loadingNode={node.loading} loadingIntegrity={integrity.loading} problems={[search.problem, node.problem, integrity.problem].filter((p): p is string => !!p)} />;
}

type ContentProps = {
  query: string; onQuery?: (query: string) => void; candidates?: boolean; onCandidates?: (on: boolean) => void;
  view?: "node" | "integrity"; onView?: (view: "node" | "integrity") => void; current?: string; hits?: SearchHit[];
  node?: NodeResult; integrity?: IntegrityResult; searching?: boolean; loadingNode?: boolean; loadingIntegrity?: boolean; problems?: string[];
};
export function GlassboxContent({ query, onQuery, candidates = false, onCandidates, view = "node", onView, current, hits = [], node, integrity, searching, loadingNode, loadingIntegrity, problems = [] }: ContentProps) {
  return <section className="desk-glassbox" aria-label="Glassbox">
    <div className="glassbox-tools">
      <form role="search" onSubmit={(e) => { e.preventDefault(); onQuery?.(query); }}><input aria-label="Search the surface graph" data-sag-id="c:glassbox.query" value={query} onChange={(e) => onQuery?.(e.target.value)} maxLength={1200} autoComplete="off" /></form>
      <div className="glassbox-seg" role="group" aria-label="Edges shown"><button type="button" data-sag-id="c:glassbox.admitted" aria-pressed={!candidates} onClick={() => onCandidates?.(false)}>Admitted</button><button type="button" data-sag-id="c:glassbox.candidates" aria-pressed={candidates} onClick={() => onCandidates?.(true)}>With candidates</button></div>
      <div className="glassbox-seg" role="group" aria-label="View"><button type="button" data-sag-id="c:glassbox.node" aria-pressed={view === "node"} onClick={() => onView?.("node")}>Node</button><button type="button" data-sag-id="c:glassbox.integrity" aria-pressed={view === "integrity"} onClick={() => onView?.("integrity")}>Integrity{integrity ? ` ${integrity.issues.length}` : ""}</button></div>
    </div>
    {problems.map((problem, i) => <p key={i} role="alert">{problem}</p>)}
    {view === "integrity" ? <>{loadingIntegrity ? <p role="status">Checking integrity…</p> : integrity && <IntegrityView result={integrity} />}</> : <div className="glassbox-split">
      <div className="glassbox-results glassbox-well" aria-label="Results" aria-busy={!!searching}>
        {searching ? <p role="status" className="glassbox-empty">Searching…</p> : hits.filter((h) => candidates || h.admitted).map((h) => <button type="button" key={h.id} className="glassbox-hit" aria-current={h.id === current} data-sag-id={`c:glassbox.open:${h.id}`} onClick={() => openGlassbox(h.id)}>
          <span className="glassbox-name">{h.status && <StatusMark status={h.status} />} {h.name}</span><span className="glassbox-rank">rank {h.rank.toFixed(3)}</span>
          <span className="glassbox-signals">{(["exact", "text", "graph", "context"] as const).map((key) => <span key={key} className={h.signals[key] ? "on" : ""} title={`${key}: ${h.signals[key] ?? 0}`}>{h.signals[key] ? "✓" : "–"} {key === "graph" ? "one hop" : key}</span>)}</span><span className="glassbox-id">{h.id}</span>
        </button>)}
        {!searching && !hits.filter((h) => candidates || h.admitted).length && <p className="glassbox-empty">Nothing in the graph matches “{query}”. Absence is not a result: try a module or parameter name.</p>}
      </div>
      {loadingNode ? <p role="status">Opening node…</p> : node ? <NodePage result={node} candidates={candidates} /> : <p className="glassbox-empty">Choose a graph node.</p>}
    </div>}
  </section>;
}
export function NodePage({ result, candidates = false }: { result: NodeResult; candidates?: boolean }) {
  const { node, excerpt, stale } = result, status = statusOf(node), groups = visibleGroups(result.groups, candidates);
  return <article className="glassbox-page" aria-label="Graph node">
    <div className="glassbox-head"><h2>{status && <StatusMark status={status} />} {node.name}</h2>{status && <span>{STATUS_WORDS[status]}</span>}<span>{node.admission}</span><span className="glassbox-src">{node.id}</span><span className="glassbox-src">{node.file_path}, lines {node.lines[0]} to {node.lines[1]}, hash {node.source_hash}</span></div>
    <p className="glassbox-summary">{node.summary}</p>
    <Neighbourhood result={{ ...result, groups }} candidates={candidates} />
    <div className="glassbox-groups">{groups.map((group) => <div className="glassbox-group glassbox-well" key={`${group.type}:${group.direction}`}><h3>{group.type} ({group.direction}) <span>{group.edges.length}</span></h3><div className="glassbox-chips">{group.edges.map(({ edge, node: other }, i) => <span className={`glassbox-edge-chip${edge.admission === "candidate" ? " candidate" : ""}`} key={`${other.id}:${i}`} title={`${edge.admission}, confidence ${edge.confidence}, ${edge.origin}`}>
      <FactChip id={other.id} name={other.name} status={statusOf(other)} hideType />{edge.admission === "candidate" && <span className="glassbox-confidence">{edge.confidence}</span>}
    </span>)}</div></div>)}</div>
    {stale && <p role="alert">Stale evidence: the source hash, lines or quote no longer match.</p>}
    {excerpt !== undefined && <details className="glassbox-evidence"><summary>Verified excerpt, lines {node.lines[0]} to {node.lines[1]}</summary><pre>{excerpt}</pre></details>}
  </article>;
}
export function Neighbourhood({ result, candidates }: { result: NodeResult; candidates: boolean }) {
  const placed = neighbourLayout(result.groups), types = [...new Set(placed.map((p) => p.type))];
  const dot = (node: NodeResult["node"], x: number, y: number, radius: number, center = false) => <g className={`glassbox-dot${center ? " center" : ""}`} tabIndex={0} role="button" data-sag-id={`c:glassbox.open:${node.id}`} aria-label={node.name} onClick={() => openGlassbox(node.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openGlassbox(node.id); } }}>
    <title>{node.name}</title><circle cx={x} cy={y} r={radius} fill={NODE_COLOUR[node.type] ?? "var(--etched)"} /><text x={x + (x < 340 ? -radius - 6 : x > 420 ? radius + 6 : 0)} y={Math.abs(x - 380) > 40 ? y + 4 : y + radius + 13} textAnchor={x < 340 ? "end" : x > 420 ? "start" : "middle"}>{node.name.replace(/^Comp /, "").length > 18 ? node.name.replace(/^Comp /, "").slice(0, 17) + "…" : node.name.replace(/^Comp /, "")}</text>
  </g>;
  return <div className="glassbox-hood glassbox-well"><svg viewBox="0 0 760 330" role="img" aria-label={`Neighbours of ${result.node.name}`}><ellipse className="glassbox-ring" cx="380" cy="157" rx="250" ry="120" />
    {placed.map((p, i) => <path key={`edge:${i}`} className={`glassbox-edge${p.edge.admission === "candidate" ? " candidate" : ""}`} stroke={EDGE_COLOUR[p.type] ?? "var(--etched)"} d={`M380 157 Q ${(380 + p.x) / 2} ${(157 + p.y) / 2 - 18} ${p.x} ${p.y}`} />)}
    {placed.map((p, i) => <g key={`node:${i}`} className={p.edge.admission === "candidate" ? "glassbox-candidate-dot" : ""}>{dot(p.node, p.x, p.y, 6)}</g>)}{dot(result.node, 380, 157, 11, true)}
  </svg><div className="glassbox-legend">{types.map((type) => <span key={type}><i style={{ borderColor: EDGE_COLOUR[type] ?? "var(--etched)" }} />{type}</span>)}{candidates && <span><i className="candidate" />candidate</span>}</div></div>;
}
export function IntegrityView({ result }: { result: IntegrityResult }) {
  const issues = orderedIssues(result.issues);
  return <div className="glassbox-integrity" aria-label="Integrity report">
    {!issues.some((i) => i.severity === "error") && <div className="glassbox-integrity-row glassbox-well"><strong>Passes</strong><span>Errors</span><span>None.</span></div>}
    {issues.map((issue, i) => <div className="glassbox-integrity-row glassbox-well" key={i}><strong className={issue.severity}>{issue.severity === "error" ? "Error" : "Warning"}</strong><span>{issue.check}</span><div>{/^[a-z][a-z0-9_]*::/.test(issue.subject) && issue.subject.length <= 240 ? <FactChip id={issue.subject} name={issue.subject} hideType /> : <span>{issue.subject}</span>}<p>{issue.message}</p></div></div>)}
    {!issues.length && <p>All integrity checks pass.</p>}
  </div>;
}
registerBody("glassbox", GlassboxWindow);
