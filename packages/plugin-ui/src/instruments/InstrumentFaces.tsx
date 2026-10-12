// The instruments' signature glass (DK3 Faces, plugin-spec §5): Acid and FM are AutoFace (the module's plates under the
// smoked tint) with their own glass. Both draw the instrument's live output spectrum (T22) behind a picture of what makes
// the sound: Acid's filter ride (where the envelope takes the cutoff, how high, how long, the accent's extra kick), FM's
// operator map (line widths follow the depths, live). Pictures only: every control stays on the deck, through the bridge.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ParamBridge } from "../bridge.ts";
import { AutoFace, type FaceProps } from "../faces.tsx";
import { paintSpectrum, useAnalysisFeed } from "../kit/feed.ts";
import { Meter } from "../kit/Meter.tsx";
import { meterNorm } from "../kit/Spectrum.tsx";
import { formatValue } from "../kit/values.ts";

/** Values of some parameters, live (a gesture's value while one is open, else what the engine applies, else the base). */
function useValues(bridge: ParamBridge, names: readonly string[]): Record<string, number> {
  const read = () => Object.fromEntries(names.map((n) => { const v = bridge.get(n); return [n, v.gesture ?? v.applied ?? v.base]; }));
  const [values, setValues] = useState(read);
  useEffect(() => { setValues(read()); return bridge.subscribe((c) => { if (c.some((n) => names.includes(n))) setValues(read()); }); }, [bridge]); // eslint-disable-line react-hooks/exhaustive-deps
  return values;
}

const logX = (hz: number) => Math.log(Math.max(20, Math.min(20000, hz)) / 20) / Math.log(1000);

/** The output spectrum and meter every instrument glass sits on. */
function Backdrop({ bridge, children }: { bridge: ParamBridge; children: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { level, live } = useAnalysisFeed(bridge, (bands) => paintSpectrum(canvas.current, bands, logX), canvas);
  return <div className="pf-inst-glass">
    <canvas ref={canvas} className="pf-eq-spectrum" aria-hidden="true" />
    {children}
    {!live && <p className="pf-inst-off">Start the audio to see the output</p>}
    <div className="pf-eq-meter"><Meter label="Output" level={meterNorm(level?.db ?? -Infinity)} peak={level ? meterNorm(level.peak) : undefined} valueText={level && Number.isFinite(level.db) ? `${level.db.toFixed(1)} dB` : "No signal"} /></div>
  </div>;
}

const ACID = ["cutoff", "env_mod", "decay", "reso", "accent", "fenv_attack", "fenv_sustain"] as const;

/**
 * Acid's filter ride over one step's time: the cutoff line, the envelope's rise to cutoff × (1 + 8 × env mod) and its decay,
 * and the accent's extra lift dashed. A sketch of the 303 behaviour the DSP models, scaled to the glass, not a measurement.
 */
export function AcidRide({ bridge }: { bridge: ParamBridge }) {
  const v = useValues(bridge, ACID);
  const W = 600, H = 200, span = 2.2;
  const y = (hz: number) => H - logX(hz) * H;
  const peak = v.cutoff! * (1 + 8 * v.env_mod!), floor = v.cutoff! + (peak - v.cutoff!) * v.fenv_sustain!;
  const ride = (lift: number) => Array.from({ length: 121 }, (_, i) => {
    const t = i / 120 * span, a = Math.max(0.002, v.fenv_attack!);
    const env = t < a ? t / a : floor / peak + (1 - floor / peak) * Math.exp(-(t - a) / Math.max(0.02, v.decay! / 3));
    const hz = v.cutoff! + (peak * (1 + lift) - v.cutoff!) * Math.min(1, env);
    return `${i ? "L" : "M"}${(i / 120 * W).toFixed(1)},${y(hz).toFixed(1)}`;
  }).join(" ");
  return <svg className="pf-inst-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
    aria-label={`Filter ride: from ${formatValue(v.cutoff!, { unit: "Hz" })} up to ${formatValue(peak, { unit: "Hz" })}, decaying over ${formatValue(v.decay!, { unit: "s" })}`}>
    <line className="pf-inst-base" x1={0} x2={W} y1={y(v.cutoff!)} y2={y(v.cutoff!)} />
    {v.accent! > 0 && <path className="pf-inst-ride is-accent" d={ride(v.accent! * 0.6)} />}
    <path className="pf-inst-ride" d={ride(0)} style={{ strokeWidth: 1.5 + 2.5 * v.reso! }} />
  </svg>;
}

const FM = ["m1_index", "m2_to_m1", "m2_to_c", "feedback", "c_ratio", "m1_ratio", "m2_ratio"] as const;
const width = (v: number, max: number) => 1.2 + 4.8 * Math.max(0, Math.min(1, v / max));

/** FM's operator map: M2 into M1 into the carrier, M2 straight to the carrier, and M2's feedback, widths from the depths. */
export function FmMap({ bridge }: { bridge: ParamBridge }) {
  const v = useValues(bridge, FM);
  const line = (value: number, max: number) => ({ strokeWidth: width(value, max), opacity: value > 0 ? 0.35 + 0.65 * Math.min(1, value / max) : 0.2 });
  const ops = [{ x: 90, name: "M2", ratio: v.m2_ratio! }, { x: 300, name: "M1", ratio: v.m1_ratio! }, { x: 510, name: "C", ratio: v.c_ratio! }];
  return <svg className="pf-inst-svg pf-fm-map" viewBox="0 0 600 200" role="img"
    aria-label={`Operators: M2 to M1 ${v.m2_to_m1!.toFixed(1)}, M1 to carrier ${v.m1_index!.toFixed(1)}, M2 to carrier ${v.m2_to_c!.toFixed(1)}, feedback ${Math.round(v.feedback! * 100)} %`}>
    <defs><marker id="pf-fm-head" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 L8 4 L0 8 z" fill="currentColor" /></marker></defs>
    <path className="pf-fm-line" d="M 90 110 Q 300 0 510 110" markerEnd="url(#pf-fm-head)" {...line(v.m2_to_c!, 10)} />
    <path className="pf-fm-line" d="M 78 96 C 40 40 140 40 102 96" markerEnd="url(#pf-fm-head)" {...line(v.feedback!, 1)} />
    <path className="pf-fm-line" d="M 122 130 L 266 130" markerEnd="url(#pf-fm-head)" {...line(v.m2_to_m1!, 10)} />
    <path className="pf-fm-line" d="M 332 130 L 476 130" markerEnd="url(#pf-fm-head)" {...line(v.m1_index!, 10)} />
    {ops.map((o) => <g key={o.name}>
      <circle className="pf-fm-node" cx={o.x} cy={130} r={30} />
      <text className="pf-fm-name" x={o.x} y={128} textAnchor="middle">{o.name}</text>
      <text className="pf-fm-ratio" x={o.x} y={146} textAnchor="middle">{`× ${Number(o.ratio.toFixed(2))}`}</text>
    </g>)}
  </svg>;
}

export function AcidFace(props: FaceProps) {
  return <AutoFace {...props} glass={<Backdrop bridge={props.bridge}><AcidRide bridge={props.bridge} /></Backdrop>} />;
}

export function FmFace(props: FaceProps) {
  return <AutoFace {...props} glass={<Backdrop bridge={props.bridge}><FmMap bridge={props.bridge} /></Backdrop>} />;
}
