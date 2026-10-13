import { useEffect, useRef } from "react";
import type { ParamBridge } from "../../bridge.ts";
import { Port } from "../../kit/Port.tsx";
import { ParamMenu } from "../../kit/ParamMenu.tsx";
import { startDrag, stepParam, resetParam, type Drag } from "../../kit/gestures.ts";
import { rangeOf } from "../../kit/values.ts";
import { useParam } from "../../kit/state.ts";
import { parameterAttributes } from "../../kit/sag.ts";

/** The same symmetric power family as wtmod's table, sampled for display only. */
export function MatrixCurve({ bridge, slot }: { bridge: ParamBridge; slot: number }) {
  const param = `mod${slot}_curve`, spec = bridge.spec.params.find((p) => p.name === param)!;
  const value = useParam(bridge, param), curve = value.gesture ?? value.base;
  const drag = useRef<Drag | undefined>(undefined), y = useRef(0);
  useEffect(() => () => drag.current?.cancel(), [bridge, param]);
  const quantized = Math.round((curve + 1) * 32) / 32 - 1;
  const path = Array.from({ length: 33 }, (_, i) => `${i ? "L" : "M"}${i * 2} ${32 - (i / 32) ** (2 ** (quantized * 2)) * 32}`).join(" ");
  return <ParamMenu bridge={bridge} param={param}><div className="pf-wt-curve-wrap"><div {...parameterAttributes(bridge.address, param)} role="slider" tabIndex={0} className="pf-wt-curve"
    aria-label={`Route ${slot} curve`} aria-valuemin={-1} aria-valuemax={1} aria-valuenow={curve}
    onPointerDown={(e) => { if (e.button !== 0) return; drag.current = startDrag(bridge, param, rangeOf(spec)); y.current = e.clientY; e.currentTarget.setPointerCapture?.(e.pointerId); }}
    onPointerMove={(e) => { drag.current?.move(y.current - e.clientY, e.shiftKey); y.current = e.clientY; }}
    onPointerUp={() => { const d = drag.current; drag.current = undefined; void d?.end(); }}
    onPointerCancel={() => { drag.current?.cancel(); drag.current = undefined; }}
    onDoubleClick={() => void resetParam(bridge, param)}
    onKeyDown={(e) => {
      if (e.key === "Escape") { drag.current?.cancel(); drag.current = undefined; }
      const direction = ["ArrowUp", "ArrowRight"].includes(e.key) ? 1 : ["ArrowDown", "ArrowLeft"].includes(e.key) ? -1 : 0;
      if (direction) { e.preventDefault(); void stepParam(bridge, param, rangeOf(spec), direction, e.shiftKey); }
      if (e.key === "Home") { e.preventDefault(); void resetParam(bridge, param); }
    }}><svg viewBox="0 0 64 32" aria-hidden="true"><path d={path} /></svg></div><span>{curve.toFixed(2)}<Port address={bridge.address} param={param} /></span></div></ParamMenu>;
}
