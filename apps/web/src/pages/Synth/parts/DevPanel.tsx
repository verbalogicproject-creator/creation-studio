// The Dev panel: what the engine and the song are doing, for building and for bug reports.
// Polled on a setInterval (250 ms), not requestAnimationFrame. Fields the transport doesn't
// report yet (task A1 adds bufferedMs, aheadMs and floorMs to its stats) show an em dash.
import { InlineTool } from "../../../desk/tools/InlineTool.tsx";
import { useEffect, useState } from "react";
import { localErrors, snapshot, useAudio, useLive, type EngineSnapshot } from "../audio.ts";
import { setAgentControl } from "../bridge-control.ts";
import { setOpenOnPresets, usePresetPrefs } from "../sounds.ts";
import { probeBridge, useBridge } from "../bridge-client.ts";
import { formatClock, formatMs, formatPosition } from "../format.ts";
import { Key } from "../controls/Key.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { useSynth } from "../store.ts";
import { Bench } from "./Bench.tsx";

const POLL_MS = 250;

function Row({ label, value, ctl }: { label: string; value: string; ctl: string }) {
  return (
    <div className="cs-dev__row">
      <dt className="cs-lbl">{label}</dt>
      <dd data-ctl={ctl}>{value}</dd>
    </div>
  );
}

/** The words under the agent switch. */
export function agentStatus(s: { enabled: boolean; connected: boolean; available: "unknown" | "yes" | "no"; handled: number; note: string | undefined }): string {
  if (s.enabled) return s.connected ? `On, connected. ${s.handled} ${s.handled === 1 ? "command" : "commands"} answered.` : "On, connecting to the server…";
  if (s.note !== undefined) return s.note;
  if (s.available === "no") return "The server was not started with STUDIO_DEV_BRIDGE=1, so there is nothing to connect to.";
  if (s.available === "unknown") return "Could not ask the server whether the bridge is on.";
  return "Off.";
}

/** Lock 3 of the agent bridge: the switch that lets an agent drive this tab. Off on every page load. */
function AgentControl() {
  const enabled = useBridge((s) => s.enabled);
  const connected = useBridge((s) => s.connected);
  const available = useBridge((s) => s.available);
  const handled = useBridge((s) => s.handled);
  const note = useBridge((s) => s.note);
  useEffect(() => {
    void probeBridge();
  }, []);
  return (
    <section aria-label="Agent control">
      <h3 className="cs-h2">Agent control</h3>
      <p className="cs-dev__none">
        Lets an agent (Claude, through MCP) play, seek, edit and listen to this tab. It is free: it cannot generate, judge, export or reach the internet. It switches itself off whenever this page loads.
      </p>
      <Key ctl="dev.agent" toggle on={enabled} label="Allow agent control" disabled={!enabled && available === "no"} onClick={() => setAgentControl(!enabled)} />
      <p className="cs-dev__none" data-ctl="dev.agent.status" role="status">
        {agentStatus({ enabled, connected, available, handled, note })}
      </p>
    </section>
  );
}

/** "Open panels on presets": the first time a panel opens in a session on a track that is not any Sound yet, show the Sound sheet first. */
function PresetsSetting() {
  const on = usePresetPrefs((s) => s.openOnPresets);
  return (
    <section aria-label="Presets">
      <h3 className="cs-h2">Presets</h3>
      <Key ctl="dev.presets" toggle on={on} label="Open panels on presets" onClick={() => setOpenOnPresets(!on)} />
      <p className="cs-dev__none">The first time an instrument panel opens in a session, and the track is not one of its Sounds yet, the Sound sheet comes first and the knobs second.</p>
    </section>
  );
}

