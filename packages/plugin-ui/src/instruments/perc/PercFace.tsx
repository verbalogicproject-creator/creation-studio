import { useEffect, useMemo } from "react";
import type { FaceProps } from "@creation-studio/plugin-ui";
import { Glass, KeyStrip, Knob, Latch, Segments, PresetStrip, Readout, useParam } from "@creation-studio/plugin-ui/kit";
import { createGestureScope } from "../kick/gesture-scope.ts";
import { bankFrequencies, decaySeconds, envelopePath, frequencyX, PERC_MODELS, spectrumPath, type PercShape } from "./model.ts";

const GLYPHS = [
  "M3 14H25M5 12L14 4L23 12M14 2V17", // hat
  "M3 13H25M4 8L7 4L10 10L13 5L16 11L19 4L24 9", // noise hat
  "M4 7L20 3L24 11L8 15ZM7 17L9 15M18 17L20 14", // shaker
  "M3 11Q14 2 25 11Q14 16 3 11M14 3V18", // ride
  "M7 13Q8 3 14 3Q20 3 21 13ZM12 16H16", // bell
  "M4 15L4 8L7 8L7 3M10 14V4M15 14V2M20 14V5M24 16L19 12", // clap
  "M4 5Q14 1 24 5V14Q14 18 4 14ZM4 5Q14 10 24 5M7 9L10 15M21 9L18 15", // snare
  "M5 5Q14 1 23 5L21 15Q14 19 7 15ZM5 5Q14 11 23 5", // tom
].map((d, i) => <svg key={i} width="28" height="20" viewBox="0 0 28 20" className="pf-glyph" aria-hidden="true"><path d={d} /></svg>);

export function PercFace({ bridge: source, host, history }: FaceProps) {
  const scope = useMemo(() => createGestureScope(source), [source]);
  useEffect(() => () => scope.cancel(), [scope]);
  const bridge = scope.bridge;
  const model = useParam(bridge, "model"), decay = useParam(bridge, "decay"), tone = useParam(bridge, "tone"), tune = useParam(bridge, "tune"), metal = useParam(bridge, "metal");
  const sync = useParam(bridge, "sync"), share = useParam(bridge, "sync_decay"), bpm = useParam(bridge, "bpm");
  const frames = { model, decay, tone, tune, metal, sync, sync_decay: share, bpm };
  const shape = Object.fromEntries(Object.entries(frames).map(([p, v]) => [p, v.gesture ?? v.base])) as PercShape;
  const applied = Object.fromEntries(Object.entries(frames).map(([p, v]) => [p, v.applied ?? v.gesture ?? v.base])) as PercShape;
  const moved = Object.keys(frames).some((p) => shape[p as keyof PercShape] !== applied[p as keyof PercShape]);
  const modelName = PERC_MODELS[Math.round(shape.model)] ?? "Hat";
  const duration = (s: PercShape) => `${Math.round((decaySeconds(s) + 0.001) * 1000)} ms${s.sync ? " / 1⁄16" : ""}`;
  return <div className="pf pf-perc" data-face="perc" data-host={host}>
    <div className="pf-face-head"><span className="pf-wordmark">Hats and Perc</span><PresetStrip bridge={bridge} {...(history ?? {})} /></div>
    <Glass tint="#4E4A5E" label="Perc envelope and filter response preview">
      <div className="pf-perc-glass">
        <div className="pf-perc-summary"><span>{modelName}</span><Readout set={duration(shape)} applied={moved ? duration(applied) : undefined} /></div>
        <svg viewBox="0 0 760 218" role="img" aria-label={`${modelName} envelope and filter shape; static preview at full velocity`}>
          <text x="18" y="30">Envelope</text><text x="395" y="30">Filter response</text>
          {[55, 117, 180].map((y) => <path key={y} className="pf-perc-grid" d={`M18 ${y}H358M395 ${y}H735`} />)}
          <path data-curve="envelope" className="pf-perc-curve" d={envelopePath(shape)} />
          <path data-curve="spectrum" className="pf-perc-curve" d={spectrumPath(shape)} />
          {moved && <><path data-applied="envelope" className="pf-perc-curve is-applied" d={envelopePath(applied)} /><path data-applied="spectrum" className="pf-perc-curve is-applied" d={spectrumPath(applied)} /></>}
          {[0, 3, 4].includes(Math.round(shape.model)) && bankFrequencies(shape).map((hz, i) => <path key={i} className="pf-perc-partial" d={`M${frequencyX(hz)} 180v-20`} />)}
          <text x="18" y="205">0</text><text x="295" y="205">{duration(shape)}</text><text x="395" y="205">30 Hz</text><text x="687" y="205">20 kHz</text>
        </svg>
      </div>
    </Glass>
    <div className="pf-perc-models"><Segments bridge={bridge} param="model" label="Model" options={PERC_MODELS} icons={GLYPHS} compact /></div>
    <div className="pf-deck pf-perc-deck">
      <section className="pf-plate" aria-label="Body"><Knob bridge={bridge} param="tune" label="Tune" /><Knob bridge={bridge} param="decay" label="Decay" /><Knob bridge={bridge} param="tone" label="Tone" /></section>
      <section className="pf-plate" aria-label="Texture"><Knob bridge={bridge} param="metal" label="Metal" item={{ percent: true }} /><Knob bridge={bridge} param="snap" label="Snap" item={{ percent: true }} /><Knob bridge={bridge} param="noise_mix" label="Noise" item={{ percent: true }} /></section>
      <section className="pf-plate" aria-label="Timing"><Latch bridge={bridge} param="sync" label="1⁄16" /><Knob bridge={bridge} param="sync_decay" label="Step share" item={{ percent: true }} /><Knob bridge={bridge} param="choke_group" label="Choke group" /></section>
      <section className="pf-plate" aria-label="Output"><Knob bridge={bridge} param="pan_spread" label="Pan spread" item={{ percent: true }} /><Knob bridge={bridge} param="level" label="Level" /></section>
    </div>
    <KeyStrip bridge={bridge} />
  </div>;
}
