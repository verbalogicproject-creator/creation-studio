import { useEffect, useState } from "react";
import { session } from "../session.ts";
import "./cpu.css";

type Cpu = NonNullable<ReturnType<typeof session.stats>["cpu"]>;
export function CpuMeter({ cpu, budget, freshUnderrun = false }: { cpu?: Cpu; budget?: number; freshUnderrun?: boolean }) {
  const percent = (n: number) => `${(n * 100).toFixed(1)} %`;
  const detail = cpu
    ? `Render load ${percent(cpu.load)}. Peak over the last 10 seconds ${percent(cpu.loadPeak)}. Ring depth ${cpu.ringMs.toFixed(1)} milliseconds. ${cpu.underruns} underruns. Descriptor budget ${budget === undefined ? "unavailable" : `${budget.toFixed(1)} % of a phone core`}.`
    : "Render load unavailable. Start audio to measure it. Descriptor budget unavailable.";
  const fault = freshUnderrun || (cpu?.load ?? 0) > 0.8;
  return <div className="transport-cpu" data-state={fault ? "fault" : cpu ? "normal" : "unavailable"} tabIndex={0} aria-label={detail} data-hint={detail}>
    <span>CPU <b data-ctl="transport.cpu">{cpu ? percent(cpu.load) : "—"}</b></span>
    <span className="transport-cpu__bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, (cpu?.load ?? 0) * 100))}%` }} /><em style={{ left: `${Math.min(100, Math.max(0, (cpu?.loadPeak ?? 0) * 100))}%` }} /></span>
    <span className="transport-cpu__detail" role="tooltip">{detail}</span>
  </div>;
}
/** A new dropout holds the fault colour for two seconds, without latching historical counts. */
export function CpuReadout() {
  const [view, setView] = useState(() => ({ stats: session.stats(), fresh: false }));
  useEffect(() => {
    let seen = session.stats().underruns, faultUntil = -Infinity;
    const tick = () => {
      const stats = session.stats(), now = performance.now();
      if (stats.underruns > seen) faultUntil = now + 2000;
      if (stats.underruns < seen) faultUntil = -Infinity;
      seen = stats.underruns;
      setView({ stats, fresh: now < faultUntil });
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, []);
  return <CpuMeter cpu={view.stats.cpu} budget={view.stats.budget} freshUnderrun={view.fresh} />;
}
