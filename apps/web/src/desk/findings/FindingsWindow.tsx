// The Findings window (SG-UI-b, design: docs/design/glassbox/findings.html). The coordinator admits SG1's drafts against their
// LABS lines; only admitted findings reach the Copilot. A claim is never edited here: a wrong one is rejected and redrafted.
import { useEffect } from "react";
import type { WindowBodyProps } from "../bodies.ts";
import { FactChip, StatusMark, aboutChips, openGlassbox } from "./parts.tsx";
import { STATUSES, STATUS_WORDS, TABS, countOf, findingsKey, rowsOf, sectionLabel, splitQuote, useFindings, type FindingRow, type FindingsState } from "./model.ts";
import "./findings.css";

const EMPTY: Record<string, string> = { candidate: "Every draft has been reviewed. The user reads the Admitted list next.", admitted: "None yet.", rejected: "None yet." };

export function FindingsBody({ window }: WindowBodyProps) { return window.minimised ? null : <FindingsWindow />; }

export function FindingsWindow({ autoload = true }: { autoload?: boolean }) {
  const s = useFindings();
  useEffect(() => { if (autoload) void useFindings.getState().load(); }, [autoload]);
  return <FindingsView s={s} />;
}

/** The window drawn from a snapshot of the store (so a server render can show any state). */
export function FindingsView({ s }: { s: FindingsState }) {
  const shown = rowsOf(s.rows, s.tab), row = s.rows.find((r) => r.id === s.current && r.admission === s.tab);
    const keys = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).matches("input, textarea")) return;
    if (findingsKey(e.key)) e.preventDefault();
  };
  return <section className="desk-findings" aria-label="Findings" tabIndex={-1} onKeyDown={keys}>
    <div className="desk-findings-tools">
      <div className="desk-findings-seg" role="group" aria-label="Show">
        {TABS.map(({ tab, label }) => <button key={tab} type="button" aria-pressed={s.tab === tab} onClick={() => s.setTab(tab)}>{label} <span>{countOf(s.rows, tab)}</span></button>)}
      </div>
      <span className="desk-findings-dim">Only admitted findings reach the Copilot. J and K move, A admits, R rejects.</span>
    </div>
    {!s.writable && !s.loading && s.rows.length > 0 && <p className="desk-findings-note" role="status">{s.reason}</p>}
    {s.error && <p className="desk-findings-note" data-tone="fault" role="alert">{s.error}</p>}
    {s.notice && <p className="desk-findings-note" role="status">Saved. {s.notice}</p>}
    {s.loading && s.rows.length === 0 ? <p className="desk-findings-done" role="status">Reading the findings…</p> :
      <div className="desk-findings-split">
        <div className="desk-findings-list" aria-label="Findings">
          {shown.map((f) => <button key={f.id} type="button" className="desk-findings-row" aria-current={f.id === row?.id} onClick={() => s.select(f.id)}>
            <StatusMark status={f.status} /><span className="claim">{f.claim}</span><span className="sec">{sectionLabel(f.section)}</span>
          </button>)}
          {shown.length === 0 && <div className="desk-findings-done">{EMPTY[s.tab]}</div>}
        </div>
        <div className="desk-findings-detail">{row && <Detail row={row} s={s} />}</div>
      </div>}
  </section>;
}

function Detail({ row, s }: { row: FindingRow; s: FindingsState }) {
  const off = !s.writable || s.busy;
  const [from, to] = row.evidence.lines;
  const act = (admission: "admitted" | "candidate" | "rejected") => void s.write({ admission });
  return <>
    <p className="claim-big">{row.claim}</p>
    <div className="desk-findings-meta">
      <span className="label">Status</span>
      <div className="desk-findings-seg" role="radiogroup" aria-label="Status">
        {STATUSES.map((st) => <button key={st} type="button" role="radio" aria-checked={st === row.status} disabled={off} onClick={() => void s.write({ admission: row.admission as "admitted", status: st })}><StatusMark status={st} /> {STATUS_WORDS[st]}</button>)}
      </div>
      <span className="label">Checked here</span>
      <button type="button" className="desk-findings-latch" role="switch" aria-checked={row.verified_here} disabled={off} onClick={() => void s.write({ admission: row.admission as "admitted", verified_here: !row.verified_here })}>
        <span className="box" aria-hidden="true" /><span>{row.verified_here ? "Verified in this repo by a test or the code" : "Read from LABS, not re-run"}</span>
      </button>
      <span className="label">About</span>
      <div className="desk-findings-chips">{aboutChips(row.about).map((c) => <FactChip key={c.id} id={c.id} name={c.name} onOpen={openGlassbox} />)}</div>
    </div>
    <div className="desk-findings-evhead"><span>Evidence</span><span>{row.evidence.source}, line {from}{to !== from ? ` to ${to}` : ""}</span>
      {row.stale && <span className="stale" role="alert"><StatusMark status="REFUTED" /> Stale: the cited lines no longer match the source</span>}</div>
    <div className="desk-findings-excerpt" aria-label="Excerpt">
      {row.excerpt.length === 0 && <div><span className="ln" /><span>Source not readable here.</span></div>}
      {row.excerpt.map(([n, text]) => {
        const cited = n >= from && n <= to, parts = cited ? splitQuote(text, row.evidence.quote) : undefined;
        return <div key={n} className={cited ? "cited" : undefined}><span className="ln">{n}</span><span>{parts ? <>{parts[0]}<mark>{parts[1]}</mark>{parts[2]}</> : text || " "}</span></div>;
      })}
    </div>
    <div className="desk-findings-actions">
      {row.admission === "candidate" ? <>
        <button type="button" className="key" disabled={off || row.stale} onClick={() => act("admitted")}>Admit<kbd>A</kbd></button>
        <button type="button" className="key quiet" onClick={() => s.move(1)}>Keep as candidate<kbd>J</kbd></button>
        <button type="button" className="key danger" disabled={off} onClick={() => act("rejected")}>Reject<kbd>R</kbd></button>
      </> : <>
        <span className={`state ${row.admission}`}>{row.admission === "admitted" ? "Admitted: the Copilot can cite it" : "Rejected: kept for the record, never packed"}</span>
        <button type="button" className="key quiet" disabled={off} onClick={() => act("candidate")}>Send back to review</button>
      </>}
      {!s.writable && <span className="desk-findings-dim">{s.reason}</span>}
      {s.writable && row.stale && row.admission === "candidate" && <span className="desk-findings-dim">A stale finding cannot be admitted. Reject it and redraft.</span>}
    </div>
  </>;
}
