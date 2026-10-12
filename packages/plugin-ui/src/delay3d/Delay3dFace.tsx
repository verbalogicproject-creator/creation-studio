import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Gesture } from "../bridge.ts";
import type { FaceProps } from "../faces.tsx";
import { Glass } from "../kit/Glass.tsx";
import { Knob } from "../kit/Knob.tsx";
import { PresetStrip } from "../kit/PresetStrip.tsx";
import { Segments } from "../kit/Segments.tsx";
import { parameterAttributes } from "../kit/sag.ts";
import { DELAY3D_LAYOUT } from "../layouts/delay3d.ts";
import { polar, position, tapBeats } from "./model.ts";

export function Delay3dFace({ bridge, host, history }: FaceProps) {
  const read = () => Object.fromEntries(bridge.spec.params.map((p) => { const v = bridge.get(p.name); return [p.name, v.applied ?? v.gesture ?? v.base]; }));
  const [params, setParams] = useState<Record<string, number>>(read);
  useEffect(() => { setParams(read()); return bridge.subscribe(() => setParams(read())); }, [bridge]); // eslint-disable-line react-hooks/exhaustive-deps
  const drag = useRef<{ n: number; pointer: number; gesture: Gesture } | undefined>(undefined);
  useEffect(() => () => { drag.current?.gesture.cancel(); drag.current = undefined; }, [bridge]);
  const move = (x: number, y: number) => {
    const d = drag.current;
    if (!d) return;
    const p = polar(x, y);
    d.gesture.set(`tap${d.n}_az`, p.az); d.gesture.set(`tap${d.n}_dist`, p.dist);
  };
  const end = (cancel: boolean) => {
    const d = drag.current; drag.current = undefined;
    if (d) { if (cancel) d.gesture.cancel(); else void d.gesture.commit(); }
  };
  const live = bridge.get("orbit_az1").applied !== undefined;
  const maxBeat = Math.max(4, ...[1, 2, 3, 4].map((n) => tapBeats(params, n)));
  return <div className="pf" data-face="delay3d" data-host={host} style={{ "--pf-tint": "#8caac2" } as CSSProperties}>
    <div className="pf-face-head"><span className="pf-wordmark">3D Delay</span><PresetStrip bridge={bridge} {...(history ?? {})} /></div>
    <div className="pf-display"><Glass tint="#8caac2" label="Horizontal listener and four delay taps">
      <svg viewBox="0 0 360 310" role="img" aria-label="Top-down listener; drag taps to change angle and distance" style={{ width: "100%", maxHeight: 330, touchAction: "none" }}
        onPointerMove={(e) => { if (drag.current?.pointer !== e.pointerId) return; const matrix = e.currentTarget.getScreenCTM(); if (!matrix) return; const point = e.currentTarget.createSVGPoint(); point.x = e.clientX; point.y = e.clientY; const local = point.matrixTransform(matrix.inverse()); move(local.x, local.y); }}
        onPointerUp={(e) => { if (drag.current?.pointer === e.pointerId) end(false); }}
        onPointerCancel={() => end(true)} onLostPointerCapture={() => end(true)}>
        {[35, 82, 130].map((r) => <circle key={r} cx="180" cy="150" r={r} fill="none" stroke="currentColor" opacity="0.2" />)}
        <path d="M180 15V285M45 150H315" stroke="currentColor" opacity="0.2" />
        <text x="180" y="13" textAnchor="middle" fill="currentColor" fontSize="10">Front</text>
        <text x="180" y="306" textAnchor="middle" fill="currentColor" fontSize="10">Rear</text>
        <ellipse cx="180" cy="150" rx="17" ry="23" fill="none" stroke="currentColor" />
        <path d="M175 128L180 118L185 128M162 144V155M198 144V155" fill="none" stroke="currentColor" />
        {[1, 2, 3, 4].map((n) => {
          const az = live ? params[`orbit_az${n}`]! : params[`tap${n}_az`]! * params.spread!;
          const set = position(params[`tap${n}_az`]!, params[`tap${n}_dist`]!), p = position(az, params[`tap${n}_dist`]!);
          return <g key={n} opacity={n <= params.tap_count! ? 1 : 0.25}>
            <line x1="180" y1="150" x2={p.x} y2={p.y} stroke="#8caac2" opacity="0.35" />
            {live && <circle cx={p.x} cy={p.y} r="7" fill="#8caac2" pointerEvents="none" />}
            <circle {...parameterAttributes(bridge.address, `tap${n}_az`)} cx={set.x} cy={set.y} r="13" fill="#202b35" stroke="#8caac2" strokeWidth="2" role="button" tabIndex={0}
              aria-label={`Tap ${n} position; angle ${params[`tap${n}_az`]!.toFixed(0)} degrees, distance ${Math.round(params[`tap${n}_dist`]! * 100)} percent`}
              onPointerDown={(e) => { if (e.button !== 0) return; end(true); drag.current = { n, pointer: e.pointerId, gesture: bridge.begin([`tap${n}_az`, `tap${n}_dist`]) }; e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId); e.preventDefault(); }}
              onKeyDown={(e) => { if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return; e.preventDefault(); const g = bridge.begin([`tap${n}_az`, `tap${n}_dist`]); if (e.key === "ArrowLeft" || e.key === "ArrowRight") g.set(`tap${n}_az`, Math.min(180, Math.max(-180, params[`tap${n}_az`]! + (e.key === "ArrowRight" ? 5 : -5)))); else g.set(`tap${n}_dist`, Math.min(1, Math.max(0, params[`tap${n}_dist`]! + (e.key === "ArrowDown" ? 0.05 : -0.05)))); void g.commit(); }} />
            <text x={set.x} y={set.y + 4} textAnchor="middle" fill="white" fontSize="12" pointerEvents="none">{n}</text>
          </g>;
        })}
      </svg>
      <p style={{ margin: "0.4em", fontSize: 12 }}>{live ? "Filled dots show the DSP orbit; rings set tap positions." : "Start audio to see the DSP orbit. Drag rings: angle and distance."}</p>
      <svg viewBox="0 0 360 52" role="img" aria-label="Beat-grid tap time ruler" style={{ width: "100%" }}>
        {Array.from({ length: Math.ceil(maxBeat) * 4 + 1 }, (_, i) => <line key={i} x1={12 + 336 * i / (maxBeat * 4)} x2={12 + 336 * i / (maxBeat * 4)} y1={i % 4 ? 25 : 18} y2="32" stroke="currentColor" opacity={i % 4 ? 0.15 : 0.5} />)}
        {[1, 2, 3, 4].map((n) => <text key={n} x={12 + 336 * tapBeats(params, n) / maxBeat} y="14" textAnchor="middle" fill="#8caac2" fontSize="12">{n}</text>)}
        <text x="12" y="48" fill="currentColor" fontSize="10">0 beats</text><text x="348" y="48" textAnchor="end" fill="currentColor" fontSize="10">{maxBeat.toFixed(1)} beats</text>
      </svg>
    </Glass></div>
    <p style={{ margin: "0.5em 1em", fontSize: 12 }}>{params.mode! < 0.5 ? "Headphones: KU100 binaural colour and arrival cues. Use headphones to judge placement." : "Speakers: equal-power horizontal pan, zero interaural delay for mono safety."} {params.key_on! >= 0.5 ? "Kick/key duck." : "Self-duck from dry input."}</p>
    <div className="pf-deck">{DELAY3D_LAYOUT.plates.map((plate) => <section className="pf-plate" data-plate={plate.id} aria-label={plate.title} key={plate.id}>
      {plate.items!.map((item) => item.choices ? <Segments bridge={bridge} param={item.param} label={item.label} options={item.choices} key={item.param} /> : <Knob bridge={bridge} param={item.param} label={item.label} item={item} size="S" key={item.param} />)}
    </section>)}</div>
  </div>;
}
