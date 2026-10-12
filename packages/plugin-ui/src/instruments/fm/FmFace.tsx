import { parameterAttributes, sagIds } from "../../kit/sag.ts";
import { useParameterReveal } from "../../kit/reveal.ts";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import {
  EnvelopeGraph, type FaceProps, FM_LFO_SHAPES, FM_LFO_TARGETS, FM_WAVES, Glass, KeyStrip, Knob, Latch,
  portAnchor, PresetStrip, type ParamBridge, RatioDrum, Readout, Segments, useParam, useViewKeydown, wavePath, formatValue,
} from "@creation-studio/plugin-ui";
import { FM_LINKS, beginLinkDrag, linkAppearance, nudgeLink } from "./link-map.ts";

type Operator = "m2" | "m1" | "c";

const OPERATOR_INFO: Record<Operator, { name: string; x: number; note: string; wave: "m2_wave" | "m1_wave" | "c_wave"; ratio: "m2_ratio" | "m1_ratio" | "c_ratio" }> = {
  m2: { name: "M2", x: 100, note: "Modulates M1 and C", wave: "m2_wave", ratio: "m2_ratio" },
  m1: { name: "M1", x: 300, note: "Modulates C", wave: "m1_wave", ratio: "m1_ratio" },
  c: { name: "C", x: 480, note: "The carrier: what you hear", wave: "c_wave", ratio: "c_ratio" },
};

const WAVE_KINDS = ["sine", "half", "abs", "pulse"] as const;
const LFO_WAVES = ["sine", "triangle", "saw", "square"] as const;

export function operatorEnvelope(operator: Operator) {
  return operator === "c"
    ? { attack: "attack", decay: "decay", sustain: "sustain", release: "release" }
    : { attack: `${operator}_a`, decay: `${operator}_d`, sustain: `${operator}_s`, release: `${operator}_r` };
}

function operatorTitle(operator: Operator) {
  return operator === "c" ? "C, the carrier: the note's volume" : `${OPERATOR_INFO[operator].name}: how its depth moves over the note`;
}

