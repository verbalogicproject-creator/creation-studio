import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { FaceProps } from "../faces.tsx";
import { TINTS } from "../manifest.ts";
import { AUTOPAN_MODES, AUTOPAN_SHAPES, AUTOPAN_SYNC } from "../layouts/autopan.ts";
import { Glass } from "../kit/Glass.tsx";
import { Knob } from "../kit/Knob.tsx";
import { PresetStrip } from "../kit/PresetStrip.tsx";
import { Segments } from "../kit/Segments.tsx";
import { useParam } from "../kit/state.ts";
import { shapePoints } from "./autopan-shapes.mjs";

const MODE_CAPTIONS = [
  "Balance keeps the louder side at unity; suited to an already-wide source.",
  "Constant power pans the mono component without a level wobble.",
  "Stereo rotate turns the L/R vector ±45° and preserves its power.",
  "M/S width moves only the side: its mono sum is unchanged.",
];

const number = (v: { base: number; gesture?: number; applied?: number }) => v.gesture ?? v.base;

function useFaceState(bridge: FaceProps["bridge"]) {
  const read = () => Object.fromEntries(["shape", "phase", "smooth", "mode", "sync", "depth", "width", "pan_out"].map((p) => [p, bridge.get(p)]));
  const [state, setState] = useState(read);
  useEffect(() => { setState(read()); return bridge.subscribe(() => setState(read())); }, [bridge]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

export function AutoPanFace({ bridge, host, history }: FaceProps) {
  const values = useFaceState(bridge);
  const shape = Math.round(number(values.shape!));
  const phase = number(values.phase!), smooth = number(values.smooth!);
  const depth = number(values.depth!), width = number(values.width!);
  const mode = Math.round(number(values.mode!));
  const pan = values.pan_out!.applied ?? values.pan_out!.base;
  const path = useMemo(() => shapePoints(shape, phase, smooth).map(([x, y], i) => `${i ? "L" : "M"}${(x * 920 + 20).toFixed(2)},${(92 - y * 64 * depth * width).toFixed(2)}`).join(" "), [shape, phase, smooth, depth, width]);
  const dotX = 20 + ((Math.max(-1, Math.min(1, pan)) + 1) * 0.5) * 920;
  return <div className="pf pf-autopan" data-face="autopan" data-host={host} style={{ "--pf-tint": TINTS.autopan } as CSSProperties}>
    <div className="pf-face-head"><span className="pf-wordmark">Auto Pan</span><PresetStrip bridge={bridge} {...(history ?? {})} /></div>
    <Glass tint={TINTS.autopan} label="Live pan position over the selected motion curve">
      <svg viewBox="0 0 960 184" role="img" aria-label="Pan strip: left to right motion curve with the current pan position" style={{ display: "block", width: "100%", height: 184 }}>
        <line x1="20" x2="940" y1="92" y2="92" stroke="currentColor" opacity=".25" />
        <line x1="20" x2="20" y1="18" y2="166" stroke="currentColor" opacity=".18" /><line x1="480" x2="480" y1="18" y2="166" stroke="currentColor" opacity=".18" /><line x1="940" x2="940" y1="18" y2="166" stroke="currentColor" opacity=".18" />
        <path d={path} fill="none" stroke="var(--pf-trace)" strokeWidth="2.5" />
        <line x1={dotX} x2={dotX} y1="18" y2="166" stroke="var(--pf-patina)" strokeWidth="1.5" opacity=".8" />
        <circle cx={dotX} cy="92" r="8" fill="var(--pf-patina)" stroke="var(--pf-glass)" strokeWidth="2" data-live-pan="true" />
        <text x="20" y="177" fill="currentColor" opacity=".65" fontSize="12">Left</text><text x="480" y="177" textAnchor="middle" fill="currentColor" opacity=".65" fontSize="12">Centre</text><text x="940" y="177" textAnchor="end" fill="currentColor" opacity=".65" fontSize="12">Right</text>
      </svg>
    </Glass>
    <div className="pf-plate" aria-label="Motion" data-plate="motion" style={{ display: "grid", gridTemplateColumns: "1fr", gap: 10 }}>
      <Segments bridge={bridge} param="shape" label="Shape" options={AUTOPAN_SHAPES} />
      <Segments bridge={bridge} param="sync" label="Sync" options={AUTOPAN_SYNC} />
      <div style={{ display: "flex", justifyContent: "space-evenly", gap: 8 }}>
        <Knob bridge={bridge} param="rate" label="Rate" item={{ taper: "log" }} />
        <Knob bridge={bridge} param="depth" label="Depth" item={{ percent: true }} />
        <Knob bridge={bridge} param="width" label="Width" item={{ percent: true }} />
        <Knob bridge={bridge} param="phase" label="Phase" item={{ percent: true }} />
        <Knob bridge={bridge} param="smooth" label="Smooth" item={{ percent: true }} />
      </div>
    </div>
    <div className="pf-plate" aria-label="Pan law" data-plate="mode" style={{ display: "grid", gap: 6 }}>
      <Segments bridge={bridge} param="mode" label="Pan law" options={AUTOPAN_MODES} />
      <span className="pf-plate-hint">{MODE_CAPTIONS[mode] ?? MODE_CAPTIONS[0]}</span>
    </div>
    <div className="pf-plate" aria-label="Output" data-plate="output" style={{ display: "flex", justifyContent: "center", gap: 20 }}>
      <Knob bridge={bridge} param="mix" label="Mix" item={{ percent: true }} />
      <Knob bridge={bridge} param="level" label="Level" />
    </div>
  </div>;
}
