import type { ReactNode } from "react";
import { stateProps, type ForcedState } from "./state.ts";

/** "Set 1.42 kHz, applied 1.58 kHz": the readout when a cable or the host moves the shown parameter (applied in patina). */
export function Readout({ set, applied, large }: { set: string; applied?: string; large?: boolean }) {
  return (
    <span className={`pf-readout${large ? " is-large" : ""}`}>
      <span className="pf-set">{applied === undefined ? set : `Set ${set}`}</span>
      {applied !== undefined && <span className="pf-applied">{`, applied ${applied}`}</span>}
    </span>
  );
}

/**
 * The bezel (tinted), the engraved scales on its lip (below and on the left, never inside the glass) and the layers of
 * the glass: grid, analysis, curve, handles, readout. `children` come after the named layers.
 */
export function Glass({ tint, xScale, yScale, grid, analysis, curve, handles, readout, children, label, state }: {
  tint?: string; xScale?: readonly string[]; yScale?: readonly string[]; grid?: ReactNode; analysis?: ReactNode; curve?: ReactNode;
  handles?: ReactNode; readout?: ReactNode; children?: ReactNode; label?: string; state?: ForcedState;
}) {
  const sp = stateProps("pf-bezel", state, false, false);
  return (
    <div {...sp} style={tint ? ({ "--pf-tint": tint } as React.CSSProperties) : undefined}>
      {yScale && <div className="pf-lip pf-lip-y" aria-hidden="true">{yScale.map((t, i) => <span key={i}>{t}</span>)}</div>}
      <div className="pf-glass" role="group" aria-label={label ?? "Display"}>
        {grid && <div className="pf-layer pf-layer-grid">{grid}</div>}
        {analysis && <div className="pf-layer pf-layer-analysis">{analysis}</div>}
        {curve && <div className="pf-layer pf-layer-curve">{curve}</div>}
        {handles && <div className="pf-layer pf-layer-handles">{handles}</div>}
        {readout && <div className="pf-layer pf-layer-readout">{readout}</div>}
        {children}
      </div>
      {xScale && <div className="pf-lip pf-lip-x" aria-hidden="true">{xScale.map((t, i) => <span key={i}>{t}</span>)}</div>}
    </div>
  );
}
