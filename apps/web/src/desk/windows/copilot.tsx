import { useEffect, useState, type KeyboardEvent } from "react";
import type { Command, Song } from "@creation-studio/synth";
import type { CopilotReceipt } from "@creation-studio/synth/node";
import { registerBody } from "../bodies.ts";
import { useSynth } from "../../pages/Synth/store.ts";
import { useLocalHealth, type Health } from "../copilot/localModel.ts";
import { FactChip, openGlassbox, type FindingStatus } from "../copilot/parts.tsx";
import { applyPreview, askClarifyCandidate, describeProposal, discardPreview, isClarify, isNoop, isProposal, isWithheld, priceKey, priceLabel, proposeCurrent, refreshPrice, setProvider, workspaceCopilotContext, useCopilot, type CopilotOutcome, type Provider } from "../copilot/model.ts";
import { ThisTrack } from "../ThisTrack.tsx";
import "../copilot/copilot.css";

const PARTS = [
  ["rules", "Copilot rules", "var(--etched)"], ["song", "Song summary", "var(--cable-song)"], ["modules", "Modules", "var(--pulse)"],
  ["findings", "Findings", "var(--paper)"], ["ops", "Command shapes", "var(--cable-modulator)"], ["request", "Request", "var(--cable-note)"],
] as const;
type Part = typeof PARTS[number][0];
type FindingFact = { id: string; section: string | number; status: FindingStatus; evidence: { source: string } };
type ProposalOutcome = CopilotOutcome & { commands: Command[]; explanation: string; cites: Record<number, string[]>; receipt: CopilotReceipt };
type ClarifyOutcome = CopilotOutcome & { problem: string; kind: "clarify"; candidates: CopilotReceipt["hits"] };
type NoopOutcome = CopilotOutcome & { problem: string; kind: "noop"; code: "already_done" | "unsupported" | "out_of_scope" | "insufficient_evidence" };
type WithheldOutcome = CopilotOutcome & { problem: string; kind: "withheld"; proposal: { commands: Command[]; explanation: string }; cites: Record<number, string[]>; unresolved: string[]; unpacked?: string[]; findings?: string[] };

export const promptLimit = (provider: Provider) => provider === "cloud" ? 32_000 : 7_900;
export const receiptTotal = (receipt: Pick<CopilotReceipt, "parts">) => Object.values(receipt.parts).reduce((sum, part) => sum + part, 0);
export const clarifiedLabel = (candidate: { name: string }) => candidate.name;
const number = (value: number) => Math.round(value).toLocaleString("en-US");
const typeOf = (id: string) => id.split("::")[0] ?? "";
const partFor = (id: string): Part | undefined => ({ module: "modules", param: "modules", port: "modules", finding: "findings", op: "ops" } as Record<string, Part | undefined>)[typeOf(id)];
const simpleName = (id: string) => (id.split("::")[1] ?? id).replaceAll("#", " ").replaceAll("/", " ");
const isLabsFinding = (finding: FindingFact | undefined) => finding?.evidence.source.split("#")[0] === "LABS.md";
export const findingLabel = (id: string, finding: FindingFact | undefined, fallback?: string) => isLabsFinding(finding) ? `LABS §${finding!.section}` : fallback ?? simpleName(id);
const noopCode = (code: NoopOutcome["code"]) => ({
  already_done: "Already done", unsupported: "Not supported", out_of_scope: "Outside Copilot’s scope", insufficient_evidence: "Not enough evidence",
})[code];
const candidateReason = (candidate: CopilotReceipt["hits"][number]) => candidate.signals.exact ? "named in the request" : candidate.signals.text ? "text match" : candidate.signals.graph ? "one hop from a match" : candidate.signals.context ? "open on the desk" : "candidate";

