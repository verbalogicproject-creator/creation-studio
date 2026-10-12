import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { ParamBridge } from "../bridge.ts";
import type { FaceProps } from "../faces.tsx";
import { TINTS } from "../manifest.ts";
import { Glass, Readout } from "../kit/Glass.tsx";
import { Knob } from "../kit/Knob.tsx";
import { Latch } from "../kit/Latch.tsx";
import { Meter } from "../kit/Meter.tsx";
import { PresetStrip } from "../kit/PresetStrip.tsx";
import { PROGATE_LAYOUT } from "../layouts/progate.ts";
import { clamp, fromParams, levelDb, reductionDb, tracePath, transferPath, xOf, yOf } from "./model.ts";

const MARKS = [-72, -60, -48, -36, -24, -12, 0];
const fmt = (db: number) => Number.isFinite(db) ? `${db.toFixed(1)} dB` : "Silence";

function useGate(bridge: ParamBridge) {
  const read = () => {
    const base: Record<string, number> = {}, live: Record<string, number> = {};
    for (const p of bridge.spec.params) {
      const v = bridge.get(p.name); base[p.name] = v.gesture ?? v.base; live[p.name] = v.applied ?? v.gesture ?? v.base;
    }
    const metersAvailable = ["input_level", "output_level", "reduction"].every((p) => bridge.get(p).applied !== undefined);
    return { base, live, metersAvailable };
  };
  const [state, setState] = useState(read);
  useEffect(() => { setState(read()); return bridge.subscribe(() => setState(read())); }, [bridge]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

export function ProGateFace({ bridge, host, history }: FaceProps) {
  const { base, live, metersAvailable } = useGate(bridge);
  const set = fromParams(base), applied = fromParams(live);
  const input = levelDb(live.input_level ?? 0), output = levelDb(live.output_level ?? 0);
  const loss = metersAvailable ? reductionDb(live.reduction ?? 0) : 0;
  const latest = useRef({ input, loss, metersAvailable }); latest.current = { input, loss, metersAvailable };
  const [inputs, setInputs] = useState<number[]>([]), [losses, setLosses] = useState<number[]>([]);
  useEffect(() => {
    setInputs([]); setLosses([]);
    const reduce = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;
    const timer = setInterval(() => {
      if (!reduce?.matches && latest.current.metersAvailable) {
        setInputs((old) => [...old.slice(-99), latest.current.input]);
        setLosses((old) => [...old.slice(-99), latest.current.loss]);
      }
    }, 100);
    return () => clearInterval(timer);
  }, [bridge]);
  const moved = JSON.stringify(set) !== JSON.stringify(applied);
  const open = loss < 1;
  const tint = TINTS.progate;
  return <div className="pf pf-progate" data-face="progate" data-host={host} style={{ "--pf-tint": tint } as CSSProperties}>
    <div className="pf-face-head"><span className="pf-wordmark">Pro Gate</span><PresetStrip bridge={bridge} {...(history ?? {})} /></div>
    <div className="pf-pg-displays">
      <Glass tint={tint} label="Scrolling input, threshold and gain history" xScale={["10 seconds ago", "Now"]} yScale={["0", "−24", "−48", "−72 dB"]}>
        <svg viewBox="0 0 580 220" className="pf-pg-strip" role="img" aria-label="Input envelope, open and close thresholds, and gate gain over time">
          {[0, 55, 110, 165, 220].map((y) => <line key={y} className="pf-pg-grid" x1={0} x2={580} y1={y} y2={y} />)}
          <rect className="pf-pg-band" x={0} y={yOf(applied.threshold) * 220} width={580} height={Math.max(1, (yOf(applied.threshold - applied.hysteresis) - yOf(applied.threshold)) * 220)} />
          <line className="pf-pg-open" x1={0} x2={580} y1={yOf(applied.threshold) * 220} y2={yOf(applied.threshold) * 220} />
          <line className="pf-pg-close" x1={0} x2={580} y1={yOf(applied.threshold - applied.hysteresis) * 220} y2={yOf(applied.threshold - applied.hysteresis) * 220} />
          <path className="pf-pg-gain" d={`${tracePath(losses.map((v) => -v), 580, 220)} L580,220 L0,220 Z`} />
          <path className="pf-pg-input" d={tracePath(inputs, 580, 220)} />
        </svg>
        <div className="pf-pg-readout"><Readout set={metersAvailable ? `${loss.toFixed(1)} dB reduction` : "Start the audio"} /><span>Hold {applied.hold.toFixed(0)} ms; flat gain segments are the active hold.</span></div>
      </Glass>
      <Glass tint={tint} label="Gate transfer curve">
        <svg viewBox="0 0 260 220" className="pf-pg-transfer" role="img" aria-label="Steady gate transfer curve">
          {[-72, -48, -24, 0].map((db) => <g key={db} className="pf-pg-grid"><line x1={xOf(db) * 260} x2={xOf(db) * 260} y1={0} y2={220} /><line x1={0} x2={260} y1={yOf(db) * 220} y2={yOf(db) * 220} /></g>)}
          <path className="pf-pg-unity" d="M0,220 L260,0" />
          {moved && <path className="pf-pg-curve is-set" d={transferPath(set, 260, 220)} />}
          <path className="pf-pg-curve" d={transferPath(applied, 260, 220)} />
        </svg>
        <div className="pf-pg-lamp" data-gate-lamp={open ? "open" : "closed"}><i aria-hidden="true" />{open ? "Open" : "Closed"}</div>
      </Glass>
    </div>
    <div className="pf-pg-status"><span>{live.key_on! >= 0.5 ? "External key" : "Internal detector"}{live.listen! >= 0.5 ? ", listening to filtered key" : ""}.</span><span>Open {fmt(applied.threshold)}; close {fmt(applied.threshold - applied.hysteresis)}</span></div>
    <div className="pf-deck pf-pg-deck">{PROGATE_LAYOUT.plates.map((plate) => <section key={plate.id} className="pf-plate" aria-label={plate.title} data-plate={plate.id}>
      {plate.items!.map((item) => item.control === "switch" ? <Latch key={item.param} bridge={bridge} param={item.param} label={item.label} /> : <Knob key={item.param} bridge={bridge} param={item.param} label={item.label} item={item} size="S" />)}
    </section>)}</div>
    <div className="pf-pg-meters"><Meter label="Input" level={xOf(input)} valueText={fmt(input)} /><Meter label="Reduction" level={clamp(loss / 80, 0, 1)} valueText={`${loss.toFixed(1)} dB`} /><Meter label="Output" level={xOf(output)} valueText={fmt(output)} /></div>
  </div>;
}
