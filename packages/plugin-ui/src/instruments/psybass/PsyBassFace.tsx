// The Psy Bass face, "the beat" (IF, docs/design/instrument-spec.md): the glass shows one beat of four sixteenths, the kick's
// ghost then three bass notes with the amp envelope (draggable handles) and the filter line on a log axis; the deck holds the
// oscillator, filter, filter envelope and amp. Every change goes through the ParamBridge, one undo step per gesture.
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import type { Gesture, ParamBridge } from "../../bridge.ts";
import type { FaceProps } from "../../faces.tsx";
import { Glass, Readout } from "../../kit/Glass.tsx";
import { KeyStrip, wavePath } from "../../kit/Instrument.tsx";
import { Knob } from "../../kit/Knob.tsx";
import { Latch } from "../../kit/Latch.tsx";
import { Segments } from "../../kit/Segments.tsx";
import { parameterAttributes } from "../../kit/sag.ts";
import { PresetStrip } from "../../kit/PresetStrip.tsx";
import { useViewKeydown } from "../../kit/realm.ts";
import { formatValue, trimNumber } from "../../kit/values.ts";
import { TINTS } from "../../manifest.ts";
import { PSYBASS_V2_WAVES } from "../../layouts/instruments.ts";
import { cutoffAt, envelopeWords, filterNorm, handleParams, handlePlaces, levelAt, moveHandle, sixteenth, stages, waveChoiceOf, waveChoiceWrites, WAVE_CHOICES, type Amp, type Filter, type HandleId } from "./model.ts";

const W = 920, H = 250, TOP = 78, BOT = H - 22, CELL = W / 4;
const NAMES = ["attack", "hold", "decay", "sustain", "release", "sync", "sync_decay", "sync_release", "cutoff", "env_amount", "env_link", "fenv_attack", "fenv_hold", "filter_decay", "wave", "pulse_width", "supersaw", "v2_on", "bpm"] as const;
type Values = Record<(typeof NAMES)[number], number>;

/** The set values (a gesture's value while one is open) and what the engine applies (a cable moving a parameter). */
function useValues(bridge: ParamBridge): { set: Values; applied: Values } {
  const read = () => {
    const set = {} as Values, applied = {} as Values;
    for (const n of NAMES) { const v = bridge.get(n); set[n] = v.gesture ?? v.base; applied[n] = v.applied ?? v.gesture ?? v.base; }
    return { set, applied };
  };
  const [vals, setVals] = useState(read);
  useEffect(() => { setVals(read()); return bridge.subscribe((c) => { if (c.some((n) => (NAMES as readonly string[]).includes(n))) setVals(read()); }); }, [bridge]); // eslint-disable-line react-hooks/exhaustive-deps
  return vals;
}

const ampOf = (v: Values): Amp => ({ attack: v.attack, hold: v.hold, decay: v.decay, sustain: v.sustain, release: v.release, sync: v.sync >= 0.5, syncDecay: v.sync_decay, syncRelease: v.sync_release });
const filterOf = (v: Values): Filter => ({ cutoff: v.cutoff, amount: v.env_amount, link: v.env_link >= 0.5, attack: v.fenv_attack, hold: v.fenv_hold, decay: v.filter_decay });

const HANDLES: { id: HandleId; label: string }[] = [
  { id: "attack", label: "Attack" }, { id: "hold", label: "Hold" }, { id: "decay", label: "Decay and sustain" }, { id: "release", label: "Release" },
];

