// The GPU chip (Oracle C1): the status bar's slot for the local models' GPU. It shows the loaded model or "GPU idle", "paused" and the queue count; a click opens a small
// panel with the queue (a Cancel per job), "Unload now" and pause/resume. It reads the studio server only; nothing here touches the song.
import { useState } from "react";
import { chipText, gpuCancel, gpuPause, gpuUnload, modelWords } from "../../pages/Synth/gpuApi.ts";
import { sagIds } from "../sag/ids.ts";
import { useGpuStatus } from "./useGpuStatus.ts";

export function GpuChip() {
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const { status, error, refresh, apply } = useGpuStatus(open);
  const act = (run: () => Promise<unknown>) => { setProblem(undefined); run().then(refresh, (e: unknown) => setProblem(e instanceof Error ? e.message : "That did not work.")); };
  const words = chipText(status);
  const tone = status === undefined ? "off" : status.queue.length > 0 || status.loaded !== null ? "on" : "idle";
  return (
    <span className="desk-gpu">
      <button type="button" className="desk-dev-lamp" data-tone={tone} data-sag-id={sagIds.command("gpu.chip")} aria-expanded={open} aria-haspopup="dialog" aria-label={words} data-hint={error ?? "The local models' GPU: click for the queue"} onClick={() => setOpen(!open)}><span aria-hidden="true" className="desk-dev-dot" />{words}</button>
      {open && (
        <div className="desk-gpu__panel" role="dialog" aria-label="GPU queue" data-ctl="gpu.panel">
          {error !== undefined && <p role="alert">{error}</p>}
          {status !== undefined && <>
            <p>{status.loaded === null ? "No model is loaded." : `${modelWords(status.loaded)} is loaded.`}{status.paused ? " Loads are paused." : ""}</p>
            {status.foreign.length > 0 && <p>Held by another program: {status.foreign.join(", ")}.</p>}
            {status.queue.length === 0 ? <p>The queue is empty.</p> : (
              <ul>{status.queue.map((j) => (
                <li key={j.id}><span>{modelWords(j.model)}, {j.status}{j.reason ? `: ${j.reason}` : ""}</span>{" "}
                  <button type="button" data-sag-id={sagIds.command(`gpu.cancel:${j.id}`)} aria-label={`Cancel the ${modelWords(j.model)} job`} onClick={() => act(() => gpuCancel(j.id))}>Cancel</button></li>
              ))}</ul>
            )}
            <div>
              <button type="button" data-sag-id={sagIds.command("gpu.pause")} aria-pressed={status.paused} onClick={() => act(() => gpuPause(!status.paused).then(apply))}>{status.paused ? "Resume" : "Pause"}</button>{" "}
              <button type="button" data-sag-id={sagIds.command("gpu.unload")} disabled={status.loaded === null} onClick={() => act(() => gpuUnload().then(apply))}>Unload now</button>
            </div>
          </>}
          {problem !== undefined && <p role="alert">{problem}</p>}
        </div>
      )}
    </span>
  );
}
