// The findings review: the rows from GET /api/surface/findings, the tab, the cursor and the writes (POST, dev flag only).
import { create } from "zustand";

export type Status = "ESTABLISHED" | "DIRECTIONAL" | "NOT_ESTABLISHED" | "REFUTED" | "CONVENTION";
export const STATUSES: readonly Status[] = ["ESTABLISHED", "DIRECTIONAL", "NOT_ESTABLISHED", "REFUTED", "CONVENTION"];
export const STATUS_WORDS: Record<Status, string> = { ESTABLISHED: "Established", DIRECTIONAL: "Directional", NOT_ESTABLISHED: "Not established", REFUTED: "Refuted", CONVENTION: "Convention" };
export type Admission = "admitted" | "candidate" | "rejected" | "quarantined";
export type Tab = "candidate" | "admitted" | "rejected";
export const TABS: readonly { tab: Tab; label: string }[] = [{ tab: "candidate", label: "To review" }, { tab: "admitted", label: "Admitted" }, { tab: "rejected", label: "Rejected" }];

export type FindingRow = {
  id: string; section: string | number; claim: string; status: Status; verified_here: boolean;
  evidence: { source: string; lines: [number, number]; quote: string }; about: string[]; admission: Admission;
  excerpt: [number, string][]; stale: boolean; inGraph?: boolean;
};
export type Write = { admission: "admitted" | "candidate" | "rejected"; status?: Status; verified_here?: boolean };

export const rowsOf = (rows: readonly FindingRow[], tab: Tab) => rows.filter((r) => r.admission === tab);
export const countOf = (rows: readonly FindingRow[], tab: Tab) => rowsOf(rows, tab).length;
/** A name a person reads for a node id: `param::acid#cutoff` is "acid cutoff". */
export const nameOf = (id: string) => (id.split("::")[1] ?? id).replace("#", " ").replace("/", " ");
export const sectionLabel = (section: string | number) => (/^\d+$/.test(String(section)) ? `§${section}` : String(section));
/** The cited line split around the quote, so the quote can be marked. */
export function splitQuote(text: string, quote: string): [string, string, string] | undefined {
  const at = quote ? text.indexOf(quote) : -1;
  return at < 0 ? undefined : [text.slice(0, at), quote, text.slice(at + quote.length)];
}
/** Who is selected after the row at `index` leaves the tab: its neighbour below, else above, else none. */
export const afterLeaving = (rest: readonly FindingRow[], index: number) => (rest[index] ?? rest[index - 1] ?? rest[0])?.id;

export type FindingsState = {
  rows: FindingRow[]; writable: boolean; reason?: string; loading: boolean; error?: string; notice?: string;
  tab: Tab; current?: string; busy: boolean;
  load(): Promise<void>; setTab(tab: Tab): void; select(id: string): void; move(by: number): void; write(change: Write): Promise<boolean>;
};
const problem = async (res: Response, fallback: string) => ((await res.json().catch(() => undefined)) as { error?: string } | undefined)?.error ?? fallback;

export const useFindings = create<FindingsState>((set, get) => ({
  rows: [], writable: false, loading: false, tab: "candidate", busy: false,
  async load() {
    set({ loading: true, error: undefined });
    try {
      const res = await fetch("/api/surface/findings");
      if (!res.ok) throw new Error(await problem(res, `Findings could not be read (${res.status}).`));
      const body = await res.json() as { writable: boolean; reason?: string; findings: FindingRow[] };
      const { tab, current } = get(), shown = rowsOf(body.findings, tab);
      set({ rows: body.findings, writable: body.writable, reason: body.reason, loading: false, current: shown.some((r) => r.id === current) ? current : shown[0]?.id });
    } catch (error) { set({ loading: false, error: error instanceof Error ? error.message : "Findings could not be read." }); }
  },
  setTab(tab) { set({ tab, current: rowsOf(get().rows, tab)[0]?.id }); },
  select(id) { set({ current: id }); },
  move(by) {
    const { rows, tab, current } = get(), shown = rowsOf(rows, tab), at = shown.findIndex((r) => r.id === current);
    const next = shown[Math.min(shown.length - 1, Math.max(0, at + by))];
    if (next) set({ current: next.id });
  },
  async write(change) {
    const { rows, tab, current, writable, busy } = get(), row = rows.find((r) => r.id === current);
    if (!row || !writable || busy) return false;
    set({ busy: true, error: undefined });
    try {
      const res = await fetch(`/api/surface/findings/${encodeURIComponent(row.id)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(change) });
      if (!res.ok) throw new Error(await problem(res, `The change was not saved (${res.status}).`));
      const body = await res.json() as { finding: FindingRow; regenerate?: string };
      const index = rowsOf(rows, tab).findIndex((r) => r.id === row.id);
      const updated = rows.map((r) => (r.id === row.id ? body.finding : r)), rest = rowsOf(updated, tab);
      set({ rows: updated, busy: false, notice: body.regenerate, current: rest.some((r) => r.id === row.id) ? row.id : afterLeaving(rest, index) });
      return true;
    } catch (error) { set({ busy: false, error: error instanceof Error ? error.message : "The change was not saved." }); return false; }
  },
}));

/** The window's keys: J and K move; A admits and R rejects in the To review tab. True when the key was used. */
export function findingsKey(key: string): boolean {
  const s = useFindings.getState(), row = s.rows.find((r) => r.id === s.current && r.admission === s.tab);
  const k = key.toLowerCase(), review = s.tab === "candidate", free = s.writable && !s.busy && row !== undefined;
  if (k === "j") s.move(1);
  else if (k === "k") s.move(-1);
  else if (k === "a" && review && free && !row.stale) void s.write({ admission: "admitted" });
  else if (k === "r" && review && free) void s.write({ admission: "rejected" });
  else return false;
  return true;
}
