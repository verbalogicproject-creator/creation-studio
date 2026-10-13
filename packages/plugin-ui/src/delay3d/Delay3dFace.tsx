import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Gesture } from "../bridge.ts";
import type { FaceProps } from "../faces.tsx";
import { Glass } from "../kit/Glass.tsx";
import { Knob } from "../kit/Knob.tsx";
import { PresetStrip } from "../kit/PresetStrip.tsx";
import { Segments } from "../kit/Segments.tsx";
import { Tabs, rememberedTab, type TabPanel } from "../kit/Tabs.tsx";
import { useParameterReveal } from "../kit/reveal.ts";
import { useViewKeydown } from "../kit/realm.ts";
import { parameterAttributes } from "../kit/sag.ts";
import { DELAY3D_LAYOUT } from "../layouts/delay3d.ts";
import type { Item } from "../layouts/types.ts";
import { LISTENER, polar, position, tapBeats } from "./model.ts";
import { DELAY3D_CSS } from "./styles.ts";
import { TimeSync } from "./TimeSync.tsx";

const TAB_IDS = ["time", "loop", "space", "output"];
const TAPS = [1, 2, 3, 4];
export const DELAY3D_SIZE = { width: 960, height: 526, panel: 208 };

export function Delay3dFace({ bridge, host, history }: FaceProps) {
  const read = () => {
    const set: Record<string, number> = {}, live: Record<string, number> = {};
    for (const p of bridge.spec.params) {
      const v = bridge.get(p.name);
      set[p.name] = v.gesture ?? v.base;
      live[p.name] = v.applied ?? v.gesture ?? v.base;
    }
    return { set, live };
  };
  const [params, setParams] = useState(read);
  useEffect(() => { setParams(read()); return bridge.subscribe(() => setParams(read())); }, [bridge]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tab, setTab] = useState(() => rememberedTab("delay3d", TAB_IDS));
  const root = useRef<HTMLDivElement>(null);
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
  useViewKeydown(root, (e) => { if (e.key === "Escape") end(true); });
  const live = bridge.get("orbit_az1").applied !== undefined;
  const maxBeat = Math.max(4, ...TAPS.map((n) => tapBeats(params.live, n)));
  const items = DELAY3D_LAYOUT.plates.flatMap((p) => p.items ?? []);
  const control = (item: Item) => item.choices ? <Segments bridge={bridge} param={item.param} label={item.label} options={item.choices} key={item.param} /> :
    <Knob bridge={bridge} param={item.param} label={item.label} item={item} size="S" key={item.param}
      disabled={item.param === "time_ms" ? params.set.sync! > 0 : item.param === "orbit_rate" ? params.set.orbit_sync! > 0 : false} />;
  const controls = (...names: string[]) => names.map((name) => control(items.find((i) => i.param === name)!));
  const panels: TabPanel[] = DELAY3D_LAYOUT.plates.map((plate) => ({
    id: plate.id, label: plate.id === "time" ? "Taps" : plate.title,
    params: plate.items!.map((i) => i.param),
    content: <section className={`pf-d3-panel${plate.id === "time" ? " pf-d3-taps" : ""}`} data-plate={plate.id} aria-label={plate.title}>
      {plate.id === "time" ? <>
        <div className="pf-d3-time"><TimeSync bridge={bridge} />{controls("time_ms", "tap_count")}</div>
        <div className="pf-d3-strip" role="group" aria-label="Tap strip">
          <div className="pf-d3-columns"><span />{["Time x", "Level", "Azimuth", "Distance"].map((label) => <span key={label}>{label}</span>)}</div>
          {TAPS.map((n) => <div className="pf-d3-row" key={n} role="group" aria-label={`Tap ${n}${n > params.live.tap_count! ? ", inactive" : ""}`} data-tap={n}>
          <span className={`pf-d3-row-title${n > params.live.tap_count! ? " pf-d3-off" : ""}`}>{n}</span>
          {controls(`tap${n}_mult`, `tap${n}_level`, `tap${n}_az`, `tap${n}_dist`)}
        </div>)}</div>
      </> : plate.id === "space" ? <>
        <div className="pf-d3-space-top"><div className="pf-d3-sync">{controls("orbit_sync")}</div><div className="pf-d3-mode">{controls("mode")}</div></div>
        <p className="pf-d3-note">{params.live.mode! < 0.5 ? "Headphones: KU100 binaural colour and arrival cues; judge placement on headphones." : "Speakers: equal-power horizontal pan, zero interaural delay for mono safety."}</p>
        <div className="pf-d3-controls">{controls("spread", "orbit_depth", "orbit_rate", "width")}</div>
      </> : <>
        {plate.id === "loop" && controls("fb_route")}
        <div className="pf-d3-controls">{plate.items!.filter((i) => i.param !== "fb_route").map(control)}</div>
        {plate.id === "output" && <p className="pf-d3-note">{params.live.key_on! >= 0.5 ? "Kick/key duck: the stereo key input controls ducking." : "Self-duck from dry input; wire the stereo key input to duck under the kick."}</p>}
      </>}
    </section>,
  }));
  useParameterReveal(bridge.address, (param) => { const panel = panels.find((p) => p.params.includes(param)); if (panel) setTab(panel.id); });
  return <div ref={root} className="pf pf-delay3d" data-face="delay3d" data-host={host}
    style={{ "--pf-tint": "#8caac2", width: DELAY3D_SIZE.width, height: DELAY3D_SIZE.height } as CSSProperties}>
    <style>{DELAY3D_CSS}</style>
    <div className="pf-face-head"><span className="pf-wordmark">3D Delay</span><PresetStrip bridge={bridge} {...(history ?? {})} /></div>
    <Glass tint="#8caac2" label="Horizontal listener and four delay taps">
      <div className="pf-d3-glass">
        <svg viewBox={`0 0 ${LISTENER.width} ${LISTENER.height}`} role="img" aria-label="Top-down listener; drag taps to change angle and distance" className="pf-d3-listener"
          onPointerMove={(e) => { if (drag.current?.pointer !== e.pointerId) return; const matrix = e.currentTarget.getScreenCTM(); if (!matrix) return; const point = e.currentTarget.createSVGPoint(); point.x = e.clientX; point.y = e.clientY; const local = point.matrixTransform(matrix.inverse()); move(local.x, local.y); }}
          onPointerUp={(e) => { if (drag.current?.pointer === e.pointerId) end(false); }}
          onPointerCancel={(e) => { if (drag.current?.pointer === e.pointerId) end(true); }} onLostPointerCapture={(e) => { if (drag.current?.pointer === e.pointerId) end(true); }}>
          <circle cx={LISTENER.x} cy={LISTENER.y} r={LISTENER.far + LISTENER.handle} className="pf-d3-field" />
          {[LISTENER.near, (LISTENER.near + LISTENER.far) / 2, LISTENER.far].map((r) => <circle key={r} cx={LISTENER.x} cy={LISTENER.y} r={r} className="pf-d3-grid" />)}
          <path d={`M${LISTENER.x} 8V${LISTENER.height - 8}M8 ${LISTENER.y}H${LISTENER.width - 8}`} className="pf-d3-grid" />
          <text x={LISTENER.x + 38} y="12" textAnchor="start" fill="currentColor" fontSize="10" pointerEvents="none">Front</text>
          <text x={LISTENER.x + 38} y={LISTENER.height - 4} textAnchor="start" fill="currentColor" fontSize="10" pointerEvents="none">Rear</text>
          <ellipse cx={LISTENER.x} cy={LISTENER.y} rx="9" ry="12" fill="none" stroke="currentColor" />
          <path d={`M${LISTENER.x - 3} ${LISTENER.y - 12}L${LISTENER.x} ${LISTENER.y - 17}L${LISTENER.x + 3} ${LISTENER.y - 12}M${LISTENER.x - 11} ${LISTENER.y - 4}V${LISTENER.y + 4}M${LISTENER.x + 11} ${LISTENER.y - 4}V${LISTENER.y + 4}`} fill="none" stroke="currentColor" />
          {TAPS.map((n) => {
            const az = bridge.get(`orbit_az${n}`).applied ?? params.live[`tap${n}_az`]! * params.live.spread!;
            const set = position(params.set[`tap${n}_az`]!, params.set[`tap${n}_dist`]!), p = position(az, params.live[`tap${n}_dist`]!);
            return <g key={n} opacity={n <= params.live.tap_count! ? 1 : 0.25}>
              <line x1={LISTENER.x} y1={LISTENER.y} x2={p.x} y2={p.y} stroke="currentColor" opacity="0.25" />
              <circle {...parameterAttributes(bridge.address, `tap${n}_az`)} cx={set.x} cy={set.y} r={LISTENER.handle} className="pf-d3-handle" role="button" tabIndex={0}
                aria-label={`Tap ${n} position; angle ${params.set[`tap${n}_az`]!.toFixed(0)} degrees, distance ${Math.round(params.set[`tap${n}_dist`]! * 100)} percent`}
                onPointerDown={(e) => { if (e.button !== 0) return; end(true); drag.current = { n, pointer: e.pointerId, gesture: bridge.begin([`tap${n}_az`, `tap${n}_dist`]) }; e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId); e.preventDefault(); }}
                onKeyDown={(e) => { if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return; e.preventDefault(); const g = bridge.begin([`tap${n}_az`, `tap${n}_dist`]); if (e.key === "ArrowLeft" || e.key === "ArrowRight") g.set(`tap${n}_az`, Math.min(180, Math.max(-180, params.set[`tap${n}_az`]! + (e.key === "ArrowRight" ? 5 : -5)))); else g.set(`tap${n}_dist`, Math.min(1, Math.max(0, params.set[`tap${n}_dist`]! + (e.key === "ArrowDown" ? 0.05 : -0.05)))); void g.commit(); }} />
              <text x={set.x} y={set.y + 4} textAnchor="middle" fill="currentColor" fontSize="12" pointerEvents="none">{n}</text>
              {live && <circle cx={p.x} cy={p.y} r="3" className="pf-d3-live" data-orbit={n} />}
            </g>;
          })}
        </svg>
        <div className="pf-d3-time-display">
          <svg viewBox="0 0 660 154" preserveAspectRatio="none" role="img" aria-label="Beat-grid tap time ruler" className="pf-d3-ruler">
            {Array.from({ length: Math.floor(maxBeat * 4) + 1 }, (_, i) => <line key={i} x1={12 + 636 * i / (maxBeat * 4)} x2={12 + 636 * i / (maxBeat * 4)} y1="12" y2="126" stroke="currentColor" opacity={i % 4 ? 0.08 : 0.2} />)}
            {TAPS.map((n) => {
              const beats = tapBeats(params.live, n), x = 12 + 636 * beats / maxBeat, y = 24 + (n - 1) * 28;
              const nearEnd = x > 500;
              return <g key={n} opacity={n <= params.live.tap_count! ? 1 : 0.25} data-tap-time={n}>
                <line x1="12" x2="648" y1={y} y2={y} stroke="currentColor" opacity="0.12" />
                <circle cx={x} cy={y} r="3" fill="currentColor" />
                <text x={x + (nearEnd ? -8 : 8)} y={y + 4} textAnchor={nearEnd ? "end" : "start"} fill="currentColor" fontSize="11">Tap {n}: {beats.toFixed(2)} beats</text>
              </g>;
            })}
            <text x="12" y="150" fill="currentColor" fontSize="10">0 beats</text><text x="648" y="150" textAnchor="end" fill="currentColor" fontSize="10">{maxBeat.toFixed(1)} beats</text>
          </svg>
          <p className="pf-d3-note pf-d3-orbit-note">{live ? "Filled dots show the DSP orbit; rings set tap positions." : "Start audio to see the DSP orbit. Drag rings: angle and distance."}</p>
        </div>
      </div>
    </Glass>
    <Tabs bridge={bridge} face="delay3d" panels={panels} height={DELAY3D_SIZE.panel} value={tab} onChange={setTab} />
  </div>;
}
