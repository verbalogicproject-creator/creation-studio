import type { ConnectionTarget } from "@creation-studio/synth";
// The fader: a coloured cap on a slot (the colour is the channel), the same value model, tap
// alternative and keyboard behaviour as the knob, and an optional stereo meter beside it.
//   vertical    the mixer strip fader: dB scale, track, meter, value on tape
//   horizontal  the Rack's mini fader (112 x 44) with the dB value as a 44 px button
// The default taper is the dB fader taper (0 is minus infinity, 0.8 is unity, 1 is +6); give a
// `taper` for anything else.
import { useMemo, useRef, useState } from "react";
import { ContextSheet, type CtxItem } from "./ContextSheet.tsx";
import { FADER_POINTS, dbTaper, formatParam, positionOf, type ParamSpec, type Taper } from "./logic.ts";
import { StereoMeter, type MeterRead } from "./Meter.tsx";
import { NumberEntry, type EntryPreset } from "./NumberEntry.tsx";
import { Tape } from "./Tape.tsx";
import { useValueControl } from "./useValueControl.ts";

export type FaderProps = {
  journeyTarget?: ConnectionTarget;
  /** data-ctl, e.g. "channel.bass.volume". The value tape or button is `<ctl>.value`. */
  ctl: string;
  sagId?: string;
  /** "Volume Bass": the spoken name. */
  label: string;
  value: number;
  spec: ParamSpec;
  /** The channel colour, as on the fader cap. */
  cap: "red" | "yellow" | "blue" | "white" | "green";
  orientation?: "vertical" | "horizontal";
  /** Vertical: height of the track column, in px. */
  height?: number;
  /** Vertical: draw the dB scale. */
  scale?: boolean;
  taper?: Taper;
  /** Peak levels for the stereo meter; without it there is no meter. */
  meter?: MeterRead;
  disabled?: boolean;
  /** A modulator's range, in the parameter's units: a green bar in the slot. Not wired yet. */
  modulation?: { min: number; max: number };
  /** A white dot on the cap. Not wired yet. */
  automated?: boolean;
  onChange?: (value: number) => void;
  onCommit?: (value: number) => void;
  onTouch?: (active: boolean) => void;
  /** The menu a long press, a right click or the context-menu key opens (see Knob). */
  menu?: CtxItem[] | ((api: { openEntry: () => void }) => CtxItem[]);
};

const CAP_V = 26;
const CAP_H = 22;
const DB_MARKS = [6, 0, -6, -12, -24];

