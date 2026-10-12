import type { ConnectionTarget } from "@creation-studio/synth";
// The knob. Drag up or down (full range over 200 px); a second finger held anywhere, or Shift,
// makes it fine; double tap resets; tapping the value tape (or Enter) opens number entry.
// role="slider" with the tape's text as aria-valuetext; arrows step, PageUp/PageDown move ten
// steps, Home/End go to the ends.
//
// The modulation ring and the automation dot are drawn from props; nothing feeds them yet.
import { useMemo, useState } from "react";
import { ContextSheet, type CtxItem } from "./ContextSheet.tsx";
import { DRAG_TRAVEL, formatParam, linearTaper, positionOf, type ParamSpec, type Taper } from "./logic.ts";
import { NumberEntry, type EntryPreset } from "./NumberEntry.tsx";
import { Tape } from "./Tape.tsx";
import { useValueControl } from "./useValueControl.ts";

export type KnobProps = {
  journeyTarget?: ConnectionTarget;
  /** data-ctl, e.g. "channel.bass.cutoff". The value tape is `<ctl>.value`. */
  ctl: string;
  sagId?: string;
  /** Shown above the dial and read out by screen readers. */
  label: string;
  value: number;
  spec: ParamSpec;
  size?: "sm" | "md" | "lg";
  taper?: Taper;
  disabled?: boolean;
  /** The range a modulator sweeps, in the parameter's units, and where it is now. Drawn as a green ring. Not wired yet. */
  modulation?: { min: number; max: number; live?: number; /** Every cable on it is the engine's (a note, a meter, the song): drawn grey and named, not evaluated by the page. */ engine?: boolean };
  /** Drawn as a white dot on the corner and an "A" before the value. Not wired yet. */
  automated?: boolean;
  /** A live value while dragging (goes to the engine). */
  onChange?: (value: number) => void;
  /** The value the gesture ended on (goes to the song). Once per gesture. */
  onCommit?: (value: number) => void;
  /** True while a finger or key is on the control. */
  onTouch?: (active: boolean) => void;
  /** Extra keys in the number-entry sheet beside Reset ("Snap to G1"). */
  entryPresets?: EntryPreset[];
  /** A press held for half a second (or the context-menu key): opens the control's menu. */
  onLongPress?: () => void;
  /**
   * The menu a long press (or a right click, or the context-menu key) opens: the items, or a function of what only the knob can do
   * (open number entry). The sheet is the knob's own; `onLongPress` runs as well.
   */
  menu?: CtxItem[] | ((api: { openEntry: () => void }) => CtxItem[]);
};

const SIZES = { sm: 44, md: 60, lg: 76 } as const;
const SWEEP = 270;
const START = -135;

/** A point on a circle of radius r around (32, 32), `deg` degrees clockwise from twelve o'clock. */
const at = (deg: number, r: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [32 + r * Math.sin(a), 32 - r * Math.cos(a)];
};