function LinkMap({ bridge, selected, onSelect }: { bridge: ParamBridge; selected: Operator; onSelect: (operator: Operator) => void }) {
  const [active, setActive] = useState<(typeof FM_LINKS)[number] | undefined>();
  const drags = useRef(new Map<number, ReturnType<typeof beginLinkDrag>>());
  const latest = useRef(drags.current);
  const face = useRef<HTMLDivElement>(null);
  const linkValues = [useParam(bridge, "m2_to_m1"), useParam(bridge, "m1_index"), useParam(bridge, "m2_to_c"), useParam(bridge, "feedback")];
  const ratios = [useParam(bridge, "m2_ratio"), useParam(bridge, "m1_ratio"), useParam(bridge, "c_ratio")];
  const waves = [useParam(bridge, "m2_wave"), useParam(bridge, "m1_wave"), useParam(bridge, "c_wave")];

  useEffect(() => () => { for (const drag of latest.current.values()) drag.cancel(); }, []);
  useViewKeydown(face, (event) => {
    if (event.key !== "Escape") return;
    for (const drag of latest.current.values()) drag.cancel();
    latest.current.clear();
  });

  const finish = (pointerId: number, cancel: boolean) => {
    const drag = drags.current.get(pointerId);
    if (!drag) return;
    drags.current.delete(pointerId);
    if (cancel) drag.cancel(); else void drag.commit();
  };
  const selectedLink = active ?? FM_LINKS[0]!;
  const selectedValue = linkValues[FM_LINKS.indexOf(selectedLink)]!;
  const setValue = selectedValue.gesture ?? selectedValue.base;
  const applied = selectedValue.applied;

  return <div ref={face} className="pf-fm-map-wrap">
    <svg className="pf-fm-map" viewBox="0 0 590 260" role="group" aria-label="Operator map: drag routing links up and down to set their depth">
      <defs><marker id="pf-fm-arrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="4.5" markerHeight="4.5" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="var(--pf-trace)" /></marker></defs>
      <line x1="512" y1="150" x2="560" y2="150" className="pf-fm-output" markerEnd="url(#pf-fm-arrow)" />
      <text className="pf-fm-output-label" x="548" y="172">Out</text>
      {FM_LINKS.map((link, index) => {
        const v = linkValues[index]!;
        const value = v.gesture ?? v.base;
        const appearance = linkAppearance(value, link.max);
        const valueText = link.param === "feedback" ? `${Math.round(value * 100)} %` : value.toFixed(1);
        return <g key={link.param} className={active?.param === link.param ? "is-active" : undefined}>
          <path {...parameterAttributes(bridge.address, link.param)} className="pf-fm-link-hit" d={link.path} data-port={portAnchor(bridge.address, link.param)} tabIndex={0} role="slider"
            aria-label={link.label} aria-valuemin={0} aria-valuemax={link.max} aria-valuenow={value}
            onPointerEnter={() => setActive(link)} onFocus={() => setActive(link)}
            onPointerDown={(event: PointerEvent<SVGPathElement>) => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              drags.current.set(event.pointerId, beginLinkDrag(bridge, link.param, link.max, event.clientY));
              setActive(link);
            }}
            onPointerMove={(event) => drags.current.get(event.pointerId)?.move(event.clientY, event.shiftKey)}
            onPointerUp={(event) => finish(event.pointerId, false)}
            onPointerCancel={(event) => finish(event.pointerId, true)}
            onLostPointerCapture={(event) => finish(event.pointerId, true)}
            onDoubleClick={() => { const param = bridge.spec.params.find((p) => p.name === link.param)!; void bridge.set(link.param, param.default); }}
            onWheel={(event) => { event.preventDefault(); void nudgeLink(bridge, link.param, link.max, event.deltaY < 0 ? 1 : -1, event.shiftKey); }}
            onKeyDown={(event: KeyboardEvent<SVGPathElement>) => {
              const direction = ({ ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 } as Record<string, -1 | 1>)[event.key];
              if (!direction) return;
              event.preventDefault();
              void nudgeLink(bridge, link.param, link.max, direction, event.shiftKey);
            }} />
          <path className="pf-fm-link" d={link.path} markerEnd="url(#pf-fm-arrow)" style={appearance} />
          <text className="pf-fm-link-value" x={link.x} y={link.y} textAnchor="middle">{valueText}</text>
          <text className="pf-fm-link-name" x={link.x} y={link.y + 14} textAnchor="middle">{link.label}</text>
        </g>;
      })}
      {(Object.keys(OPERATOR_INFO) as Operator[]).map((operator, index) => {
        const info = OPERATOR_INFO[operator];
        const ratio = ratios[index]!.gesture ?? ratios[index]!.base;
        const wave = waves[index]!.gesture ?? waves[index]!.base;
        const kind = WAVE_KINDS[Math.round(wave)]!;
        const choose = () => onSelect(operator);
        return <g data-sag-id={sagIds.face("operator", bridge.address, operator)} key={operator} className={`pf-fm-operator${selected === operator ? " is-selected" : ""}`} tabIndex={0} role="button"
          aria-label={`Operator ${info.name}, ratio ${ratio === 0 ? "one half" : ratio}`}
          onClick={choose} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(); } }}>
          <circle className="pf-fm-operator-body" cx={info.x} cy="150" r="32" />
          <text className="pf-fm-operator-name" x={info.x} y="148" textAnchor="middle">{info.name}</text>
          <text className="pf-fm-operator-ratio" x={info.x} y="166" textAnchor="middle">× {ratio === 0 ? "½" : Math.round(ratio)}</text>
          <path className="pf-fm-operator-wave" d={wavePath(kind, 26, 14)} transform={`translate(${info.x - 13} 190)`} />
        </g>;
      })}
    </svg>
    <div className="pf-fm-map-readout"><Readout set={`${selectedLink.label} ${selectedLink.param === "feedback" ? `${Math.round(setValue * 100)} %` : setValue.toFixed(1)}`} {...(applied !== undefined && Math.abs(applied - setValue) > 1e-8 ? { applied: selectedLink.param === "feedback" ? `${Math.round(applied * 100)} %` : applied.toFixed(1) } : {})} /></div>
  </div>;
}

function OperatorCard({ bridge, operator, selected, onSelect }: { bridge: ParamBridge; operator: Operator; selected: boolean; onSelect: (operator: Operator) => void }) {
  const info = OPERATOR_INFO[operator];
  return <section className={`pf-fm-operator-card${selected ? " is-selected" : ""}`} aria-label={`Operator ${info.name}`} onPointerDown={() => onSelect(operator)}>
    <div className="pf-fm-card-heading"><b>{info.name}</b><span>{info.note}</span></div>
    <div className="pf-fm-card-controls">
      <RatioDrum bridge={bridge} param={info.ratio} label="Ratio" />
      <Knob bridge={bridge} param={`${operator}_fine`} label="Fine" size="S" item={{ unit: "cents" }} />
      <Segments bridge={bridge} param={info.wave} label="Wave" options={FM_WAVES} glyphs={WAVE_KINDS} compact />
    </div>
  </section>;
}