export function Fader({ sagId, ctl, label, journeyTarget, value, spec, cap, orientation = "vertical", height = 220, scale = true, taper: given, meter, disabled = false, modulation, automated = false, onChange, onCommit, onTouch, menu }: FaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const taper = useMemo(() => given ?? dbTaper(FADER_POINTS), [given]);
  const vertical = orientation === "vertical";
  const surface = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);
  const [clipReset, setClipReset] = useState(0);
  const c = useValueControl({ report: { title: label, identity: ctl, target: journeyTarget },
    spec,
    taper,
    value,
    disabled,
    axis: vertical ? "y" : "x",
    travel: () => (vertical ? (surface.current?.clientHeight ?? height) - CAP_V : (surface.current?.clientWidth ?? 112) - CAP_H),
    onChange,
    onCommit,
    onTouch,
    onLongPress: menu === undefined ? undefined : () => setMenuOpen(true),
  });
  const pos = positionOf(c.shown, spec, taper);
  const text = disabled ? "—" : formatParam(c.shown, spec, { fine: c.fine });
  const readout = formatParam(c.shown, spec);
  const presets: EntryPreset[] | undefined =
    spec.unit === "dB" ? [{ label: "−∞", value: spec.min }, { label: "−12", value: -12 }, { label: "−6", value: -6 }, { label: "0 dB", value: 0 }, { label: "+3", value: 3 }] : undefined;
  const marks = DB_MARKS.filter((db) => db >= -24 && db <= spec.max);

  const slider = {
    role: "slider" as const,
    tabIndex: disabled ? -1 : 0,
    "data-ctl": ctl,
    "data-sag-id": sagId,
    "aria-label": label,
    "aria-orientation": vertical ? ("vertical" as const) : ("horizontal" as const),
    "aria-valuemin": spec.min,
    "aria-valuemax": spec.max,
    "aria-valuenow": disabled ? undefined : c.shown,
    "aria-valuetext": disabled ? "unavailable" : readout,
    "aria-disabled": disabled || undefined,
  };
  const classes = ["cs-fdr", vertical ? "cs-fdr--v" : "cs-fdr--h", c.active ? "is-active" : "", disabled ? "is-disabled" : "", c.fine ? "is-fine" : "", clipped ? "is-clip" : ""].filter(Boolean).join(" ");
  const modBar = modulation === undefined ? undefined : { from: positionOf(modulation.min, spec, taper), to: positionOf(modulation.max, spec, taper) };
  const menuSheet = menu === undefined ? null : <ContextSheet open={menuOpen} onClose={() => setMenuOpen(false)} ctl={`${ctl}.menu`} title={label} subtitle={text} items={!menuOpen ? [] : typeof menu === "function" ? menu({ openEntry: c.openEntry }) : menu} />;
  const entry = <NumberEntry open={c.entryOpen} ctl={ctl} title={label} subtitle="level" value={value} spec={spec} taper={taper} presets={presets} onSet={c.setFromEntry} onClose={c.closeEntry} />;

  if (!vertical) {
    return (
      <>
        <div className={classes} data-cap={cap} style={{ ["--cap" as string]: `var(--cs-cap-${cap})`, ["--pos" as string]: pos }}>
          <div ref={surface} className="cs-fdr__hf" {...slider} {...c.surface} {...c.slider}>
            <i className="cs-fdr__hslot" />
            {modBar !== undefined && <i className="cs-fdr__hmod" style={{ left: `calc(11px + ${Math.min(modBar.from, modBar.to)} * (100% - 22px))`, width: `calc(${Math.abs(modBar.to - modBar.from)} * (100% - 22px))` }} />}
            <i className="cs-fdr__hcap" style={{ left: `calc(11px + ${pos} * (100% - 22px))` }} />
            {automated && <i className="cs-auto-dot cs-fdr__auto" aria-hidden="true" />}
          </div>
          <button type="button" className="cs-fdr__db" data-ctl={`${ctl}.value`} data-tape="" disabled={disabled} aria-label={`${label} ${disabled ? "unavailable" : readout}. Tap to type a value.`} onClick={c.openEntry}>
            {automated && !disabled ? "A " : ""}
            {text}
          </button>
        </div>
        {entry}
        {menuSheet}
      </>
    );
  }

  return (
    <>
      <div className={classes} data-cap={cap} style={{ ["--cap" as string]: `var(--cs-cap-${cap})`, ["--pos" as string]: pos }}>
        {meter !== undefined && (
          <div className="cs-fdr__cliprow">
            <button type="button" className="cs-fdr__clip" data-ctl={`${ctl}.clip`} aria-label={clipped ? "Clipping. Tap to clear." : "No clipping"} onClick={() => setClipReset((n) => n + 1)}>
              <i />
              <span>{clipped ? "CLIP" : "OK"}</span>
            </button>
          </div>
        )}
        <div className="cs-fdr__body" style={{ height }}>
          {scale && (
            <div className="cs-fdr__scale" aria-hidden="true">
              {marks.map((db) => (
                <span key={db} style={{ bottom: `calc(${taper.toPos(db)} * (100% - ${CAP_V}px) + ${CAP_V / 2}px)` }}>
                  {db > 0 ? `+${db}` : db < 0 ? `−${-db}` : "0"}
                </span>
              ))}
            </div>
          )}
          <div ref={surface} className="cs-fdr__track" {...slider} {...c.surface} {...c.slider}>
            <i className="cs-fdr__slot" />
            {modBar !== undefined && <i className="cs-fdr__mod" style={{ bottom: `calc(${Math.min(modBar.from, modBar.to)} * (100% - ${CAP_V}px) + ${CAP_V / 2}px)`, height: `calc(${Math.abs(modBar.to - modBar.from)} * (100% - ${CAP_V}px))` }} />}
            <i className="cs-fdr__cap" style={{ bottom: `calc(${pos} * (100% - ${CAP_V}px))` }}>
              <i className="cs-fdr__groove" />
            </i>
            {automated && <i className="cs-auto-dot cs-fdr__auto" aria-hidden="true" />}
            {c.active && (
              <Tape size="s" className="cs-fdr__tip">
                {text}
              </Tape>
            )}
          </div>
          {meter !== undefined && <StereoMeter read={meter} resetKey={clipReset} onClipChange={setClipped} ctl={`${ctl}.meter`} />}
        </div>
        <Tape size="s" ctl={`${ctl}.value`} onClick={c.openEntry} pressed={c.active} disabled={disabled} ariaLabel={`${label} ${disabled ? "unavailable" : readout}. Tap to type a value.`}>
          {automated && !disabled ? "A " : ""}
          {text}
          {c.fine && <small className="cs-knob__fine"> fine</small>}
        </Tape>
      </div>
      {entry}
      {menuSheet}
    </>
  );
}