export function CopilotWindow() {
  const health = useLocalHealth(), state = useCopilot(), song = useSynth((s) => s.song);
  const saved = useSynth((s) => s.savedRevision === s.song.revision && s.pending.length === 0);
  return <CopilotContent health={health} state={state} song={song} saved={saved} />;
}

export function CopilotContent({ health, state, song, saved }: { health: Health; state: ReturnType<typeof useCopilot.getState>; song: Song; saved: boolean }) {
  const cloud = state.provider === "cloud", outcome = state.outcome;
  const [facts, setFacts] = useState<FindingFact[]>([]);
  const [lit, setLit] = useState<Part>();
  const findingIds = outcome ? [
    ...(outcome.receipt?.hits.filter((hit) => hit.type === "finding").map((hit) => hit.id) ?? []),
    ...(isWithheld(outcome) ? outcome.findings ?? [] : []),
  ].filter((id, index, all) => all.indexOf(id) === index).sort().join(",") : "";
  useEffect(() => {
    if (!findingIds) return;
    let live = true;
    void fetch("/api/surface/findings").then((response) => response.ok ? response.json() as Promise<{ findings?: FindingFact[] }> : undefined)
      .then((body) => { if (live && body?.findings) setFacts(body.findings); }).catch(() => undefined);
    return () => { live = false; };
  }, [findingIds]);
  const finding = (id: string) => facts.find((item) => `finding::${item.id}` === id);
  const stale = state.preview && (state.preview.songId !== song.id || state.preview.baseRevision !== song.revision);
  const priceNow = state.price?.key === priceKey(song.id, song.revision, state.request) ? state.price : undefined;
  const askLabel = cloud ? `Ask, ${priceLabel(priceNow)}` : "Ask";
  useEffect(() => {
    if (!cloud || !state.request.trim() || !saved || state.busy) return;
    const timer = setTimeout(() => void refreshPrice(workspaceCopilotContext()), 400);
    return () => clearTimeout(timer);
  }, [cloud, state.request, song.id, song.revision, saved, state.busy]);
  const askDisabled = state.busy || (!cloud && health.state !== "on") || !saved || !state.request.trim();
  const onProviderKey = (event: KeyboardEvent<HTMLButtonElement>, provider: Provider) => {
    if (!event.key.startsWith("Arrow")) return;
    event.preventDefault();
    setProvider(provider === "local" ? "cloud" : "local");
  };
  return <section className="desk-copilot" aria-label="Copilot">
    <ThisTrack note="Asks are grounded on it first." />
    <form className="desk-copilot-ask" onSubmit={(event) => { event.preventDefault(); void proposeCurrent(workspaceCopilotContext()); }}>
      <label className="desk-sr" htmlFor="copilot-request">What should change</label>
      <input id="copilot-request" maxLength={1200} autoComplete="off" placeholder="Put a phaser on the acid and sidechain the pad from the kick" value={state.request} disabled={state.busy} onChange={(event) => useCopilot.setState({ request: event.target.value })} />
      <button className="key" type="submit" disabled={askDisabled}>{state.busy ? "Asking…" : askLabel}</button>
    </form>
    <div className="desk-copilot-meta">
      <div className="desk-copilot-provider" role="radiogroup" aria-label="Model">
        <button type="button" role="radio" aria-checked={!cloud} onKeyDown={(event) => onProviderKey(event, "local")} onClick={() => setProvider("local")}>Local Qwen, free</button>
        <button type="button" role="radio" aria-checked={cloud} onKeyDown={(event) => onProviderKey(event, "cloud")} onClick={() => setProvider("cloud")}>Claude Haiku 5.5, about $0.001 an ask</button>
      </div>
      {cloud ? <span role="status">The cloud ask is recorded in Costs.</span> : <span role="status">Local model: {health.state}{health.reason ? `. ${health.reason}` : ""}</span>}
      {!saved && <span role="status">Wait for the song to save before asking.</span>}
    </div>
    {!cloud && health.state === "off" && <details className="desk-copilot-start"><summary>How to start the local model</summary><code>{health.start}</code></details>}
    {outcome?.receipt && <Grounding receipt={outcome.receipt} finding={finding} lit={lit} setLit={setLit} />}
    {state.problem && <p className="desk-copilot-problem" role="alert">{state.problem}</p>}
    {outcome && <Outcome outcome={outcome} song={song} stale={Boolean(stale)} finding={finding} lit={lit} setLit={setLit} />}
    {outcome?.receipt && <Receipt receipt={outcome.receipt} provider={state.provider} finding={finding} lit={lit} setLit={setLit} />}
  </section>;
}

