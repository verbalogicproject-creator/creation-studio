// The Acid face, "the line" (IF, docs/design/instrument-spec.md): the glass shows the filter ride across one bar over the
// step lane (the song's pattern, edited right there: each edit is a note action, one undo); the deck holds the big four,
// accent and slide, the oscillator, the distortion and the level, with the envelope shapes folded away.
// "Play the line" auditions the pattern's notes through the bridge at the song's tempo.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { ParamBridge, PatternView } from "../../bridge.ts";
import type { FaceProps } from "../../faces.tsx";
import { Glass, Readout } from "../../kit/Glass.tsx";
import { KeyStrip, laneSteps, StepLane } from "../../kit/Instrument.tsx";
import { Knob } from "../../kit/Knob.tsx";
import { PresetStrip } from "../../kit/PresetStrip.tsx";
import { Segments } from "../../kit/Segments.tsx";
import { formatValue } from "../../kit/values.ts";
import { ACID_DIST_TYPES, ACID_WAVES } from "../../layouts/instruments.ts";
import { TINTS } from "../../manifest.ts";
import { GATE, hasNotes, lineOf, rideAt, ridePeak, rideNorm, sixteenth, tickPlan, type LineStep, type RideValues } from "./model.ts";

const W = 900, H = 170, TOP = 52, BOT = H - 12;
const NAMES = ["cutoff", "env_mod", "accent", "decay", "decay_sync", "bpm"] as const;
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

/** The pattern the instrument plays, live from the song. */
function usePattern(bridge: ParamBridge): PatternView | undefined {
  const ctx = bridge.context;
  const [view, setView] = useState<PatternView | undefined>(() => ctx?.pattern());
  useEffect(() => { if (!ctx) return; setView(ctx.pattern()); return ctx.subscribe(() => setView(ctx.pattern())); }, [ctx]);
  return view;
}

const ride = (v: Values): RideValues => ({ cutoff: v.cutoff, envMod: v.env_mod, accent: v.accent, decay: v.decay, decaySync: v.decay_sync });
const hz = (v: number) => formatValue(v, { unit: "Hz" });
const yHz = (f: number) => BOT - rideNorm(f) * (BOT - TOP);

/** Each tick schedules its successor using the latest tempo, including after a BPM edit. */
export function lineClock(tick: () => void, step: () => number): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const next = () => { tick(); timer = setTimeout(next, 1000 * step()); };
  next();
  return () => clearTimeout(timer);
}

