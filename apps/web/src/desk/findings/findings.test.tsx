import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMMANDS, WINDOWS } from "../registry.ts";
import { AGENT_SAFE_WINDOWS } from "../sag/windows.ts";
import { bodyFor } from "../bodies.ts";
import "../windows/index.ts";
import { FindingsView } from "./FindingsWindow.tsx";
import { findingsKey, nameOf, splitQuote, useFindings, type FindingRow } from "./model.ts";

const row = (id: string, admission: FindingRow["admission"], over: Partial<FindingRow> = {}): FindingRow => ({
  id, section: "71", claim: `Claim of ${id}`, status: "DIRECTIONAL", verified_here: false,
  evidence: { source: "LABS.md#71", lines: [3, 3], quote: "cited words" }, about: ["module::acid", "param::acid#cutoff"], admission,
  excerpt: [[2, "before"], [3, "the cited words here"], [4, "after"]], stale: false, ...over,
});
const rows = [row("a", "candidate"), row("b", "candidate", { stale: true }), row("c", "admitted"), row("d", "rejected")];
const initial = useFindings.getState();
const html = () => renderToStaticMarkup(<FindingsView s={useFindings.getState()} />);
beforeEach(() => useFindings.setState({ ...initial, rows, writable: true, reason: undefined, tab: "candidate", current: "a" }, true));
afterEach(() => { useFindings.setState(initial, true); vi.unstubAllGlobals(); });

describe("Findings window", () => {
  it("is a registered single window in the Windows menu, open to the agent to read", () => {
    expect(WINDOWS.find((w) => w.type === "findings")).toMatchObject({ title: "Findings", multi: false, status: "built" });
    expect(COMMANDS).toContainEqual({ id: "window.findings", label: "Findings", menu: "Windows" });
    expect(AGENT_SAFE_WINDOWS.has("findings")).toBe(true);
    expect(bodyFor("findings")).toBeDefined();
  });
  it("shows the three tabs with counts, the status segment, the latch, the about chips and the actions", () => {
    const out = html();
    for (const text of ["To review", "Admitted", "Rejected", "Checked here", "About", "Admit", "Keep as candidate", "Reject", "Established", "Not established", "Convention", "Claim of a", "acid cutoff"]) expect(out).toContain(text);
    expect(out).toMatch(/To review <span>2<\/span>/); expect(out).toMatch(/Admitted <span>1<\/span>/); expect(out).toMatch(/Rejected <span>1<\/span>/);
    expect(out).toContain("<mark>cited words</mark>"); expect(out).toContain('class="cited"');
    expect(out).not.toContain("<select"); expect(out).not.toContain("·"); expect(out).not.toContain("Stale:");
  });
  it("marks a stale excerpt and disables Admit for it", () => {
    useFindings.setState({ current: "b" });
    const out = html();
    expect(out).toContain("Stale: the cited lines no longer match the source");
    expect(out).toMatch(/<button type="button" class="key" disabled="">Admit/);
  });
  it("shows Send back to review on the Admitted tab", () => {
    useFindings.setState({ tab: "admitted", current: "c" });
    const out = html();
    expect(out).toContain("Send back to review"); expect(out).toContain("Admitted: the Copilot can cite it"); expect(out).not.toContain("Keep as candidate");
  });
  it("disables the actions and shows the reason when the write route is off", () => {
    useFindings.setState({ writable: false, reason: "Review writes are off. Start with STUDIO_DEV_BRIDGE=1." });
    const out = html();
    expect(out).toContain("Review writes are off"); expect(out).toMatch(/<button type="button" class="key" disabled="">Admit/); expect(out).toMatch(/class="key danger" disabled=""/);
  });
  it("moves with J and K and writes with A and R only in To review", async () => {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { admission: FindingRow["admission"] }; calls.push({ url, body });
      return new Response(JSON.stringify({ finding: { ...rows.find((r) => url.endsWith(`/${r.id}`))!, admission: body.admission }, regenerate: "UPDATE_SURFACE_GRAPH=1" }));
    }));
    expect(findingsKey("j")).toBe(true); expect(useFindings.getState().current).toBe("b");
    expect(findingsKey("K")).toBe(true); expect(useFindings.getState().current).toBe("a");
    expect(findingsKey("x")).toBe(false);
    findingsKey("a"); await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: "/api/surface/findings/a", body: { admission: "admitted" } });
    await vi.waitFor(() => expect(useFindings.getState().current).toBe("b"));
    expect(useFindings.getState().notice).toContain("UPDATE_SURFACE_GRAPH=1");
    findingsKey("a"); expect(calls).toHaveLength(1);
    findingsKey("r"); await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toEqual({ url: "/api/surface/findings/b", body: { admission: "rejected" } });
    useFindings.setState({ tab: "admitted", current: "c" }); findingsKey("a"); findingsKey("r"); expect(calls).toHaveLength(2);
  });
  it("writes nothing when the route is off", () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    useFindings.setState({ writable: false }); findingsKey("a"); findingsKey("r");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("splits the quote and names ids for a person", () => {
    expect(splitQuote("a cited words b", "cited words")).toEqual(["a ", "cited words", " b"]);
    expect(splitQuote("nothing", "cited")).toBeUndefined();
    expect(nameOf("port::comp/key")).toBe("comp key");
  });
});