function Grounding({ receipt, finding, lit, setLit }: { receipt: CopilotReceipt; finding(id: string): FindingFact | undefined; lit?: Part; setLit(part: Part | undefined): void }) {
  const packed = new Set(receipt.packedIds), hits = receipt.hits.filter((hit) => packed.has(hit.id));
  return <div className="desk-copilot-ground"><span className="desk-copilot-label">Grounded on</span><div className="desk-copilot-chips">
    {hits.length ? hits.map((hit) => <Chip key={hit.id} id={hit.id} name={findingLabel(hit.id, finding(hit.id), hit.name)} status={finding(hit.id)?.status} lit={lit} setLit={setLit} />) : <span className="desk-copilot-dim">No packed facts.</span>}
  </div></div>;
}

function Outcome({ outcome, song, stale, finding, lit, setLit }: { outcome: CopilotOutcome; song: Song; stale: boolean; finding(id: string): FindingFact | undefined; lit?: Part; setLit(part: Part | undefined): void }) {
  if (isProposal(outcome)) return <Proposal outcome={outcome as ProposalOutcome} song={song} stale={stale} finding={finding} lit={lit} setLit={setLit} />;
  if (isClarify(outcome)) return <Clarify outcome={outcome as ClarifyOutcome} />;
  if (isNoop(outcome)) return <Noop outcome={outcome as NoopOutcome} finding={finding} />;
  if (isWithheld(outcome)) return <Withheld outcome={outcome as WithheldOutcome} song={song} finding={finding} lit={lit} setLit={setLit} />;
  if ("problem" in outcome) return <div className="desk-copilot-outcome" aria-live="polite"><h2>Could not propose a change</h2><div className="desk-copilot-reason">{outcome.problem}</div><div className="desk-copilot-actions"><AskAgain /><button type="button" className="key quiet" onClick={discardPreview}>Discard</button></div></div>;
  return null;
}

function Proposal({ outcome, song, stale, finding, lit, setLit }: { outcome: ProposalOutcome; song: Song; stale: boolean; finding(id: string): FindingFact | undefined; lit?: Part; setLit(part: Part | undefined): void }) {
  const lines = describeProposal(song, outcome.commands);
  return <div className="desk-copilot-outcome" aria-label="Proposal" aria-live="polite"><h2>{outcome.commands.length} {outcome.commands.length === 1 ? "change" : "changes"} proposed <span className="desk-copilot-dim">one undo step</span></h2>
    <Steps commands={outcome.commands} lines={lines} cites={outcome.cites} receipt={outcome.receipt} finding={finding} lit={lit} setLit={setLit} />
    {stale && <p className="desk-copilot-problem" role="alert">The song changed. Discard this proposal and ask again.</p>}
    <div className="desk-copilot-actions"><button type="button" className="key" disabled={stale} onClick={() => applyPreview()}>Apply {outcome.commands.length} {outcome.commands.length === 1 ? "change" : "changes"}</button><button type="button" className="key quiet" onClick={discardPreview}>Discard</button><span className="desk-copilot-dim">Every cite resolves and was in the prompt.</span></div>
  </div>;
}