/** The panel's contents, polled while mounted. Exported for the render tests; the sheet around it is DevPanel. */
export function DevContent({ desktop = false }: { desktop?: boolean } = {}) {
  const [snap, setSnap] = useState<EngineSnapshot | undefined>(undefined);
  const status = useAudio((s) => s.status);
  const acked = useAudio((s) => s.acked);
  const wake = useAudio((s) => s.wakeLock);
  const live = useLive((s) => s);
  const revision = useSynth((s) => s.song.revision);
  const songId = useSynth((s) => s.song.id);
  const undoDepth = useSynth((s) => s.undoStack.length);
  const redoDepth = useSynth((s) => s.redoStack.length);
  const saved = useSynth((s) => s.savedRevision);
  const perBar = useSynth((s) => s.song.meter[0]?.numerator ?? 4);
  const log = useSynth((s) => s.log);
  const error = useSynth((s) => s.error);
  const syncMode = useSynth((s) => s.sync);
  const unsent = useSynth((s) => s.pending.length);

  useEffect(() => {
    const tick = () => setSnap(snapshot());
    tick();
    const id = window.setInterval(tick, POLL_MS);
    return () => window.clearInterval(id);
  }, []);

  const errors = snap?.errors ?? localErrors();
  const recent = [...log].reverse();
  return (
    <div className="cs-dev">
      <h3 className="cs-h2">Engine</h3>
      <dl className="cs-dev__grid">
        <Row ctl="dev.status" label="Audio" value={status} />
        <Row ctl="dev.state" label="Transport" value={snap?.state ?? "—"} />
        <Row ctl="dev.context" label="Context" value={snap?.contextState ?? "—"} />
        <Row ctl="dev.rate" label="Sample rate" value={snap?.sampleRate === undefined ? "—" : `${snap.sampleRate} Hz`} />
        <Row ctl="dev.latency" label="Output latency" value={formatMs(snap?.latencyMs)} />
        <Row ctl="dev.keytoear" label="Key to ear" value={keyToEar(snap, live.armed)} />
        <Row ctl="dev.wakelock" label="Wake lock" value={wake} />
      </dl>

      <h3 className="cs-h2">Buffer</h3>
      <dl className="cs-dev__grid">
        <Row ctl="dev.live.armed" label="Live armed" value={live.armed === null ? "no" : live.armed} />
        <Row ctl="dev.live.overruns" label="Live overruns" value={String(live.overruns)} />
        <Row ctl="dev.live.disarms" label="Live disarms" value={live.disarms === 0 ? "0" : `${live.disarms} (${live.lastDisarmReason || "no reason given"})`} />
        <Row ctl="dev.underruns" label="Underruns" value={snap === undefined ? "—" : `${snap.underruns} (${Math.max(0, snap.underruns - acked)} new)`} />
        <Row ctl="dev.stall" label="Worker stall" value={formatMs(snap?.workerStalledMs)} />
        <Row ctl="dev.buffered" label="Buffered" value={formatMs(snap?.bufferedMs)} />
        <Row ctl="dev.ahead" label="Ahead target" value={formatMs(snap?.aheadMs)} />
        <Row ctl="dev.floor" label="Ahead floor" value={formatMs(snap?.floorMs)} />
        <Row ctl="dev.position" label="Audible position" value={snap === undefined ? "—" : `${formatPosition(snap.positionBeat, perBar)} (beat ${Math.max(0, snap.positionBeat).toFixed(2)})`} />
      </dl>

      <h3 className="cs-h2">Song</h3>
      <dl className="cs-dev__grid">
        <Row ctl="dev.song" label="Song" value={songId} />
        <Row ctl="dev.revision" label="Revision" value={`r${revision}`} />
        <Row ctl="dev.saved" label="Saved" value={saved === null ? "not saved" : `r${saved}`} />
        <Row ctl="dev.sync" label="Storage" value={syncMode === "server" ? (unsent === 0 ? "server" : `server, ${unsent} unsent`) : "this page only"} />
        <Row ctl="dev.undo" label="Undo depth" value={String(undoDepth)} />
        <Row ctl="dev.redo" label="Redo depth" value={String(redoDepth)} />
      </dl>

      <AgentControl />
      <PresetsSetting />

      <h3 className="cs-h2">Errors</h3>
      {errors.length === 0 && error === undefined ? (
        <p className="cs-dev__none" data-ctl="dev.errors">
          None.
        </p>
      ) : (
        <ul className="cs-dev__errors" data-ctl="dev.errors">
          {error !== undefined && <li>Edit refused: {error}</li>}
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}

      <h3 className="cs-h2">
        Command log {desktop ? "," : "·"} last {log.length}
      </h3>
      {recent.length === 0 ? (
        <p className="cs-dev__none">No edits yet.</p>
      ) : (
        <ol className="cs-dev__log" data-ctl="dev.log">
          {recent.map((l) => (
            <li key={l.seq}>
              <time>{formatClock(l.at)}</time>
              <span className="cs-dev__src">{l.source}</span>
              <span className="cs-dev__label">{l.label}</span>
              <span className="cs-dev__n">
                {l.changes} {l.changes === 1 ? "change" : "changes"} {desktop ? "," : "·"} r{l.revision}
              </span>
            </li>
          ))}
        </ol>
      )}

      <details className="cs-dev__bench">
        <summary>Control bench</summary>
        <Bench />
      </details>
    </div>
  );
}

export function DevPanel({ open, onClose, desktop = false }: { desktop?: boolean; open: boolean; onClose: () => void }) {
  const Frame = desktop ? InlineTool : Sheet;
  return (
    <Frame open={open} onClose={onClose} label="Developer panel" ctl="dev" tall title={<Tape size="m">Dev</Tape>}>
      <DevContent desktop={desktop} />
    </Frame>
  );
}

/**
 * How late an armed track's key is heard (LABS §124): while playing, the shared monitor's buffered audio (its floor) plus the output;
 * while stopped, one 128-frame quantum of the light path plus the output. `Output latency` alone leaves out the buffer.
 */
function keyToEar(snap: EngineSnapshot | undefined, armed: string | null): string {
  if (snap === undefined || snap.latencyMs === undefined) return "—";
  if (armed === null) return "Arm a track to measure";
  const buffer = snap.state === "playing" ? snap.bufferedMs : snap.sampleRate ? 128 / snap.sampleRate * 1000 : undefined;
  return buffer === undefined ? "—" : `about ${Math.round(buffer + snap.latencyMs)} ms`;
}

