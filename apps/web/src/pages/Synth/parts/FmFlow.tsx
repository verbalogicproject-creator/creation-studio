// The FM synth's Flow plate: a small drawn map of how the three operators feed each other (the line widths follow the four depth knobs, live),
// and under it the operators as cards in signal order, M2 then M1 then C, with each depth knob sitting on the arrow it controls. The knobs are the
// same ports as everywhere (cables, macros and shapes reach them); this component only arranges them. The controls come from the layout map
// (layouts.ts FM_LAYOUT), found by parameter name.
import { Tape } from "../controls/Tape.tsx";
import type { ControlModel } from "../layouts.ts";
import type { Cap } from "../params.ts";
import { ParamControl, useShown } from "./ParamControl.tsx";

type Op = "c" | "m1" | "m2";
const OPS: { id: Op; name: string; role: string }[] = [
  { id: "m2", name: "M2", role: "modulator" },
  { id: "m1", name: "M1", role: "modulator" },
  { id: "c", name: "C", role: "carrier" },
];

/** A line's width for a depth shown on its own scale (0..max): 1.2 px at nothing, 6 px at full. */
export const lineWidth = (value: number, max: number) => 1.2 + 4.8 * Math.max(0, Math.min(1, value / max));

function FlowMap({ channelId, m1ToC, m2ToM1, m2ToC, feedback }: { channelId: string; m1ToC: ControlModel; m2ToM1: ControlModel; m2ToC: ControlModel; feedback: ControlModel }) {
  const a = useShown(channelId, m2ToM1), b = useShown(channelId, m1ToC), c = useShown(channelId, m2ToC), f = useShown(channelId, feedback);
  // feedback is a percent control (0..100); the others are 0..10
  const line = (v: number, max: number) => ({ strokeWidth: lineWidth(v, max), opacity: v > 0 ? 0.35 + 0.65 * Math.min(1, v / max) : 0.25, className: v > 0 ? "cs-fm__on" : "cs-fm__off" });
  const la = line(a, 10), lb = line(b, 10), lc = line(c, 10), lf = line(f, 100);
  return (
    <svg className="cs-fm__map" viewBox="0 0 320 100" role="img" aria-label="Operator routing" data-ctl={`panel.${channelId}.fm.map`}>
      <defs>
        <marker id="cs-fm-head" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0 0 L8 4 L0 8 z" fill="currentColor" />
        </marker>
      </defs>
      <path d="M 50 50 Q 160 -14 270 50" fill="none" strokeLinecap="round" markerEnd="url(#cs-fm-head)" data-ctl={`panel.${channelId}.fm.line.m2_to_c`} {...lc} />
      <path d="M 42 40 C 14 6 86 6 58 40" fill="none" strokeLinecap="round" markerEnd="url(#cs-fm-head)" data-ctl={`panel.${channelId}.fm.line.feedback`} {...lf} />
      <path d="M 68 66 L 142 66" fill="none" strokeLinecap="round" markerEnd="url(#cs-fm-head)" data-ctl={`panel.${channelId}.fm.line.m2_to_m1`} {...la} />
      <path d="M 178 66 L 252 66" fill="none" strokeLinecap="round" markerEnd="url(#cs-fm-head)" data-ctl={`panel.${channelId}.fm.line.m1_to_c`} {...lb} />
      {[50, 160, 270].map((x, i) => (
        <g key={x}>
          <circle cx={x} cy={66} r={17} className="cs-fm__node" />
          <text x={x} y={71} textAnchor="middle" className="cs-fm__label">
            {OPS[i]!.name}
          </text>
        </g>
      ))}
    </svg>
  );
}

function Card({ channelId, op, controls, cap }: { channelId: string; op: (typeof OPS)[number]; controls: Map<string, ControlModel>; cap: Cap }) {
  const names = [`${op.id}_ratio`, `${op.id}_fine`, `${op.id}_wave`];
  return (
    <div className="cs-fm__card" data-ctl={`panel.${channelId}.fm.op.${op.id}`}>
      <div className="cs-fm__cardhead">
        <Tape size="s">{op.name}</Tape>
        <span className="cs-fm__role">{op.role}</span>
      </div>
      <div className="cs-fm__ops">
        {names.map((n) => {
          const m = controls.get(n);
          return m === undefined ? null : <ParamControl key={n} channelId={channelId} model={m} cap={cap} />;
        })}
      </div>
    </div>
  );
}

function Link({ channelId, label, models, cap }: { channelId: string; label: string; models: (ControlModel | undefined)[]; cap: Cap }) {
  return (
    <div className="cs-fm__link" data-ctl={`panel.${channelId}.fm.link.${label.replace(/\W+/g, "_").toLowerCase()}`}>
      <span className="cs-fm__arrow" aria-hidden="true">
        ↓
      </span>
      <span className="cs-fm__linklabel">{label}</span>
      <div className="cs-fm__knobs">
        {models.map((m) => (m === undefined ? null : <ParamControl key={m.param} channelId={channelId} model={m} cap={cap} />))}
      </div>
    </div>
  );
}

export function FmFlow({ channelId, controls, cap }: { channelId: string; controls: ControlModel[]; cap: Cap }) {
  const by = new Map(controls.map((c) => [c.param, c]));
  const m1ToC = by.get("m1_index"), m2ToM1 = by.get("m2_to_m1"), m2ToC = by.get("m2_to_c"), feedback = by.get("feedback");
  return (
    <div className="cs-fm" data-ctl={`panel.${channelId}.fm`}>
      {m1ToC !== undefined && m2ToM1 !== undefined && m2ToC !== undefined && feedback !== undefined && <FlowMap channelId={channelId} m1ToC={m1ToC} m2ToM1={m2ToM1} m2ToC={m2ToC} feedback={feedback} />}
      <Card channelId={channelId} op={OPS[0]!} controls={by} cap={cap} />
      <Link channelId={channelId} label="M2 into M1 · M2 into C · feedback" models={[m2ToM1, m2ToC, feedback]} cap={cap} />
      <Card channelId={channelId} op={OPS[1]!} controls={by} cap={cap} />
      <Link channelId={channelId} label="M1 into C" models={[m1ToC]} cap={cap} />
      <Card channelId={channelId} op={OPS[2]!} controls={by} cap={cap} />
    </div>
  );
}
