// The split-into-stems sheet (Oracle C1): progress while the server splits the take, a Cancel key, and the error in plain words. It runs the job when it mounts and
// hands the stems to `onDone`; closing it (or Cancel) cancels the job. The song is only touched by `onDone`, in one command envelope.
import { useEffect, useRef, useState } from "react";
import { sagIds } from "../../../desk/sag/ids.ts";
import { Key } from "../controls/Key.tsx";
import { Sheet } from "../controls/Sheet.tsx";
import { Tape } from "../controls/Tape.tsx";
import { gpuCancel } from "../gpuApi.ts";
import { runStems, type StemMap, type StemsProgress } from "../stemsApi.ts";

const WAIT_WORDS: Record<string, string> = { queued: "Waiting for the GPU", waiting: "Waiting for the GPU", loading: "Loading the splitter", running: "Splitting", done: "Done" };
export const stemsWords = (p: StemsProgress | undefined): string => (p === undefined ? "Starting" : `${WAIT_WORDS[p.status] ?? "Working"}${p.reason ? `: ${p.reason}` : ""}${p.status === "running" ? ` ${Math.round(p.progress * 100)} %` : ""}`);

export function StemsSheet({ asset, two, title, onDone, onClose }: { asset: string; two?: "vocals"; title: string; onDone: (stems: StemMap) => void; onClose: () => void }) {
  const [progress, setProgress] = useState<StemsProgress | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const job = useRef<string | undefined>(undefined);
  const abort = useRef(new AbortController());
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const ctl = abort.current;
    runStems(asset, { two, signal: ctl.signal, onProgress: (p) => { job.current = p.job ?? job.current; setProgress(p); } })
      .then((stems) => { if (!ctl.signal.aborted) done.current(stems); })
      .catch((e: unknown) => { if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : "The split failed."); });
    return () => ctl.abort();
  }, [asset, two]);
  const cancel = () => {
    abort.current.abort();
    if (job.current !== undefined) void gpuCancel(job.current).catch(() => undefined);
    onClose();
  };
  return (
    <Sheet open onClose={cancel} label="Split into stems" ctl="stems.sheet" title={<><Tape size="m">{title}</Tape><span className="cs-entry__sub">Split into stems</span></>}>
      <div className="cs-entry">
        {error === undefined
          ? <p className="cs-entry__help" role="status" data-ctl="stems.sheet.status">{stemsWords(progress)}</p>
          : <p className="cs-entry__error" role="alert" data-ctl="stems.sheet.error">{error}</p>}
        {error === undefined && <progress max={1} value={progress?.progress ?? 0} aria-label="Split progress" data-ctl="stems.sheet.progress" />}
        <div className="cs-entry__actions">
          {error === undefined
            ? <Key sagId={sagIds.command("stems.cancel")} ctl="stems.sheet.cancel" variant="ghost" label="Cancel" onClick={cancel} />
            : <Key sagId={sagIds.command("stems.close")} ctl="stems.sheet.close.done" variant="ghost" label="Close" onClick={onClose} />}
        </div>
      </div>
    </Sheet>
  );
}