/** Asking again repeats the same wording; on the cloud model its key says the price. */
function AskAgain() {
  const cloud = useCopilot((s) => s.provider === "cloud"), price = useCopilot((s) => s.price), request = useCopilot((s) => s.request), song = useSynth((s) => s.song);
  const now = price?.key === priceKey(song.id, song.revision, request) ? price : undefined;
  return <button type="button" className="key" onClick={() => void proposeCurrent(workspaceCopilotContext())}>{cloud ? `Ask again, ${priceLabel(now)}` : "Ask again"}</button>;
}

function Clarify({ outcome }: { outcome: ClarifyOutcome }) {
  return <div className="desk-copilot-outcome" aria-live="polite"><h2>Which one do you mean?</h2><p className="desk-copilot-dim">{outcome.problem}</p><div className="desk-copilot-candidates">
    {outcome.candidates.map((candidate) => <button key={candidate.id} type="button" onClick={() => void askClarifyCandidate(outcome.request, candidate)}>
      <span className={`desk-copilot-candidate-chip ${typeOf(candidate.id)}`}>{clarifiedLabel(candidate)}</span><span>{candidate.name}</span><span className="why">{candidateReason(candidate)}</span>
    </button>)}
  </div><span className="desk-copilot-dim">Pick one to ask again with it named (on the cloud model it goes into the request and the Ask key shows the price), or reword the request.</span></div>;
}

function Noop({ outcome, finding }: { outcome: NoopOutcome; finding(id: string): FindingFact | undefined }) {
  const open = outcome.receipt?.hits.find((hit) => hit.type === "window" || hit.id.includes("::"));
  return <div className="desk-copilot-outcome" aria-live="polite"><h2>Nothing to change <span className="desk-copilot-dim">{noopCode(outcome.code)}</span></h2><div className="desk-copilot-reason calm">{outcome.problem}</div>
    <div className="desk-copilot-actions">{open && <button type="button" className="key quiet" onClick={() => openGlassbox(open.id)}>Open {findingLabel(open.id, finding(open.id), open.name)}</button>}<button type="button" className="key quiet" onClick={discardPreview}>Discard</button></div>
  </div>;
}

function Withheld({ outcome, song, finding, lit, setLit }: { outcome: WithheldOutcome; song: Song; finding(id: string): FindingFact | undefined; lit?: Part; setLit(part: Part | undefined): void }) {
  const missing = new Set([...outcome.unresolved, ...(outcome.unpacked ?? [])]);
  return <div className="desk-copilot-outcome" aria-live="polite"><h2>Proposal withheld</h2>
    <Steps commands={outcome.proposal.commands} lines={describeProposal(song, outcome.proposal.commands)} cites={outcome.cites} receipt={outcome.receipt} missing={missing} finding={finding} withheld lit={lit} setLit={setLit} />
    <div className="desk-copilot-reason">{outcome.problem}{outcome.findings?.map((id) => <Chip key={id} id={id} name={findingLabel(id, finding(id))} status={finding(id)?.status} lit={lit} setLit={setLit} />)}</div>
    <div className="desk-copilot-actions"><AskAgain /><button type="button" className="key quiet" onClick={discardPreview}>Discard</button><span className="desk-copilot-dim">Nothing was applied.</span></div>
  </div>;
}

function Steps({ commands, lines, cites, receipt, missing = new Set<string>(), finding, withheld = false, lit, setLit }: { commands: readonly Command[]; lines: string[]; cites: Record<number, string[]>; receipt?: CopilotReceipt; missing?: ReadonlySet<string>; finding(id: string): FindingFact | undefined; withheld?: boolean; lit?: Part; setLit(part: Part | undefined): void }) {
  return <ol className="desk-copilot-steps">{commands.map((command, index) => <li key={index} className={withheld ? "withheld" : undefined}><span className="n">{index + 1}</span><span className="what">{lines[index]}</span><span className="op">{command.op}</span>
    {(cites[index] ?? []).length > 0 && <span className="desk-copilot-cites">{cites[index]!.map((id) => <Chip key={id} id={id} name={citeName(id, receipt, finding(id))} status={finding(id)?.status} missing={missing.has(id)} hideType lit={lit} setLit={setLit} />)}</span>}
  </li>)}</ol>;
}

