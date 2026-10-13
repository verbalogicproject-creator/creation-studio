// The GPU status poll (Oracle C1): every 10 s, every 2 s while the panel is open, none while the page is hidden. One timer per mounted chip.
import { useCallback, useEffect, useState } from "react";
import { gpuStatus, pollInterval, type GpuStatusView } from "../../pages/Synth/gpuApi.ts";

export function useGpuStatus(panelOpen: boolean): { status: GpuStatusView | undefined; error: string | undefined; refresh: () => void; apply: (s: GpuStatusView) => void } {
  const [status, setStatus] = useState<GpuStatusView | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.visibilityState === "hidden");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const on = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  useEffect(() => {
    if (hidden) return;
    let live = true;
    const read = () => gpuStatus().then((s) => { if (live) { setStatus(s); setError(undefined); } }).catch((e: unknown) => { if (live) { setStatus(undefined); setError(e instanceof Error ? e.message : "The GPU status is unavailable."); } });
    void read();
    const every = pollInterval(panelOpen, false)!;
    const timer = window.setInterval(() => void read(), every);
    return () => { live = false; window.clearInterval(timer); };
  }, [panelOpen, hidden, tick]);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const apply = useCallback((s: GpuStatusView) => { setStatus(s); setError(undefined); }, []);
  return { status, error, refresh, apply };
}
