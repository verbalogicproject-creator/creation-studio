import { useState, type CSSProperties } from "react";
import {
  EnvelopeGraph, type FaceProps, Glass, KeyStrip, Knob, Latch, LITE_FILTERS, LITE_LFO_SHAPES, LITE_LFO_SYNC,
  LITE_LFO_TARGETS, LITE_OCTAVES, LITE_WAVES, PresetStrip, Readout, Segments, useParam, WaveGlyph, formatValue,
} from "@creation-studio/plugin-ui";
import { envelopeCutoff, filterCurvePath } from "./filter-curve.ts";

const WAVE_KINDS = ["saw", "pulse", "triangle", "sine"] as const;
const LFO_WAVES = ["sine", "triangle", "saw", "square", "pulse"] as const;

function LiteGlass({ bridge }: { bridge: FaceProps["bridge"] }) {
  const osc1 = useParam(bridge, "osc1_wave");
  const osc2 = useParam(bridge, "osc2_wave");
  const cutoff = useParam(bridge, "cutoff");
  const reso = useParam(bridge, "reso");
  const amount = useParam(bridge, "env_amount");
  const sustain = useParam(bridge, "fenv_sustain");
  const cutoffSet = cutoff.gesture ?? cutoff.base;
  const cutoffApplied = cutoff.applied;
  const resoSet = reso.gesture ?? reso.base;
  const amountSet = amount.gesture ?? amount.base;
  const sustainSet = sustain.gesture ?? sustain.base;
  const wave1 = WAVE_KINDS[Math.round(osc1.gesture ?? osc1.base)]!;
  const wave2 = WAVE_KINDS[Math.round(osc2.gesture ?? osc2.base)]!;
  const curve = filterCurvePath({ cutoff: cutoffSet, resonance: resoSet, envAmount: amountSet, envelope: sustainSet });
  const peak = envelopeCutoff(cutoffSet, amountSet, sustainSet);
  return <div className="pf-lite-glass" data-waves="2">
    <section className="pf-lite-waves" aria-label="Two oscillators">
      <div className="pf-lite-wave-card"><span>Oscillator 1</span><WaveGlyph kind={wave1} width={150} height={48} /></div>
      <div className="pf-lite-wave-card"><span>Oscillator 2</span><WaveGlyph kind={wave2} width={150} height={48} /></div>
    </section>
    <section className="pf-lite-filter-display" aria-label="Filter curve with envelope">
      <svg viewBox="0 0 400 166" role="img" aria-label={`Filter curve from ${formatValue(cutoffSet, { unit: "Hz" })} to ${formatValue(peak, { unit: "Hz" })}`}>
        {[.25, .5, .75].map((at) => <line key={at} className="pf-lite-grid" x1="0" x2="400" y1={166 * at} y2={166 * at} />)}
        <line className="pf-lite-cutoff-mark" x1={Math.log(cutoffSet / 40) / Math.log(18000 / 40) * 400} x2={Math.log(cutoffSet / 40) / Math.log(18000 / 40) * 400} y1="0" y2="166" />
        <path className="pf-lite-filter-curve" d={curve} />
      </svg>
      <Readout set={formatValue(cutoffSet, { unit: "Hz" })} {...(cutoffApplied !== undefined && Math.abs(cutoffApplied - cutoffSet) > 1e-8 ? { applied: formatValue(cutoffApplied, { unit: "Hz" }) } : {})} />
    </section>
    <section className="pf-lite-amp-graph" aria-label="Amplitude envelope">
      <span className="pf-lite-graph-title">Amplitude envelope</span>
      <EnvelopeGraph bridge={bridge} params={{ attack: "attack", hold: "hold", decay: "decay", sustain: "sustain", release: "release" }} title="Amplitude envelope" width={290} height={186} />
    </section>
  </div>;
}

