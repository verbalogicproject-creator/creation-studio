import type { ConnectionTarget } from "@creation-studio/synth";
import { useGestureReporter } from "./useGestureReporter.ts";
// The XY pad (design spec 6): a square with a puck, two unit values (x left to right, y bottom to top). A press jumps the puck to the finger
// and follows it; the values go live while it moves (onChange) and once when it is let go (onCommit). Tap alternative: the tape under the pad
// opens the two number fields (onOpenValues). Keyboard: arrows move x, Shift with an arrow moves y, Alt makes it a tenth as far.
// A press held still for half a second opens the control's menu (like every control); a right click and the context-menu key do too.
import { useRef, useState } from "react";
import { puckAt, xyFromPoint, xyKey, type XY } from "../xy.ts";
import { isContextKey, useLongPress } from "./longpress.ts";
import { Tape } from "./Tape.tsx";

export type XYPadProps = {
  journeyTarget?: ConnectionTarget;
  /** data-ctl of the pad; the values tape is `<ctl>.value`. */
  ctl: string;
  sagId?: string;
  /** The spoken name. */
  label: string;
  x: number;
  y: number;
  onChange?: (v: XY) => void;
  onCommit?: (v: XY) => void;
  onTouch?: (active: boolean) => void;
  /** The two number fields (the tap alternative to dragging). */
  onOpenValues?: () => void;
  onLongPress?: () => void;
};

const pct = (v: number) => `${Math.round(v * 100)}`;

export function XYPad({ sagId, ctl, label, journeyTarget, x, y, onChange: change, onCommit: commit, onTouch: touch, onOpenValues, onLongPress }: XYPadProps) {
  const { onChange, onCommit, onTouch } = useGestureReporter<XY, { report: { title: string; identity: string; target?: ConnectionTarget }; onChange?: (v: XY) => void; onCommit?: (v: XY) => void; onTouch?: (active: boolean) => void }>({ report: { title: label, identity: ctl, target: journeyTarget }, onChange: change, onCommit: commit, onTouch: touch });
  const pad = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<XY | undefined>(undefined);
  const shown = drag ?? { x, y };
  const latest = useRef(shown);
  latest.current = shown;
  const lp = useLongPress(onLongPress);
  const box = () => {
    const r = pad.current!.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  };
  const move = (clientX: number, clientY: number) => {
    const v = xyFromPoint(box(), clientX, clientY);
    setDrag(v);
    latest.current = v;
    onChange?.(v);
  };
  const end = () => {
    if (drag === undefined) return;
    setDrag(undefined);
    onTouch?.(false);
    onCommit?.(latest.current);
  };
  const text = `X ${pct(shown.x)}  Y ${pct(shown.y)}`;
  const at = puckAt(shown);
  return (
    <div className="cs-xy">
      <div
        ref={pad}
        className={`cs-xy__pad${drag !== undefined ? " is-active" : ""}`}
        role="group"
        tabIndex={0}
        data-ctl={ctl} data-sag-id={sagId}
        aria-label={`${label}, XY pad`}
        aria-description={`X ${pct(shown.x)} percent, Y ${pct(shown.y)} percent. Arrow keys move X, Shift with an arrow moves Y.`}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          lp.handlers.onPointerDown(e);
          onTouch?.(true);
          move(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          lp.handlers.onPointerMove(e);
          if (drag !== undefined) move(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          lp.handlers.onPointerUp();
          e.currentTarget.releasePointerCapture?.(e.pointerId);
          end();
        }}
        onPointerCancel={() => {
          lp.handlers.onPointerCancel();
          end();
        }}
        onContextMenu={lp.handlers.onContextMenu}
        onKeyDown={(e) => {
          if (isContextKey(e)) return lp.handlers.onKeyDown(e);
          const next = xyKey(shown, e.key, e.shiftKey, e.altKey);
          if (next === undefined) return;
          e.preventDefault();
          onChange?.(next);
          onCommit?.(next);
        }}
      >
        <i className="cs-xy__cross-x" style={{ top: `${at.top}%` }} />
        <i className="cs-xy__cross-y" style={{ left: `${at.left}%` }} />
        <i className="cs-xy__puck" style={{ left: `${at.left}%`, top: `${at.top}%` }} />
      </div>
      <div className="cs-xy__vals">
        <Tape size="s" ctl={`${ctl}.value`} onClick={onOpenValues} pressed={drag !== undefined} ariaLabel={`${label}: ${text}. Tap to type the two values.`}>
          {text}
        </Tape>
      </div>
    </div>
  );
}
