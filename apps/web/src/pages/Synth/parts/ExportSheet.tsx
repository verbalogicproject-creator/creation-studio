// The Export sheet waits for the page's edits to be acknowledged before rendering that revision (it spends nothing).
// while it works the key says so, and on finish each file is a download link with its size. A failed render shows the server's error.
import { InlineTool } from "../../../desk/tools/InlineTool.tsx";
import { useRef, useState } from "react";
import { Key } from "../controls/Key.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { CancelledExportError, cancelExportJob, CUSTOM_BOUNDS, DEFAULT_CUSTOM_TARGET, exportProblem, formatBytes, loadLoudnessChoice, LOUDNESS_PROFILES, reportLines, runExport, saveLoudnessChoice, StaleExportError, type ExportOptions, type ExportReply } from "../exportApi.ts";
import { saveBadge, useSynth } from "../store.ts";
import { refreshSync } from "../sync.ts";

export type ExportStatus = { kind: "idle" } | { kind: "saving" } | { kind: "working"; progress?: number; jobId?: string } | { kind: "cancelled" } | { kind: "done"; reply: ExportReply } | { kind: "failed"; message: string; stale?: boolean };

export { waitForExportSave } from "../exportSave.ts";
import { waitForExportSave } from "../exportSave.ts";

const FORMATS: { key: "wav" | "mp3" | "stems" | "midi"; label: string }[] = [
  { key: "wav", label: "WAV" },
  { key: "mp3", label: "MP3 320" },
  { key: "stems", label: "Stems" },
  { key: "midi", label: "MIDI" },
];

const BIT_DEPTHS: { key: NonNullable<ExportOptions["format"]>; label: string }[] = [{ key: "s16", label: "16 bit" }, { key: "s24", label: "24 bit" }, { key: "f32", label: "32 bit float" }];
const RATES: { key: NonNullable<ExportOptions["sampleRate"]>; label: string }[] = [{ key: 44100, label: "44.1 kHz" }, { key: 48000, label: "48 kHz" }];