export function FmFace({ bridge, host, history }: FaceProps) {
  const [selected, setSelected] = useState<Operator>("m1");
  useParameterReveal(bridge.address, (param) => { if (param.startsWith("m1_")) setSelected("m1"); else if (param.startsWith("m2_")) setSelected("m2"); else if (["attack", "hold", "decay", "sustain", "release"].includes(param)) setSelected("c"); });
  const env = operatorEnvelope(selected);
  const tone = useParam(bridge, "tone");
  const toneSet = tone.gesture ?? tone.base;
  const toneApplied = tone.applied;
  return <div className="pf pf-fm-face" data-face="fm" data-module="fm" data-host={host} style={{ "--pf-tint": "#4E4A5E" } as CSSProperties}>
    <div className="pf-face-head">
      <span className="pf-wordmark">FM</span>
      <PresetStrip bridge={bridge} {...(history ?? {})} />
    </div>
    <Glass tint="#4E4A5E" label="FM operator map">
      <div className="pf-fm-glass" data-operators="3" data-links="4">
        <LinkMap bridge={bridge} selected={selected} onSelect={setSelected} />
        <section className="pf-fm-envelope" aria-label={operatorTitle(selected)}>
          <div className="pf-fm-envelope-title">{operatorTitle(selected)}</div>
          <EnvelopeGraph bridge={bridge} params={env} title={`${operatorTitle(selected)} envelope`} width={330} height={206}
            ghosts={(Object.keys(OPERATOR_INFO) as Operator[]).filter((o) => o !== selected).map((o) => ({ params: operatorEnvelope(o), label: `${OPERATOR_INFO[o].name} envelope`, onSelect: () => setSelected(o) }))} />
        </section>
      </div>
    </Glass>
    <div className="pf-fm-operators">
      {(Object.keys(OPERATOR_INFO) as Operator[]).map((operator) => <OperatorCard key={operator} bridge={bridge} operator={operator} selected={selected === operator} onSelect={setSelected} />)}
    </div>
    <div className="pf-fm-deck-row">
      <section className="pf-plate pf-fm-voice" aria-label="Voice">
        <Latch bridge={bridge} param="mono" label="Mono" />
        <Latch bridge={bridge} param="unison" label="Unison" />
        <Knob bridge={bridge} param="detune" label="Detune" size="S" item={{ unit: "cents" }} />
        <Knob bridge={bridge} param="width" label="Width" size="S" item={{ percent: true }} />
        <Knob bridge={bridge} param="glide" label="Glide" size="S" item={{ unit: "s", taper: "log" }} />
      </section>
      <section className="pf-plate pf-fm-pitch" aria-label="Pitch">
        <Knob bridge={bridge} param="p_amount" label="Pitch env" size="L" item={{ unit: "st" }} />
        <Knob bridge={bridge} param="p_decay" label="Pitch decay" size="L" item={{ unit: "s", taper: "log" }} />
      </section>
      <section className="pf-plate pf-fm-tone" aria-label="Tone and output">
        <Knob bridge={bridge} param="tone" label="Tone" size="L" item={{ unit: "Hz", taper: "log" }} />
        <Knob bridge={bridge} param="vel_index" label="Velocity to depth" size="S" item={{ percent: true }} />
        <Knob bridge={bridge} param="keyscale" label="Key scale" size="S" item={{ percent: true }} />
        <Knob bridge={bridge} param="level" label="Level" size="S" item={{ unit: "dB" }} />
        <Readout set={formatValue(toneSet, { unit: "Hz" })} {...(toneApplied !== undefined && Math.abs(toneApplied - toneSet) > 1e-8 ? { applied: formatValue(toneApplied, { unit: "Hz" }) } : {})} />
      </section>
    </div>
    <section className="pf-plate pf-fm-lfo" aria-label="Low frequency oscillator">
      <span className="pf-fm-lfo-name">Lfo</span>
      <Segments bridge={bridge} param="lfo_shape" label="Shape" options={FM_LFO_SHAPES} glyphs={LFO_WAVES} compact />
      <Segments bridge={bridge} param="lfo_target" label="Moves" options={FM_LFO_TARGETS} />
      <Knob bridge={bridge} param="lfo_rate" label="Rate" size="S" item={{ unit: "Hz", taper: "log" }} />
      <Knob bridge={bridge} param="lfo_amount" label="Amount" size="S" item={{ percent: true }} />
    </section>
    <KeyStrip bridge={bridge} from={48} />
  </div>;
}
