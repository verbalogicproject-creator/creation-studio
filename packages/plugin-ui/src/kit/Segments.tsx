import { parameterAttributes } from "./sag.ts";
import { useRef, type ReactNode } from "react";
import type { ParamBridge } from "../bridge.ts";
import { choiceIndex, commitChoice } from "./controls.ts";
import { ParamMenu } from "./ParamMenu.tsx";
import { Port } from "./Port.tsx";
import { WaveGlyph, type WaveKind } from "./Instrument.tsx";
import { isModulated, specOfParam, stateProps, useParam, type ForcedState } from "./state.ts";

/** More than this many options wrap into two rows. */
export const WRAP_AFTER = 5;

type Common = {
  sag?: ReturnType<typeof parameterAttributes>;
  label: string; options: readonly string[]; state?: ForcedState; disabled?: boolean;
  /** Draw each option's waveform before (or, with `compact`, instead of) its name; the name stays the accessible label. */
  glyphs?: readonly WaveKind[]; icons?: readonly ReactNode[]; compact?: boolean;
};

/**
 * A recessed track; the active segment is a raised plate with an amber legend. It replaces every native select. Driven by
 * a stepped parameter (option i is the value min + i * step), or by `index` and `onSelect`. Radio semantics: one tab stop,
 * arrow keys move and choose.
 */
export function Segments(props: Common & ({ bridge: ParamBridge; param: string } | { index: number; onSelect: (i: number) => void })) {
  if ("bridge" in props) return <BoundSegments {...props} />;
  return <SegmentsView sag={props.sag} label={props.label} options={props.options} index={props.index} disabled={props.disabled ?? false} modulated={false} state={props.state} onSelect={props.onSelect} glyphs={props.glyphs} icons={props.icons} compact={props.compact} />;
}

function BoundSegments({ bridge, param, label, options, state, disabled, glyphs, icons, compact }: Common & { bridge: ParamBridge; param: string }) {
  const spec = specOfParam(bridge, param);
  const v = useParam(bridge, param);
  const index = choiceIndex(spec.min, spec.step, v.gesture ?? v.base);
  return (
    <ParamMenu bridge={bridge} param={param}><SegmentsView sag={parameterAttributes(bridge.address, param)} label={label} options={options} index={index} disabled={disabled || !spec.caps.editable} modulated={isModulated(v)} state={state} glyphs={glyphs} icons={icons} compact={compact}
      onSelect={(i) => { void commitChoice(bridge, param, i); }}
      port={<Port address={bridge.address} param={param} cabled={(v.modulation?.cables ?? 0) > 0} />} /></ParamMenu>
  );
}

function SegmentsView({ sag, label, options, index, disabled, modulated, state, onSelect, port, glyphs, icons, compact }: { sag?: ReturnType<typeof parameterAttributes>; label: string; options: readonly string[]; index: number; disabled: boolean; modulated: boolean; state?: ForcedState; onSelect: (i: number) => void; port?: React.ReactNode; glyphs?: readonly WaveKind[]; icons?: readonly ReactNode[]; compact?: boolean }) {
  const sp = stateProps("pf-segments", state, disabled, modulated);
  const ref = useRef<HTMLDivElement>(null);
  const rows = options.length > WRAP_AFTER && !compact ? 2 : 1;
  // A host may set a value between the face's preset keys (Length, for example).
  const active = index < 0 ? -1 : Math.min(options.length - 1, index);
  const move = (to: number) => {
    const i = (to + options.length) % options.length;
    onSelect(i);
    ref.current?.querySelectorAll<HTMLElement>('[role="radio"]')[i]?.focus();
  };
  return (
    <div className="pf-seg-field">
      <span className="pf-legend">{label}{port}</span>
      <div {...sp} {...sag} ref={ref} role="radiogroup" aria-label={label} data-rows={rows}
        onKeyDown={disabled ? undefined : (e) => {
          const k = e.key;
          if (k === "ArrowRight" || k === "ArrowDown") { e.preventDefault(); move(active + 1); }
          else if (k === "ArrowLeft" || k === "ArrowUp") { e.preventDefault(); move((active < 0 ? 0 : active) - 1); }
        }}>
        {options.map((name, i) => (
          <button key={i} type="button" role="radio" aria-checked={i === active} tabIndex={i === (active < 0 ? 0 : active) ? 0 : -1} className={`pf-seg${i === active ? " is-on" : ""}${glyphs?.[i] || icons?.[i] ? " has-glyph" : ""}`}
            aria-label={(glyphs?.[i] || icons?.[i]) && compact ? name : undefined} title={(glyphs?.[i] || icons?.[i]) && compact ? name : undefined}
            onClick={disabled ? undefined : () => onSelect(i)}>{icons?.[i]}{glyphs?.[i] && <WaveGlyph kind={glyphs[i]!} />}{!(compact && (glyphs?.[i] || icons?.[i])) && name}</button>
        ))}
      </div>
    </div>
  );
}