function citeName(id: string, receipt: CopilotReceipt | undefined, finding: FindingFact | undefined) { return findingLabel(id, finding, receipt?.hits.find((hit) => hit.id === id)?.name); }
function Chip({ id, name, status, missing, hideType, lit, setLit }: { id: string; name: string; status?: FindingStatus; missing?: boolean; hideType?: boolean; lit?: Part; setLit(part: Part | undefined): void }) {
  const part = partFor(id);
  return <span className="desk-copilot-light" data-part={part} data-lit={part !== undefined && lit === part} onMouseEnter={() => { if (part) setLit(part); }} onMouseLeave={() => setLit(undefined)}><FactChip id={id} name={name} status={status} missing={missing} hideType={hideType} onOpen={openGlassbox} /></span>;
}

function Receipt({ receipt, provider, finding, lit, setLit }: { receipt: CopilotReceipt; provider: Provider; finding(id: string): FindingFact | undefined; lit?: Part; setLit(part: Part | undefined): void }) {
  const limit = receipt.budget ?? promptLimit(provider), total = receiptTotal(receipt), packed = new Set(receipt.packedIds), dropped = new Set(receipt.dropped);
  return <details className="desk-copilot-receipt"><summary><span>Receipt</span><span>{receipt.hits.length} facts retrieved, {number(total)} of {number(limit)} tokens</span></summary><div className="desk-copilot-receipt-body">
    <div className="desk-copilot-tape-wrap"><div className="desk-copilot-tape" aria-label={`Prompt budget: ${number(total)} of ${number(limit)} tokens`}>
      {PARTS.map(([part, label, colour]) => receipt.parts[part] > 0 && <span key={part} data-part={part} className={lit === part ? "is-lit" : undefined} style={{ width: `${Math.min(100, receipt.parts[part] / limit * 100)}%`, background: colour }} title={`${label}: ${number(receipt.parts[part])} tokens`} onMouseEnter={() => setLit(part)} onMouseLeave={() => setLit(undefined)} />)}
    </div><div className="desk-copilot-tape-key">{PARTS.map(([part, label, colour]) => receipt.parts[part] > 0 && <span key={part} data-part={part} className={lit === part ? "is-lit" : undefined} onMouseEnter={() => setLit(part)} onMouseLeave={() => setLit(undefined)}><i style={{ background: colour }} />{label} {number(receipt.parts[part])}</span>)}<span>Room for the answer {number(Math.max(0, limit - total))}</span></div></div>
    <table className="desk-copilot-retrieved"><thead><tr><th>Retrieved</th><th>Exact</th><th>Text</th><th>Graph</th><th>Context</th><th className="num">Rank</th><th>Packed</th></tr></thead><tbody>
      {receipt.hits.map((hit) => <tr key={hit.id} className={lit === partFor(hit.id) ? "is-lit" : undefined}><td><Chip id={hit.id} name={findingLabel(hit.id, finding(hit.id), hit.name)} status={finding(hit.id)?.status} lit={lit} setLit={setLit} /></td><Signal value={hit.signals.exact} /><Signal value={hit.signals.text} /><Signal value={hit.signals.graph} /><Signal value={hit.signals.context ?? 0} /><td className="num">{hit.rank.toFixed(3)}</td><td>{packed.has(hit.id) ? "Packed" : dropped.has(hit.id) ? <span className="no">Over budget</span> : <span className="no">Not packed</span>}</td></tr>)}
    </tbody></table>
  </div></details>;
}
function Signal({ value }: { value: number }) { return <td>{value ? "✓" : <span className="no">–</span>}</td>; }

registerBody("copilot", CopilotWindow);
