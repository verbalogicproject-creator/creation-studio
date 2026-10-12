import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Node, Issue } from "@creation-studio/glassbox";
import { GlassboxContent, NodePage, IntegrityView } from "../windows/glassbox.tsx";
import { neighbourLayout, visibleGroups, type EdgeGroup } from "./model.ts";
import { workspaceStore, openGlassbox } from "../workspace.ts";
import { useGlassboxTarget } from "./selection.ts";
import { AGENT_SAFE_WINDOWS } from "../sag/windows.ts";
import { buildSurface } from "../sag/surface.ts";
import { knownIdentity } from "../sag/known.ts";
import { glassboxTargetOf } from "./ids.ts";

const node = (id: string, admission: Node["admission"] = "admitted"): Node => ({ id, name: id, qualname: id, type: id.split("::")[0], admission, file_path: "source.ts", lines: [2, 9], summary: "The summary", source_hash: "sha256:example", tags: [], extra: {} });
const root = node("module::comp");
const group = (type: string, direction: EdgeGroup["direction"], id: string, candidate = false): EdgeGroup => ({ type, direction, edges: [{ node: node(id), edge: { type, src: direction === "incoming" ? id : root.id, tgt: direction === "incoming" ? root.id : id, admission: candidate ? "candidate" : "admitted", confidence: candidate ? 0.6 : 1, origin: "declared", extra: {} } }] });
const groups = [group("has_param", "outgoing", "param::comp#mix"), group("about", "incoming", "finding::claim"), group("about", "incoming", "finding::guess", true)];
describe("Glassbox window render", () => {
  it("shows receipts, context and rank with the admitted default", () => {
    const html = renderToStaticMarkup(<GlassboxContent query="comp key" hits={[{ id: root.id, name: "Comp", type: "module", admitted: true, signals: { exact: 1, text: 2, graph: 3, context: 4 }, rank: 0.042 }, { id: "finding::guess", name: "Candidate guess", type: "finding", admitted: false, signals: { exact: 0, text: 1, graph: 0 }, rank: 0.001 }]} />);
    for (const receipt of ["exact", "text", "one hop", "context", "rank 0.042"]) expect(html).toContain(receipt);
    expect(html).toContain('aria-label="Edges shown"'); expect(html).toContain('aria-pressed="true">Admitted');
    expect(html).not.toContain("Candidate guess");
    expect(html).not.toContain("<select");
  });
  it("groups incoming/outgoing edges, and candidates appear only when requested", () => {
    const result = { node: root, groups };
    const admitted = renderToStaticMarkup(<NodePage result={result} />);
    expect(admitted).toContain("about (incoming)"); expect(admitted).toContain("has_param (outgoing)");
    expect(admitted).toContain("source.ts, lines 2 to 9, hash sha256:example"); expect(admitted).not.toContain("finding::guess");
    const all = renderToStaticMarkup(<NodePage result={result} candidates />);
    expect(all).toContain("finding::guess"); expect(all).toContain("glassbox-edge candidate"); expect(all).toContain('glassbox-confidence">0.6');
  });
  it("renders a status title and verified excerpt or a stale warning", () => {
    const finding = { ...node("finding::test"), extra: { status: "DIRECTIONAL" } };
    const html = renderToStaticMarkup(<NodePage result={{ node: finding, groups: [], excerpt: "Verified <source>" }} />);
    expect(html).toContain('aria-label="Directional"'); expect(html).toContain("Verified &lt;source&gt;");
    expect(renderToStaticMarkup(<NodePage result={{ node: finding, groups: [], stale: true }} />)).toContain("Stale evidence");
  });
  it("explains absence and puts errors before warnings in the integrity view", () => {
    expect(renderToStaticMarkup(<GlassboxContent query="unknown" />)).toContain("Absence is not a result");
    const issue = (severity: Issue["severity"], subject: string): Issue => ({ severity, subject, check: "test", message: subject, detail: {} });
    const html = renderToStaticMarkup(<IntegrityView result={{ ok: false, issues: [issue("warning", "warning-subject"), issue("error", "error-subject")] }} />);
    expect(html.indexOf("error-subject")).toBeLessThan(html.indexOf("warning-subject"));
  });
});
describe("pure layout and opening", () => {
  it("declares bounded Glassbox control identities without accepting arbitrary command prefixes", () => {
    const surface = buildSurface();
    expect(surface.windows.some((w) => w.id === "w:glassbox")).toBe(true);
    for (const id of [...surface.auxiliary.glassbox.controls, "c:glassbox.open:param::comp#mix"]) expect(knownIdentity(surface, id, [])).toBe(true);
    for (const id of ["c:glassbox.guess", "c:glassbox.open:invented::thing", "c:glassbox.open:module::", `c:glassbox.open:module::${"x".repeat(240)}`]) expect(knownIdentity(surface, id, [])).toBe(false);
    expect(glassboxTargetOf("c:glassbox.open:param::comp#mix")).toBe("param::comp#mix");
  });
  it("keeps edges on the approved ellipse with deterministic type arcs", () => {
    const placed = neighbourLayout(visibleGroups(groups, true));
    expect(placed).toHaveLength(3); expect(placed).toEqual(neighbourLayout(visibleGroups(groups, true)));
    for (const p of placed) expect(((p.x - 380) / 250) ** 2 + ((p.y - 157) / 120) ** 2).toBeCloseTo(1);
    expect(visibleGroups(groups).flatMap((g) => g.edges)).toHaveLength(2);
  });
  it("opens and restores one agent-safe window on an external chip target", () => {
    workspaceStore.getState().load({ version: 1, windows: [], layouts: [], cableMode: "focused", browserWidth: 252, snap: true });
    openGlassbox("param::comp#mix");
    const first = workspaceStore.getState().windows[0];
    expect(first.type).toBe("glassbox"); expect(AGENT_SAFE_WINDOWS.has("glassbox")).toBe(true);
    workspaceStore.getState().minimise(first.id); openGlassbox("port::comp/key");
    expect(workspaceStore.getState().windows).toHaveLength(1); expect(workspaceStore.getState().windows[0].minimised).toBe(false);
    expect(useGlassboxTarget.getState().nodeId).toBe("port::comp/key"); expect(workspaceStore.getState().focused).toBe(first.id);
    expect(() => openGlassbox("x".repeat(241))).toThrow();
    workspaceStore.getState().close(first.id);
  });
});