export function LiteSynthFace({ bridge, host, history }: FaceProps) {
  const linked = useParam(bridge, "env_link");
  const envLinked = (linked.gesture ?? linked.base) >= .5;
  return <div className="pf pf-litesynth-face" data-face="litesynth" data-module="litesynth" data-host={host} style={{ "--pf-tint": "#4E4A5E" } as CSSProperties}>
    <div className="pf-face-head">
      <span className="pf-wordmark">Lite Synth</span>
      <PresetStrip bridge={bridge} {...(history ?? {})} />
    </div>
    <Glass tint="#4E4A5E" label="Lite Synth oscillator waves, filter curve, and envelope">
      <LiteGlass bridge={bridge} />
    </Glass>
    <div className="pf-lite-main-deck">
      <section className="pf-plate pf-lite-osc" aria-label="Oscillators">
        <Segments bridge={bridge} param="osc1_wave" label="Oscillator 1 wave" options={LITE_WAVES} glyphs={WAVE_KINDS} compact />
        <Segments bridge={bridge} param="osc2_wave" label="Oscillator 2 wave" options={LITE_WAVES} glyphs={WAVE_KINDS} compact />
        <Segments bridge={bridge} param="osc2_octave" label="Oscillator 2 octave" options={LITE_OCTAVES} />
        <Knob bridge={bridge} param="osc_mix" label="Osc mix" size="L" item={{ percent: true }} />
        <Knob bridge={bridge} param="osc2_detune" label="Oscillator 2 detune" size="S" item={{ unit: "cents" }} />
        <Knob bridge={bridge} param="pulse_width" label="Pulse width" size="S" item={{ percent: true }} />
        <Knob bridge={bridge} param="sub" label="Sub" size="S" item={{ percent: true }} />
      </section>
      <section className="pf-plate pf-lite-filter" aria-label="Filter">
        <Segments bridge={bridge} param="filter_type" label="Type" options={LITE_FILTERS} />
        <Knob bridge={bridge} param="cutoff" label="Cutoff" size="L" item={{ unit: "Hz", taper: "log" }} />
        <Knob bridge={bridge} param="reso" label="Resonance" size="L" item={{ percent: true }} />
        <Knob bridge={bridge} param="key_track" label="Key track" size="S" item={{ percent: true }} />
        <Knob bridge={bridge} param="env_amount" label="Env amount" size="S" item={{ unit: "Hz" }} />
      </section>
    </div>
    <div className="pf-lite-envelope-deck">
      <section className="pf-plate pf-lite-filter-envelope" aria-label="Filter envelope">
        <div className={envLinked ? "pf-lite-folded" : undefined}>
          <EnvelopeGraph bridge={bridge} params={{ attack: "fenv_attack", decay: "fenv_decay", sustain: "fenv_sustain", release: "fenv_release" }} title="Filter envelope" width={300} height={150} />
        </div>
        <Latch bridge={bridge} param="env_link" label="Follows amp" />
      </section>
      <section className="pf-plate pf-lite-timing" aria-label="Envelope timing">
        <Latch bridge={bridge} param="sync" label="Tempo sync" />
        <Knob bridge={bridge} param="sync_decay" label="Sync decay" size="S" item={{ percent: true }} />
        <Knob bridge={bridge} param="sync_release" label="Sync release" size="S" item={{ percent: true }} />
      </section>
    </div>
    <section className="pf-plate pf-lite-lfo" aria-label="Low frequency oscillator">
      <span className="pf-lite-lfo-name">Lfo</span>
      <Segments bridge={bridge} param="lfo_shape" label="Shape" options={LITE_LFO_SHAPES} glyphs={LFO_WAVES} compact />
      <Segments bridge={bridge} param="lfo_target" label="Moves" options={LITE_LFO_TARGETS} />
      <Segments bridge={bridge} param="lfo_sync" label="Sync" options={LITE_LFO_SYNC} />
      <Knob bridge={bridge} param="lfo_rate" label="Rate" size="S" item={{ unit: "Hz", taper: "log" }} />
      <Knob bridge={bridge} param="lfo_amount" label="Amount" size="S" item={{ percent: true }} />
      <Latch bridge={bridge} param="lfo_retrig" label="Retrigger" />
    </section>
    <section className="pf-plate pf-lite-output" aria-label="Output">
      <Knob bridge={bridge} param="level" label="Level" size="L" item={{ unit: "dB" }} />
      <Knob bridge={bridge} param="velocity" label="Velocity" size="S" item={{ percent: true }} />
      <Knob bridge={bridge} param="glide" label="Glide" size="S" item={{ unit: "s", taper: "log" }} />
      <Knob bridge={bridge} param="pan_spread" label="Pan spread" size="S" item={{ percent: true }} />
    </section>
    <KeyStrip bridge={bridge} from={48} />
  </div>;
}
