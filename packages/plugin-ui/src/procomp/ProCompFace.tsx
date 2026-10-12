import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { ParamBridge } from "../bridge.ts";
import type { FaceProps } from "../faces.tsx";
import { TINTS } from "../manifest.ts";
import { Glass, Readout } from "../kit/Glass.tsx";
import { Knob } from "../kit/Knob.tsx";
import { Latch } from "../kit/Latch.tsx";
import { Meter } from "../kit/Meter.tsx";
import { PresetStrip } from "../kit/PresetStrip.tsx";
import { PROCOMP_LAYOUT } from "../layouts/procomp.ts";
import { clamp, fromParams, historyPath, levelDb, meterReductionDb, transferPath, xOf, yOf } from "./model.ts";

const MARKS = [-60, -48, -36, -24, -12, 0, 6];
const fmt = (db: number) => Number.isFinite(db) ? `${db.toFixed(1)} dB` : "Silence";

function useCompressor(bridge: ParamBridge) {
  const read = () => {
    const base: Record<string, number> = {}, live: Record<string, number> = {};
    for (const p of bridge.spec.params) {
      const v = bridge.get(p.name);
      base[p.name] = v.gesture ?? v.base;
      live[p.name] = v.applied ?? v.gesture ?? v.base;
    }
    const metersAvailable = ["input_level", "output_level", "reduction"].every((p) => bridge.get(p).applied !== undefined);
    return { base, live, metersAvailable };
  };
  const [state, setState] = useState(read);
  useEffect(() => { setState(read()); return bridge.subscribe(() => setState(read())); }, [bridge]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

export function ProCompFace({ bridge, host, history }: FaceProps) {
  const { base, live, metersAvailable } = useCompressor(bridge);
  const set = fromParams(base), applied = fromParams(live);
  const loss = metersAvailable ? meterReductionDb(live.reduction ?? 0) : 0;
  const input = levelDb(live.input_level ?? 0), output = levelDb(live.output_level ?? 0);
  const latest = useRef({ loss, metersAvailable }); latest.current = { loss, metersAvailable };
  const [samples, setSamples] = useState<number[]>([]);
  useEffect(() => {
    setSamples([]);
    const reduce = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;
    const timer = setInterval(() => {
      if (!reduce?.matches && latest.current.metersAvailable) setSamples((old) => [...old.slice(-99), latest.current.loss]);
    }, 100);
    return () => clearInterval(timer);
  }, [bridge]);
  const moved = JSON.stringify(set) !== JSON.stringify(applied);
  const tint = TINTS.procomp;
  return <div className="pf pf-procomp" data-face="procomp" data-host={host} style={{ "--pf-tint": tint } as CSSProperties}>
    <div className="pf-face-head"><span className="pf-wordmark">Pro Compressor</span><PresetStrip bridge={bridge} {...(history ?? {})} /></div>
    <div className="pf-pc-displays">
      <div className="pf-pc-transfer-bezel">
        <div className="pf-pc-y-scale" aria-hidden="true">{MARKS.map((db) => <span key={db} style={{ top: `${yOf(db) * 100}%` }}>{db}</span>)}</div>
      <Glass tint={tint} label="Input against output transfer curve">
        <svg viewBox="0 0 580 270" className="pf-pc-transfer" role="img" aria-label="Steady transfer curve with soft knee and live input/output point">
          {MARKS.map((db) => <g key={db} className="pf-pc-grid"><line x1={xOf(db) * 580} x2={xOf(db) * 580} y1={0} y2={270} /><line x1={0} x2={580} y1={yOf(db) * 270} y2={yOf(db) * 270} /></g>)}
          <path className="pf-pc-unity" d="M0,270 L580,0" />
          <rect className="pf-pc-knee" x={xOf(applied.threshold - applied.knee / 2) * 580} y={0} width={Math.max(0, xOf(applied.threshold + applied.knee / 2) - xOf(applied.threshold - applied.knee / 2)) * 580} height={270} />
          {moved && <path className="pf-pc-curve is-set" d={transferPath(set, 580, 270)} />}
          <path className="pf-pc-curve" d={transferPath(applied, 580, 270)} />
          {metersAvailable && Number.isFinite(input) && <circle className="pf-pc-live" data-live-point="true" cx={xOf(input) * 580} cy={yOf(output) * 270} r={5} />}
        </svg>
        <div className="pf-pc-readout"><Readout set={`Threshold ${fmt(set.threshold)}`} applied={moved ? fmt(applied.threshold) : undefined} />
          <span>{applied.limit >= 0.5 ? "Limit" : `${applied.ratio.toFixed(1)}:1`}, knee {fmt(applied.knee)}</span></div>
      </Glass>
        <div className="pf-pc-x-scale" aria-hidden="true">{MARKS.map((db) => <span key={db} style={{ left: `${xOf(db) * 100}%` }}>{db}</span>)}</div>
      </div>
      <Glass tint={tint} label="Scrolling gain reduction history" xScale={["10 seconds ago", "Now"]} yScale={["0", "12", "24", "36 dB"]}>
        <svg viewBox="0 0 270 270" className="pf-pc-history" role="img" aria-label="Ten-second gain reduction history, downwards from zero">
          {[0, 90, 180, 270].map((y) => <line key={y} className="pf-pc-grid" x1={0} x2={270} y1={y} y2={y} />)}
          <path className="pf-pc-curve" d={historyPath(samples, 270, 270)} />
        </svg>
        <div className="pf-pc-readout"><Readout large set={metersAvailable ? `${loss.toFixed(1)} dB reduction` : "Start the audio"} /></div>
      </Glass>
    </div>
    <div className="pf-pc-status"><span>Input against output, dBFS. {live.key_on! >= 0.5 ? "External key" : "Internal detector"}{live.listen! >= 0.5 ? ", listening to key" : ""}.</span>
      <span>Peak to RMS blends the detector. Auto gain uses a −12 dBFS reference.</span></div>
    <div className="pf-deck">{PROCOMP_LAYOUT.plates.map((plate) => <section key={plate.id} className="pf-plate" aria-label={plate.title} data-plate={plate.id}>
      {plate.items!.map((item) => item.control === "switch" ? <Latch key={item.param} bridge={bridge} param={item.param} label={item.label} /> :
        <Knob key={item.param} bridge={bridge} param={item.param} label={item.label} item={item} size="S" disabled={item.param === "ratio" && base.limit! >= 0.5} />)}
    </section>)}</div>
    <div className="pf-pc-meters">
      <Meter label="Input" level={xOf(input)} valueText={fmt(input)} />
      <Meter label="Reduction" level={clamp(loss / 36, 0, 1)} valueText={`${loss.toFixed(1)} dB reduction`} />
      <Meter label="Output" level={xOf(output)} valueText={fmt(output)} />
    </div>
  </div>;
}