export function AcidFace({ bridge, host, history }: FaceProps) {
  const { set, applied } = useValues(bridge);
  const view = usePattern(bridge);
  const steps: LineStep[] = lineOf(laneSteps(view));
  const step = sixteenth(set.bpm);
  const { points, marks } = rideAt(steps, ride(applied), step);
  const d = points.map(([x, f]) => `${(x * W).toFixed(1)} ${yHz(f).toFixed(1)}`).join(" L");
  const setText = `${hz(set.cutoff)} to ${hz(ridePeak(ride(set)))}`, appliedText = `${hz(applied.cutoff)} to ${hz(ridePeak(ride(applied)))}`;
  const slid = set.decay_sync > 0;

  // ---------- playing the line ----------
  const audition = bridge.capabilities.audition ? bridge.audition : undefined;
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(-1);
  const player = useRef<{ stop(): void } | undefined>(undefined);
  const latest = useRef({ steps, step }); latest.current = { steps, step };
  const stop = () => { player.current?.stop(); player.current = undefined; setPlaying(false); setNow(-1); };
  const play = () => {
    if (!audition) return;
    let i = -1, held: number | undefined, gate: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const { steps: line, step: len } = latest.current;
      i = (i + 1) % 16;
      const plan = tickPlan(line, i, held);
      if (gate) clearTimeout(gate);
      if (plan.offFirst !== undefined) audition.noteOff(plan.offFirst);
      if (plan.on) audition.noteOn(plan.on.pitch, 100, plan.on.accent);
      if (plan.offAfter !== undefined) audition.noteOff(plan.offAfter);
      held = plan.held;
      if (plan.gated && plan.on) { const p = plan.on.pitch; gate = setTimeout(() => { if (held === p) { audition.noteOff(p); held = undefined; } }, len * GATE * 1000); }
      setNow(i);
    };
    const stopClock = lineClock(tick, () => latest.current.step);
    player.current = { stop() { stopClock(); if (gate) clearTimeout(gate); if (held !== undefined) audition.noteOff(held); } };
    setPlaying(true);
  };
  useEffect(() => () => { player.current?.stop(); }, []);
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches; // a user setting, the same in every window

  return (
    <div className="pf pf-acid" data-face="acid" data-host={host} style={{ "--pf-tint": TINTS.instrument } as CSSProperties}>
      <div className="pf-face-head">
        <span className="pf-wordmark">Acid</span>
        <PresetStrip bridge={bridge} {...(history ?? {})} />
        <div className="pf-head-end">
          <button type="button" className="pf-key pf-play" aria-pressed={playing} disabled={!audition || !hasNotes(steps)}
            title={!audition ? "Start the audio to play the line" : !hasNotes(steps) ? "Click a step to add a note" : undefined}
            onClick={playing ? stop : play}>{playing ? "Stop" : "Play the line"}</button>
        </div>
      </div>
      <Glass tint={TINTS.instrument} label="Filter ride across one bar, over the pattern's sixteen steps">
        <div className="pf-ride">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
            aria-label={`Filter ride, one bar: ${setText}`}>
            {Array.from({ length: 15 }, (_, k) => k + 1).map((i) => <line key={i} className={`pf-ride-grid${i % 4 === 0 ? " is-strong" : ""}`} x1={i * W / 16} x2={i * W / 16} y1={0} y2={H} />)}
            <path className="pf-ride-fill" d={`M0 ${BOT} L${d} L${W} ${BOT} Z`} />
            <line className="pf-ride-cut" x1={0} x2={W} y1={yHz(applied.cutoff)} y2={yHz(applied.cutoff)} />
            <path className="pf-ride-line" d={`M${d}`} />
            {marks.map((i) => <circle key={i} className="pf-ride-peak" cx={i / 16 * W + 3} cy={yHz(points[i * 12]![1])} r={3.5} />)}
            {now >= 0 && !still && <line className="pf-ride-now" x1={(now + 0.5) / 16 * W} x2={(now + 0.5) / 16 * W} y1={0} y2={H} />}
          </svg>
          <div className="pf-ride-readout">
            <div className="pf-ride-what">Filter ride, one bar</div>
            <Readout large set={setText} {...(appliedText !== setText ? { applied: appliedText } : {})} />
          </div>
        </div>
        <div className="pf-lane-wrap">
          <StepLane bridge={bridge} />
          <div className="pf-lane-help">
            <span>{view ? `Pattern "${view.name}", read from the song; edits are song edits, one undo each` : "Add a pattern for this instrument in the song to edit its line here"}</span>
            <span>Accent: dot, slide: tie</span>
          </div>
        </div>
      </Glass>
      <div className="pf-deck pf-instrument-deck">
        <section className="pf-plate pf-big-four" aria-label="Filter">
          <Knob bridge={bridge} param="cutoff" label="Cutoff" size="L" />
          <Knob bridge={bridge} param="reso" label="Resonance" size="L" item={{ percent: true }} />
          <Knob bridge={bridge} param="env_mod" label="Env mod" size="L" item={{ percent: true }} />
          <Knob bridge={bridge} param="decay" label="Decay" size="L" disabled={slid} />
          <div className="pf-sync">
            <Knob bridge={bridge} param="decay_sync" label="Decay sync" />
            <span className="pf-legend pf-sync-note" aria-live="polite">{slid ? `${Number(set.decay_sync.toFixed(2))} sixteenth${set.decay_sync === 1 ? "" : "s"}` : "Free"}</span>
          </div>
        </section>
        <section className="pf-plate" aria-label="Accent and slide">
          <Knob bridge={bridge} param="accent" label="Accent" size="L" item={{ percent: true }} />
          <Knob bridge={bridge} param="slide_time" label="Slide" />
        </section>
      </div>
      <div className="pf-deck pf-instrument-deck">
        <section className="pf-plate" aria-label="Oscillator">
          <Segments bridge={bridge} param="wave" label="Wave" options={ACID_WAVES} glyphs={["saw", "square"]} />
          <Knob bridge={bridge} param="tune" label="Tune" />
        </section>
        <section className="pf-plate" aria-label="Distortion">
          <Segments bridge={bridge} param="dist_type" label="Distortion" options={ACID_DIST_TYPES} />
          <Knob bridge={bridge} param="drive" label="Drive" item={{ percent: true }} />
          <Knob bridge={bridge} param="dist_tone" label="Tone" item={{ percent: true }} />
        </section>
        <section className="pf-plate" aria-label="Output">
          <Knob bridge={bridge} param="level" label="Level" size="L" />
        </section>
      </div>
      <details className="pf-fold">
        <summary>Envelope shapes</summary>
        <div className="pf-deck pf-instrument-deck">
          <section className="pf-plate" aria-label="Envelope shapes">
            <Knob bridge={bridge} param="amp_attack" label="Amp attack" />
            <Knob bridge={bridge} param="amp_sustain" label="Amp sustain" item={{ percent: true }} />
            <Knob bridge={bridge} param="amp_release" label="Amp release" />
            <Knob bridge={bridge} param="fenv_attack" label="Filter attack" />
            <Knob bridge={bridge} param="fenv_sustain" label="Filter sustain" item={{ percent: true }} />
            <Knob bridge={bridge} param="fenv_release" label="Filter release" />
          </section>
        </div>
      </details>
      <KeyStrip bridge={bridge} from={36} octaves={2} />
    </div>
  );
}
