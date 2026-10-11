// The Export sheet: formats (WAV 24 bit, MP3 320, stems, MIDI), a bar range, the tail. Export renders the SAVED song on the server (it spends nothing);
// while it works the key says so, and on finish each file is a download link with its size. A failed render shows the server's error.
import { useState } from "react";
import { Key } from "../controls/Key.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { exportProblem, formatBytes, runExport, type ExportOptions, type ExportReply } from "../exportApi.ts";
import { saveBadge, useSynth } from "../store.ts";

export type ExportStatus = { kind: "idle" } | { kind: "working" } | { kind: "done"; reply: ExportReply } | { kind: "failed"; message: string };

const FORMATS: { key: "wav" | "mp3" | "stems" | "midi"; label: string }[] = [
  { key: "wav", label: "WAV 24 bit" },
  { key: "mp3", label: "MP3 320" },
  { key: "stems", label: "Stems" },
  { key: "midi", label: "MIDI" },
];

/** The sheet's markup, with no store and no network: the options and the status are given. */
export function ExportView({ options, status, unsaved = false, onChange, onExport }: { options: ExportOptions; status: ExportStatus; unsaved?: boolean; onChange: (o: ExportOptions) => void; onExport: () => void }) {
  const problem = exportProblem(options);
  const working = status.kind === "working";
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
      <div className="cs-export__range">
        {bar("fromBar", "From bar")}
        {bar("toBar", "To bar")}
        <label className="cs-export__field">
          <span className="cs-lbl">Tail (s)</span>
          <input type="number" min={0} max={30} step={0.5} inputMode="decimal" data-ctl="export.tail" value={options.tailSeconds} disabled={working}
            onChange={(e) => onChange({ ...options, tailSeconds: Math.min(30, Math.max(0, Number(e.target.value) || 0)) })} />
        </label>
      </div>
      {unsaved && <p className="cs-banner" data-ctl="export.unsaved" role="status">The song has changes that are not saved yet. Export renders the saved version.</p>}
      {problem !== undefined && !working && <p className="cs-entry__sub" data-ctl="export.problem" role="status">{problem}</p>}
      <Key ctl="export.go" variant="default" label={working ? "Rendering…" : "Export"} ariaLabel={working ? "Rendering the export" : "Export"} disabled={working || problem !== undefined} onClick={onExport} />
      {working && <p className="cs-entry__sub" data-ctl="export.working" role="status">Rendering the whole song. This can take a while; keep this open.</p>}
      {status.kind === "failed" && <div className="cs-banner cs-banner--error" data-ctl="export.error" role="alert">The export failed. <span className="cs-banner__detail">{status.message}</span></div>}
      {status.kind === "done" && (
        <div data-ctl="export.done" role="status">
          <p className="cs-entry__sub">Done: {status.reply.seconds > 0 ? `${status.reply.seconds.toFixed(1)} s of audio` : "files written"}.</p>
          {status.reply.warnings.map((w) => <p key={w} className="cs-banner" data-ctl="export.warning">{w}</p>)}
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

export function ExportSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const songId = useSynth((s) => s.song.id);
  const unsaved = useSynth((s) => saveBadge(s).kind !== "saved");
  const [options, setOptions] = useState<ExportOptions>({ wav: true, mp3: false, stems: false, midi: false, tailSeconds: 2 });
  const [status, setStatus] = useState<ExportStatus>({ kind: "idle" });
  const go = () => {
    setStatus({ kind: "working" });
    runExport(songId, options).then(
      (reply) => setStatus({ kind: "done", reply }),
      (e: unknown) => setStatus({ kind: "failed", message: e instanceof Error ? e.message : String(e) }),
    );
  };
  return (
    <Sheet open={open} onClose={onClose} label="Export" ctl="export.sheet" title={<Tape size="m">Export</Tape>}>
      <ExportView options={options} status={status} unsaved={unsaved} onChange={(o) => { setOptions(o); if (status.kind !== "working") setStatus({ kind: "idle" }); }} onExport={go} />
    </Sheet>
  );
}