/** The sheet's markup, with no store and no network: the options and the status are given. */
export function ExportView({ options, status, unsaved = false, onChange, onExport, onCancel }: { options: ExportOptions; status: ExportStatus; unsaved?: boolean; onChange: (o: ExportOptions) => void; onExport: () => void; onCancel?: () => void }) {
  const problem = exportProblem(options);
  const working = status.kind === "working" || status.kind === "saving";
  const label = status.kind === "saving" ? "Saving…" : working ? "Rendering…" : unsaved || (status.kind === "failed" && status.stale) ? "Save, then export" : "Export";
  const bar = (key: "fromBar" | "toBar", label: string) => (
    <label className="cs-export__field">
      <span className="cs-lbl">{label}</span>
      <input type="number" min={1} step={1} inputMode="numeric" placeholder={key === "fromBar" ? "start" : "end"} data-ctl={`export.${key}`} value={options[key] ?? ""} disabled={working}
        onChange={(e) => onChange({ ...options, [key]: e.target.value === "" ? undefined : Math.max(1, Math.round(Number(e.target.value))) })} />
    </label>
  );
  return (
    <div className="cs-export" data-ctl="export.view">
      <div className="cs-export__formats" role="group" aria-label="Formats">
        {FORMATS.map((f) => (
          <Key key={f.key} ctl={`export.${f.key}`} toggle on={options[f.key]} label={f.label} disabled={working} onClick={() => onChange({ ...options, [f.key]: !options[f.key] })} />
        ))}
      </div>
      {options.stems && <div role="group" aria-label="Stem mode">
        {([
          ["tracks", "Editable tracks", "Track inserts printed; rebuild groups, sends and keys using routing.json."],
          ["groups", "Stem groups", "Master inputs with group processing and shared FX, checked against the master input."],
          ["reference", "Reference master", "Approved mix with the master chain and revision documented."],
        ] as const).map(([mode, label, explanation]) => <div key={mode}>
          <Key ctl={`export.stemMode.${mode}`} toggle on={(options.stemMode ?? "tracks") === mode} label={label} disabled={working} onClick={() => onChange({ ...options, stemMode: mode })} />
          <p className="cs-entry__sub">{explanation}</p>
        </div>)}
      </div>}
      {options.wav && <div className="cs-export__formats" role="group" aria-label="WAV format" data-ctl="export.wavformat">
        {BIT_DEPTHS.map((f) => <Key key={f.key} ctl={`export.bits.${f.key}`} toggle on={(options.format ?? "s24") === f.key} label={f.label} disabled={working} onClick={() => onChange({ ...options, format: f.key })} />)}
        {RATES.map((f) => <Key key={f.key} ctl={`export.rate.${f.key}`} toggle on={(options.sampleRate ?? 48000) === f.key} label={f.label} disabled={working} onClick={() => onChange({ ...options, sampleRate: f.key })} />)}
      </div>}
      <div className="cs-export__formats" role="group" aria-label="Loudness target" data-ctl="export.profile">
        {LOUDNESS_PROFILES.map((p) => <Key key={p.id} ctl={`export.profile.${p.id}`} toggle on={(options.profile ?? "streaming") === p.id} label={p.label} disabled={working} onClick={() => onChange({ ...options, profile: p.id, ...(p.id === "custom" && !options.customTarget ? { customTarget: DEFAULT_CUSTOM_TARGET } : {}) })} />)}
      </div>
      <p className="cs-entry__sub" data-ctl="export.profile.note">The report compares the mix with: {LOUDNESS_PROFILES.find((p) => p.id === (options.profile ?? "streaming"))?.note}.</p>
      {options.profile === "custom" && <div className="cs-export__range">
        <label className="cs-export__field">
          <span className="cs-lbl">Target LUFS</span>
          <input type="number" min={CUSTOM_BOUNDS.lufs.min} max={CUSTOM_BOUNDS.lufs.max} step={0.5} inputMode="decimal" data-ctl="export.custom.lufs" value={(options.customTarget ?? DEFAULT_CUSTOM_TARGET).lufs} disabled={working}
            onChange={(e) => onChange({ ...options, customTarget: { ...(options.customTarget ?? DEFAULT_CUSTOM_TARGET), lufs: Number(e.target.value) } })} />
        </label>
        <label className="cs-export__field">
          <span className="cs-lbl">True peak dBTP</span>
          <input type="number" min={CUSTOM_BOUNDS.truePeakDb.min} max={CUSTOM_BOUNDS.truePeakDb.max} step={0.1} inputMode="decimal" data-ctl="export.custom.truepeak" value={(options.customTarget ?? DEFAULT_CUSTOM_TARGET).truePeakDb} disabled={working}
            onChange={(e) => onChange({ ...options, customTarget: { ...(options.customTarget ?? DEFAULT_CUSTOM_TARGET), truePeakDb: Number(e.target.value) } })} />
        </label>
      </div>}
      <div className="cs-export__range">
        {bar("fromBar", "From bar")}
        {bar("toBar", "To bar")}
        <label className="cs-export__field">
          <span className="cs-lbl">Tail (s)</span>
          <input type="number" min={0} max={30} step={0.5} inputMode="decimal" data-ctl="export.tail" value={options.tailSeconds} disabled={working}
            onChange={(e) => onChange({ ...options, tailSeconds: Math.min(30, Math.max(0, Number(e.target.value) || 0)) })} />
        </label>
      </div>
      {unsaved && <p className="cs-banner" data-ctl="export.unsaved" role="status">Save the song’s changes before exporting.</p>}
      {problem !== undefined && !working && <p className="cs-entry__sub" data-ctl="export.problem" role="status">{problem}</p>}
      <Key ctl="export.go" variant="default" label={label} ariaLabel={label} disabled={working || problem !== undefined} onClick={onExport} />
      {status.kind === "saving" && <p className="cs-entry__sub" role="status">Waiting for the song’s changes to be saved.</p>}
      {status.kind === "working" && <p className="cs-entry__sub" data-ctl="export.working" role="status">Rendering the whole song.</p>}
      {status.kind === "working" && <div><progress aria-label="Export progress" value={status.progress ?? 0} max={1} /><span style={{ fontVariantNumeric: "tabular-nums" }}>{Math.round((status.progress ?? 0) * 100)}%</span><Key ctl="export.cancel" label="Cancel" disabled={!status.jobId} onClick={() => onCancel?.()} /></div>}
      {status.kind === "cancelled" && <p role="status">Export cancelled. No unfinished files were kept.</p>}
      {status.kind === "failed" && <div className="cs-banner cs-banner--error" data-ctl="export.error" role="alert">The export failed. <span className="cs-banner__detail">{status.message}</span></div>}
      {status.kind === "done" && (
        <div data-ctl="export.done" role="status">
          <p className="cs-entry__sub">Done: {status.reply.seconds > 0 ? `${status.reply.seconds.toFixed(1)} s of audio` : "files written"}.</p>
          {status.reply.guardReport && <p className="cs-entry__sub">{status.reply.guardReport}</p>}
          {status.reply.warnings.map((w) => <p key={w} className="cs-banner" data-ctl="export.warning">{w}</p>)}
          {status.reply.report && <div className="cs-export__report" data-ctl="export.report" role="group" aria-label="Release report">
            <p className="cs-lbl">Release report</p>
            {reportLines(status.reply.report).map((line) => (
              <p key={line.label} className="cs-entry__sub" data-ctl={`export.report.${line.label.toLowerCase().replace(/ /g, "-")}`} data-ok={line.ok === null ? undefined : String(line.ok)}>
                {line.label}: <strong>{line.value}</strong>{line.note ? ` (${line.note})` : ""}
              </p>
            ))}
          </div>}
          <ul className="cs-export__files">
            {status.reply.files.map((f) => (
              <li key={f.name}>
                <a href={f.url} download={f.name.split("/").pop()} data-ctl="export.file">{f.name}</a> <span className="cs-entry__sub">{formatBytes(f.bytes)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function ExportSheet({ open, onClose, desktop = false }: { desktop?: boolean; open: boolean; onClose: () => void }) {
  const songId = useSynth((s) => s.song.id);
  const unsaved = useSynth((s) => saveBadge(s).kind !== "saved");
  const [options, setOptions] = useState<ExportOptions>(() => ({ wav: true, mp3: false, stems: false, midi: false, tailSeconds: 2, ...loadLoudnessChoice() }));
  const [status, setStatus] = useState<ExportStatus>({ kind: "idle" });
  const busy = useRef(false);
  const go = async () => {
    if (busy.current) return;
    busy.current = true;
    setStatus({ kind: "saving" });
    try {
      await waitForExportSave(songId);
      if (status.kind === "failed" && status.stale) await refreshSync();
      const revision = await waitForExportSave(songId);
      setStatus({ kind: "working", progress: 0 });
      const reply = await runExport(songId, { ...options, revision }, undefined, (job) => setStatus({ kind: "working", progress: job.progress, jobId: job.id }));
      setStatus({ kind: "done", reply });
    } catch (e) {
      setStatus(e instanceof CancelledExportError ? { kind: "cancelled" } : { kind: "failed", message: e instanceof Error ? e.message : String(e), stale: e instanceof StaleExportError });
    } finally {
      busy.current = false;
    }
  };
  const Frame = desktop ? InlineTool : Sheet;
  return (
    <Frame open={open} onClose={onClose} label="Export" ctl="export.sheet" title={<Tape size="m">Export</Tape>}>
      <ExportView options={options} status={status} unsaved={unsaved} onChange={(o) => { saveLoudnessChoice(o); setOptions(o); }} onExport={go} onCancel={() => { if (status.kind === "working" && status.jobId) void cancelExportJob(status.jobId).catch((e: unknown) => setStatus({ kind: "failed", message: e instanceof Error ? e.message : String(e) })); }} />
    </Frame>
  );
}
