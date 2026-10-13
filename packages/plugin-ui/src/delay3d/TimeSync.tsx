import { useEffect, useRef } from "react";
import type { ParamBridge } from "../bridge.ts";
import { ParamMenu } from "../kit/ParamMenu.tsx";
import { Port } from "../kit/Port.tsx";
import { Segments } from "../kit/Segments.tsx";
import { parameterAttributes } from "../kit/sag.ts";
import { useParam } from "../kit/state.ts";
import { DELAY3D_SYNC } from "../layouts/delay3d.ts";

// The same permanent 0–10 values, presented in a single dropdown using the kit's choice/gesture control.
export const TIME_SYNC_CHOICES = DELAY3D_SYNC.map((label, index) => index === 0 ? "ms" : label);

export function TimeSync({ bridge }: { bridge: ParamBridge }) {
  const value = useParam(bridge, "sync"), current = Math.round(value.gesture ?? value.base);
  const details = useRef<HTMLDetailsElement>(null), summary = useRef<HTMLElement>(null);
  const close = (focus = false) => { if (details.current) details.current.open = false; if (focus) summary.current?.focus(); };
  useEffect(() => {
    const el = details.current!, doc = el.ownerDocument;
    const outside = (e: PointerEvent) => { if (el.open && !el.contains(e.target as Node)) close(); };
    doc.addEventListener("pointerdown", outside);
    return () => doc.removeEventListener("pointerdown", outside);
  }, [bridge]);
  return <ParamMenu bridge={bridge} param="sync"><details ref={details} className="pf-d3-time-choice"
    onToggle={(e) => { if (e.currentTarget.open) e.currentTarget.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus(); }}
    onKeyDown={(e) => { if (e.key === "Escape" && details.current?.open) { e.preventDefault(); e.stopPropagation(); close(true); } }}
    onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close(); }}>
    <summary ref={summary} {...parameterAttributes(bridge.address, "sync")} role="button" aria-label={`Time sync: ${TIME_SYNC_CHOICES[current]}`} aria-haspopup="dialog">
      <span>Time sync</span><b>{TIME_SYNC_CHOICES[current]}</b><Port address={bridge.address} param="sync" cabled={(value.modulation?.cables ?? 0) > 0} />
    </summary>
    <div className="pf-d3-time-options" role="dialog" aria-label="Choose time sync"
      onClick={(e) => { if ((e.target as Element).closest('[role="radio"]')) close(true); }}>
      <Segments bridge={bridge} param="sync" label="Time sync" options={TIME_SYNC_CHOICES} />
    </div>
  </details></ParamMenu>;
}