export function PsyBassFace({ bridge, host, history }: FaceProps) {
  const { set, applied } = useValues(bridge);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: HandleId; g: Gesture; from: Amp } | undefined>(undefined);
  const specs = bridge.spec.params;
  const limits = (p: string): readonly [number, number] => { const s = specs.find((x) => x.name === p)!; return [s.min, s.max]; };

  const locked = set.sync >= 0.5;
  const step = sixteenth(set.bpm);
  const amp = ampOf(applied), setAmp = ampOf(set), filt = filterOf(applied);
  const st = stages(amp, step);
  const X = (t: number, k = 1) => k * CELL + (t / step) * CELL;
  const Y = (l: number) => BOT - l * (BOT - TOP);

  // The first note's curve, and its echoes in the third and fourth sixteenths (drawn dimmer).
  const SAMPLES = 120;
  const envPts = (k: number) => Array.from({ length: SAMPLES + 1 }, (_, i) => { const t = i / SAMPLES * step; return `${X(t, k).toFixed(1)} ${Y(levelAt(t, st)).toFixed(1)}`; });
  const filtPts = (k: number) => Array.from({ length: SAMPLES + 1 }, (_, i) => { const t = i / SAMPLES * step; return `${X(t, k).toFixed(1)} ${Y(filterNorm(cutoffAt(t, filt, st))).toFixed(1)}`; });
  const main = envPts(1);
  const kick = Array.from({ length: 60 }, (_, i) => { const t = i / 59; return `${(t * CELL).toFixed(1)} ${(BOT - (BOT - TOP) * 0.95 * Math.exp(-t * 3.2)).toFixed(1)}`; });
  const places = handlePlaces(amp, step);

  const local = (e: { clientX: number; clientY: number }) => {
    const b = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - b.left) / b.width * W, y: (e.clientY - b.top) / b.height * H };
  };
  const start = (id: HandleId) => (e: PointerEvent<SVGGElement>) => {
    e.stopPropagation(); e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { id, g: bridge.begin(handleParams(id, locked)), from: setAmp };
  };
  const move = (e: PointerEvent<SVGGElement>) => {
    const d = drag.current; if (!d) return;
    const p = local(e);
    const out = moveHandle(d.id, (p.x - CELL) / CELL * step, (BOT - p.y) / (BOT - TOP), setAmp, step, limits, e.shiftKey ? 0.1 : 1, d.from);
    for (const [k, v] of Object.entries(out)) d.g.set(k, v);
  };
  const end = () => { const d = drag.current; drag.current = undefined; if (d) void d.g.commit(); };
  const cancel = () => { drag.current?.g.cancel(); drag.current = undefined; };
  useViewKeydown(svg, (e) => { if (e.key === "Escape" && drag.current) cancel(); });

  /** A key on a handle: arrows move it (Shift for fine), one step each. Up and down on the decay handle set sustain. */
  const keys = (id: HandleId) => (e: KeyboardEvent<SVGGElement>) => {
    const dx = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0, dy = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    const unit = e.shiftKey ? 0.005 : 0.03;
    const at = handlePlaces(setAmp, step)[id];
    const out = moveHandle(id, at.t + dx * unit * step * 4, at.level + (id === "decay" ? dy * unit : 0), setAmp, step, limits);
    const g = bridge.begin(handleParams(id, locked));
    for (const [k, v] of Object.entries(out)) g.set(k, v);
    void g.commit();
  };
  const reset = (id: HandleId) => {
    const g = bridge.begin(handleParams(id, locked));
    for (const n of handleParams(id, locked)) g.set(n, specs.find((x) => x.name === n)!.default);
    void g.commit();
  };

  // The readout: the set words, with what the engine applies beside them when a cable moves a stage.
  const time = (s: number) => formatValue(s, { unit: "s" });
  const setWords = envelopeWords(setAmp, time), appliedWords = envelopeWords(amp, time);
  const bpm = trimNumber(Math.round(set.bpm * 10) / 10);

  const dim = set.env_link >= 0.5;
  const v2off = set.v2_on < 0.5;
  // One gesture writes the three parameters a waveform segment touches, so it is one undo step.
  const pickWave = (i: number) => {
    const writes = waveChoiceWrites(i), g = bridge.begin(Object.keys(writes));
    for (const [k, v] of Object.entries(writes)) g.set(k, v);
    void g.commit();
  };
  return (
    <div className="pf pf-psybass" data-face="psybass" data-host={host} style={{ "--pf-tint": TINTS.instrument } as CSSProperties}>
      <div className="pf-face-head">
        <span className="pf-wordmark">Psy Bass</span>
        <PresetStrip bridge={bridge} {...(history ?? {})} />
        <div className="pf-head-end">
          <Latch bridge={bridge} param="sync" label="Lock to beat" />
          <span className="pf-chip">{locked ? `One sixteenth at ${bpm} BPM is ${Math.round(step * 1000)} ms` : "Free: times in seconds"}</span>
        </div>
      </div>
      <Glass tint={TINTS.instrument} label="One beat: the kick, then three bass notes">
        <div className="pf-beat">
          <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="group" aria-label="One beat: the kick, then three bass notes with their envelope">
            {[1, 2, 3].map((i) => <line key={`v${i}`} className="pf-beat-grid is-strong" x1={i * CELL} x2={i * CELL} y1={0} y2={H} />)}
            {[1, 2, 3].map((i) => <line key={`h${i}`} className="pf-beat-grid" x1={0} x2={W} y1={TOP + (BOT - TOP) * i / 4} y2={TOP + (BOT - TOP) * i / 4} />)}
            {["Kick (ducks the bass)", "Bass, sixteenth 2", "Bass, sixteenth 3", "Bass, sixteenth 4"].map((t, i) => <text key={t} className={`pf-beat-label${i === 0 ? " is-kick" : ""}`} x={i * CELL + 10} y={H - 8}>{t}</text>)}
            <path className="pf-beat-kick" d={`M0 ${BOT} L${kick.join(" L")} L${CELL} ${BOT} Z`} />
            <path className="pf-beat-kick-line" d={`M${kick.join(" L")}`} />
            <line className="pf-beat-trace" x1={12} x2={34} y1={22} y2={22} /><text className="pf-beat-label" x={40} y={26}>Amp</text>
            <line className="pf-beat-filt" x1={76} x2={98} y1={22} y2={22} /><text className="pf-beat-label" x={104} y={26}>Filter, 40 Hz to 8 kHz</text>
            {[2, 3].map((k) => { const e = envPts(k); return <g key={k}><path className="pf-beat-echo-fill" d={`M${k * CELL} ${BOT} L${e.join(" L")} L${(k + 1) * CELL} ${BOT} Z`} /><path className="pf-beat-echo" d={`M${e.join(" L")}`} /></g>; })}
            <path className="pf-beat-fill" d={`M${CELL} ${BOT} L${main.join(" L")} L${2 * CELL} ${BOT} Z`} />
            <path className="pf-beat-filt" d={`M${[1, 2, 3].map((k) => filtPts(k).join(" L")).join(" M")}`} />
            <path className="pf-beat-trace" d={`M${main.join(" L")}`} />
            {HANDLES.map(({ id, label }) => {
              const at = places[id], x = X(at.t), y = Y(at.level) - (id === "hold" ? 10 : 0);
              return <g key={id} className="pf-beat-handle" data-handle={id} tabIndex={0} role="slider" aria-label={label}
                aria-valuetext={id === "attack" ? time(set.attack) : id === "hold" ? time(set.hold) : id === "decay" ? `${locked ? `${Math.round(set.sync_decay * 100)} %` : time(set.decay)}, sustain ${Math.round(set.sustain * 100)} %` : locked ? `${Math.round(set.sync_release * 100)} %` : time(set.release)}
                onPointerDown={start(id)} onPointerMove={move} onPointerUp={end} onPointerCancel={cancel} onDoubleClick={() => reset(id)} onKeyDown={keys(id)}>
                <circle className="pf-beat-hit" cx={x} cy={y} r={16} /><circle className="pf-beat-dot" cx={x} cy={y} r={7} />
              </g>;
            })}
          </svg>
          <div className="pf-beat-readout">
            <div className="pf-beat-what">{locked ? "Locked to the beat" : "Free envelope"}</div>
            <Readout large set={setWords} {...(appliedWords !== setWords ? { applied: appliedWords } : {})} />
          </div>
        </div>
      </Glass>
      <div className="pf-deck pf-instrument-deck">
        <section className="pf-plate" aria-label="Oscillator">
          <div className="pf-col">
            <span className="pf-legend">Wave</span>
            <div className="pf-osc-well"><svg viewBox="0 0 104 44" role="img" aria-label={`Wave: saw to pulse, ${Math.round(applied.wave * 100)} %, pulse width ${Math.round(applied.pulse_width * 100)} %`}><path d={wavePath("morph", 104, 44, applied.pulse_width, applied.wave)} /></svg></div>
          </div>
          <div className="pf-col">
            <Segments label="Waveform" options={WAVE_CHOICES} sag={parameterAttributes(bridge.address, "wave")} index={waveChoiceOf(set.wave, set.pulse_width, set.supersaw)} onSelect={pickWave} />
            <div className="pf-row">
              <Knob bridge={bridge} param="wave" label="Saw to pulse" item={{ percent: true }} />
              <Knob bridge={bridge} param="pulse_width" label="Pulse width" item={{ percent: true }} />
              <Knob bridge={bridge} param="supersaw" label="Super-saw" item={{ percent: true }} />
              <Knob bridge={bridge} param="super_detune" label="Detune" />
              <Knob bridge={bridge} param="super_voices" label="Voices" />
              <Knob bridge={bridge} param="sub" label="Sub" item={{ percent: true }} />
              <Knob bridge={bridge} param="slide_time" label="Slide" item={{ taper: "log" }} />
            </div>
          </div>
        </section>
        <section className="pf-plate pf-voice2" aria-label="Voice 2" data-off={v2off ? "true" : undefined}>
          <div className="pf-col">
            <Latch bridge={bridge} param="v2_on" label="Voice 2" />
            <Segments bridge={bridge} param="v2_wave" label="Wave" options={PSYBASS_V2_WAVES} disabled={v2off} />
          </div>
          <Knob bridge={bridge} param="v2_semi" label="Semitones" disabled={v2off} />
          <Knob bridge={bridge} param="v2_fine" label="Fine" disabled={v2off} />
          <Knob bridge={bridge} param="v2_level" label="Level" disabled={v2off} />
          <Knob bridge={bridge} param="v2_cutoff" label="Cutoff" size="L" disabled={v2off} />
          <Knob bridge={bridge} param="v2_reso" label="Resonance" item={{ percent: true }} disabled={v2off} />
          <Knob bridge={bridge} param="v2_env_amount" label="Env amount" disabled={v2off} />
          <Knob bridge={bridge} param="v2_drive" label="Drive" item={{ percent: true }} disabled={v2off} />
        </section>
        <section className="pf-plate" aria-label="Filter">
          <Knob bridge={bridge} param="cutoff" label="Cutoff" size="L" />
          <Knob bridge={bridge} param="reso" label="Resonance" size="L" item={{ percent: true }} />
          <Knob bridge={bridge} param="drive" label="Drive" item={{ percent: true }} />
        </section>
        <section className="pf-plate" aria-label="Filter envelope">
          <Knob bridge={bridge} param="env_amount" label="Amount" />
          <Latch bridge={bridge} param="env_link" label="Follows amp" />
          <Knob bridge={bridge} param="fenv_attack" label="Attack" item={{ taper: "log" }} disabled={dim} />
          <Knob bridge={bridge} param="fenv_hold" label="Hold" disabled={dim} />
          <Knob bridge={bridge} param="filter_decay" label="Decay" item={{ taper: "log" }} disabled={dim} />
        </section>
        <section className="pf-plate" aria-label="Amp and output">
          <Knob bridge={bridge} param="sustain" label="Sustain" item={{ percent: true }} />
          <Knob bridge={bridge} param="level" label="Level" size="L" />
        </section>
      </div>
      <KeyStrip bridge={bridge} from={28} octaves={2} />
    </div>
  );
}