/** An arc along the dial from position p0 to p1 (0 to 1). */
function arc(p0: number, p1: number, r: number): string {
  const a0 = START + SWEEP * p0, a1 = START + SWEEP * p1;
  const [x0, y0] = at(a0, r), [x1, y1] = at(a1, r);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function Knob({ sagId, ctl, label, journeyTarget, value, spec, size = "md", taper: given, disabled = false, modulation, automated = false, onChange, onCommit, onTouch, entryPresets, onLongPress, menu }: KnobProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const taper = useMemo(() => given ?? linearTaper(spec), [given, spec]);
  const c = useValueControl({ report: { title: label, identity: ctl, target: journeyTarget }, spec, taper, value, disabled, axis: "y", travel: () => DRAG_TRAVEL, onChange, onCommit, onTouch, onLongPress: menu === undefined && onLongPress === undefined ? undefined : () => {
    onLongPress?.();
    if (menu !== undefined) setMenuOpen(true);
  } });
  const pos = positionOf(c.shown, spec, taper);
  const text = disabled ? "—" : formatParam(c.shown, spec, { fine: c.fine });
  const readout = formatParam(c.shown, spec);
  const px = SIZES[size];
  const mod = modulation === undefined ? undefined : { from: positionOf(modulation.min, spec, taper), to: positionOf(modulation.max, spec, taper), now: modulation.live === undefined ? undefined : positionOf(modulation.live, spec, taper) };
  const classes = ["cs-knob", `cs-knob--${size}`, c.active ? "is-active" : "", disabled ? "is-disabled" : "", c.fine ? "is-fine" : ""].filter(Boolean).join(" ");

  // The number-entry sheet is a portal, but React still bubbles its events to this component's
  // parents: it sits beside the drag surface, not inside it, so a press in the sheet can't start a drag.
  return (
    <>
    <div className={classes} {...c.surface} style={{ ["--knob" as string]: `${px}px` }}>
      <span className="cs-knob__name">
        {label}
        {modulation !== undefined && (
          <em className={`cs-knob__m${modulation.engine === true ? " cs-knob__m--engine" : ""}`} title={modulation.engine === true ? "Moved by the engine (not shown live yet)" : "Moved by a connection"}>
            {modulation.engine === true ? " engine" : " M"}
          </em>
        )}
      </span>
      <div
        className="cs-knob__fig"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        data-ctl={ctl} data-sag-id={sagId}
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={spec.min}
        aria-valuemax={spec.max}
        aria-valuenow={disabled ? undefined : c.shown}
        aria-valuetext={disabled ? "unavailable" : readout}
        aria-disabled={disabled || undefined}
        {...c.slider}
      >
        <svg width={px} height={px} viewBox="0 0 64 64" aria-hidden="true">
          <path className="cs-knob__track" d="M13.62 50.38 A26 26 0 1 1 50.38 50.38" pathLength={100} />
          <path className="cs-knob__value" d="M13.62 50.38 A26 26 0 1 1 50.38 50.38" pathLength={100} strokeDasharray={`${Math.max(pos, 0.004) * 100} 100`} />
          {mod !== undefined && (
            <>
              <path className={`cs-knob__mod${modulation?.engine === true ? " cs-knob__mod--engine" : ""}`} d={arc(Math.min(mod.from, mod.to), Math.max(mod.from, mod.to), 30)} />
              {mod.now !== undefined && <circle className="cs-knob__mod-dot" cx={at(START + SWEEP * mod.now, 30)[0]} cy={at(START + SWEEP * mod.now, 30)[1]} r="3.4" />}
            </>
          )}
          <circle className="cs-knob__cap" cx="32" cy="32" r="18" />
          <circle className="cs-knob__knurl" cx="32" cy="32" r="18" />
          <circle className="cs-knob__cap-in" cx="32" cy="32" r="12" />
          <line className="cs-knob__pointer" x1="32" y1="17" x2="32" y2="27" transform={`rotate(${START + SWEEP * pos} 32 32)`} />
        </svg>
        {automated && <i className="cs-auto-dot cs-knob__auto" aria-hidden="true" />}
      </div>
      <Tape size="s" ctl={`${ctl}.value`} onClick={c.openEntry} pressed={c.active} disabled={disabled} ariaLabel={`${label} ${disabled ? "unavailable" : readout}. Tap to type a value.`}>
        {automated && !disabled ? "A " : ""}
        {text}
        {c.fine && <small className="cs-knob__fine"> fine</small>}
      </Tape>
    </div>
    {menu !== undefined && <ContextSheet open={menuOpen} onClose={() => setMenuOpen(false)} ctl={`${ctl}.menu`} title={label} subtitle={text} items={!menuOpen ? [] : typeof menu === "function" ? menu({ openEntry: c.openEntry }) : menu} />}
    <NumberEntry open={c.entryOpen} ctl={ctl} title={label} subtitle="value" value={value} spec={spec} taper={taper} presets={entryPresets} onSet={c.setFromEntry} onClose={c.closeEntry} />
    </>
  );
}
