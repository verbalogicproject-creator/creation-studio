import type { Song } from "@creation-studio/synth";
import { registerBody } from "../bodies.ts";
import { useSynth } from "../../pages/Synth/store.ts";
import { useLocalHealth, type Health } from "../copilot/localModel.ts";
import { applyPreview, describeProposal, discardPreview, proposeCurrent, setProvider, workspaceCopilotContext, useCopilot } from "../copilot/model.ts";
import "../copilot/copilot.css";

export function CopilotWindow() {
  const health = useLocalHealth(), state = useCopilot(), song = useSynth((s) => s.song);
  const saved = useSynth((s) => s.savedRevision === s.song.revision && s.pending.length === 0);
  return <CopilotContent health={health} state={state} song={song} saved={saved} />;
}

export function CopilotContent({ health, state, song, saved }: { health: Health; state: ReturnType<typeof useCopilot.getState>; song: Song; saved: boolean }) {
  const cloud = state.provider === "cloud";
  const stale = state.preview && (state.preview.songId !== song.id || state.preview.baseRevision !== song.revision);
  return <section className="desk-copilot" aria-label="Copilot">
    <p>Describe a routing or cable edit. Review the proposal, then Apply to make one undoable change.</p>
    <div className="desk-copilot-provider" role="radiogroup" aria-label="Model">
      <button type="button" role="radio" aria-checked={!cloud} onClick={() => setProvider("local")}>Local Qwen, free</button>
      <button type="button" role="radio" aria-checked={cloud} onClick={() => setProvider("cloud")}>Claude Haiku 5.5, about $0.001 an ask</button>
    </div>
    {cloud ? <p role="status">Each Propose is a paid call, recorded in Costs. The song's tracks and settings are sent to Anthropic.</p> : <>
    <p role="status">Local model: {health.state}{health.reason ? `. ${health.reason}` : ""}</p>
    <details open={health.state === "off"}><summary>How to start the local model</summary><p>Open a terminal and run:</p><code>{health.start}</code><p>Leave that terminal open. The studio checks again automatically.</p></details></>}
    {(cloud || health.state !== "off") && <form onSubmit={(e) => { e.preventDefault(); void proposeCurrent(workspaceCopilotContext()); }}>
      <label htmlFor="copilot-request">Song edit</label>
      <textarea id="copilot-request" maxLength={1200} rows={3} placeholder="Put a phaser on the acid and sidechain the pad from the kick" value={state.request} disabled={state.busy} onChange={(e) => useCopilot.setState({ request: e.target.value })} />
      <button type="submit" disabled={state.busy || (!cloud && health.state === "busy") || !saved || !state.request.trim()}> {state.busy ? "Proposing…" : cloud ? "Propose (paid)" : "Propose"}</button>
      {!saved && <p>Wait for the song to save before proposing.</p>}
    </form>}
    {state.problem && <p role="alert">{state.problem}</p>}
    {state.preview && <div aria-label="Proposal"><p>{state.preview.explanation}</p><ol>{describeProposal(song, state.preview.commands).map((line, i) => <li key={i}>{line}</li>)}</ol>
      {stale && <p role="alert">The song changed. Discard this proposal and propose again.</p>}
      <button type="button" disabled={Boolean(stale)} onClick={() => applyPreview()}>Apply</button> <button type="button" onClick={discardPreview}>Discard</button>
    </div>}
    {state.history.length > 0 && <div aria-label="Session requests"><h3>This session</h3><ol>{state.history.map((entry, i) => <li key={i}><strong>{entry.request}</strong>: {entry.status}{entry.detail && <p>{entry.detail}</p>}</li>)}</ol></div>}
  </section>;
}
registerBody("copilot", CopilotWindow);
