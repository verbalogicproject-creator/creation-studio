import { sagIds } from "../../kit/sag.ts";
import { useParameterReveal } from "../../kit/reveal.ts";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { FaceProps, ParamBridge } from "@creation-studio/plugin-ui";
import { Glass, Readout, KeyStrip, noteName, Knob, Latch, Meter, PresetStrip, Segments, useAnalysisFeed, meterNorm, useParam, formatValue } from "@creation-studio/plugin-ui/kit";
import { auditionPad, choosePadSample, clearPad, copyPad, padNote, padParam, waveformPath, type DrumKitMedia, type DrumPadMedia } from "./model.ts";
import { createGestureScope } from "../kick/gesture-scope.ts";

export type DrumKitFaceProps = FaceProps & { media?: DrumKitMedia };

function Pad({ bridge, pad, media, selected, onSelect }: { bridge: ParamBridge; pad: number; media?: DrumPadMedia; selected: boolean; onSelect: () => void }) {
  const start = useParam(bridge, padParam(pad, "start")), end = useParam(bridge, padParam(pad, "end"));
  const reverse = useParam(bridge, padParam(pad, "reverse")), mute = useParam(bridge, padParam(pad, "mute"));
  const trace = useMemo(() => waveformPath(media?.waveform), [media?.waveform]);
  const muted = (mute.gesture ?? mute.base) >= 0.5;
  const backwards = (reverse.gesture ?? reverse.base) >= 0.5;
  const a = start.gesture ?? start.base, b = end.gesture ?? end.base;
  const key = (e: KeyboardEvent<HTMLButtonElement>) => {
    const direction = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 } as Record<string, number>)[e.key];
    if (direction) { e.preventDefault(); const parent = e.currentTarget.parentElement; parent?.querySelector<HTMLButtonElement>(`[data-pad="${(pad - 1 + direction + 8) % 8 + 1}"]`)?.click(); parent?.querySelector<HTMLButtonElement>(`[data-pad="${(pad - 1 + direction + 8) % 8 + 1}"]`)?.focus(); }
  };
  return <button data-sag-id={sagIds.face("pad", bridge.address, pad)} type="button" className={`pf-drumkit-pad${selected ? " is-selected" : ""}${muted ? " is-muted" : ""}`} data-pad={pad} aria-pressed={selected} aria-label={`Pad ${pad}, ${media?.name ?? "sample name unavailable"}, ${noteName(padNote(pad))}${muted ? ", muted" : ""}`} onClick={onSelect} onKeyDown={key}>
    <span className="pf-drumkit-pad-head"><span>Pad {pad}</span><span>{noteName(padNote(pad))}</span></span>
    <svg className="pf-drumkit-wave" viewBox="0 0 196 54" role="img" aria-label={trace ? `Pad ${pad} waveform` : `Pad ${pad}: waveform unavailable`}>
      <line className="pf-drumkit-baseline" x1={2} x2={194} y1={27} y2={27} />
      {trace && <><path className="pf-drumkit-wave-path" d={trace} />
        <rect className="pf-drumkit-outside" x={2} y={2} width={a * 192} height={50} /><rect className="pf-drumkit-outside" x={2 + b * 192} y={2} width={(1 - b) * 192} height={50} />
        <line className="pf-drumkit-region" x1={2 + a * 192} x2={2 + a * 192} y1={2} y2={52} /><line className="pf-drumkit-region" x1={2 + b * 192} x2={2 + b * 192} y1={2} y2={52} />
        {start.applied !== undefined && <line className="pf-drumkit-region is-applied" x1={2 + start.applied * 192} x2={2 + start.applied * 192} y1={2} y2={52} />}
        {end.applied !== undefined && <line className="pf-drumkit-region is-applied" x1={2 + end.applied * 192} x2={2 + end.applied * 192} y1={2} y2={52} />}
      </>}
    </svg>
    <span className="pf-drumkit-sample-name">{media?.name ?? "Sample name unavailable"}</span>
    <span className="pf-drumkit-pad-status">{trace ? backwards ? "Reverse" : "Forward" : "Waveform unavailable"}{muted ? ", muted" : ""}</span>
  </button>;
}

/** Re-mounted on selection: kit hooks always begin with the selected pad's values. */
function PadDeck({ bridge: source, pad }: { bridge: ParamBridge; pad: number }) {
  const scope = useMemo(() => createGestureScope(source), [source]);
  const bridge = scope.bridge;
  useEffect(() => () => scope.cancel(), [scope]);
  const p = (field: Parameters<typeof padParam>[1]) => padParam(pad, field);
  const start = useParam(bridge, p("start")), end = useParam(bridge, p("end"));
  const region = `${formatValue(start.gesture ?? start.base, { percent: true })} to ${formatValue(end.gesture ?? end.base, { percent: true })}`;
  const applied = start.applied === undefined && end.applied === undefined ? undefined : `${formatValue(start.applied ?? start.gesture ?? start.base, { percent: true })} to ${formatValue(end.applied ?? end.gesture ?? end.base, { percent: true })}`;
  return <>
    <div className="pf-drumkit-region-readout"><span className="pf-legend">Pad {pad} region</span><Readout set={region} applied={applied} /></div>
    <div className="pf-deck pf-drumkit-deck" data-selected-pad={pad}>
      <section className="pf-plate" aria-label={`Pad ${pad} sound`}><Knob bridge={bridge} param={p("tune")} label="Tune" size="L" /><Knob bridge={bridge} param={p("decay")} label="Decay" /><Knob bridge={bridge} param={p("cutoff")} label="Filter" size="L" /><Knob bridge={bridge} param={p("level")} label="Level" size="L" /><Knob bridge={bridge} param={p("pan")} label="Pan" /></section>
      <section className="pf-plate" aria-label={`Pad ${pad} region`}><Knob bridge={bridge} param={p("start")} label="Start" item={{ percent: true }} /><Knob bridge={bridge} param={p("end")} label="End" item={{ percent: true }} /></section>
      <section className="pf-plate pf-drumkit-play" aria-label={`Pad ${pad} playback`}><Segments bridge={bridge} param={p("choke")} label="Choke group" options={["Off", "1", "2", "3", "4"]} /><div className="pf-drumkit-latches"><Latch bridge={bridge} param={p("reverse")} label="Reverse" /><Latch bridge={bridge} param={p("mute")} label="Mute" /></div></section>
    </div>
  </>;
}

export function DrumKitFace({ bridge, host, history, media }: DrumKitFaceProps) {
  const [selected, select] = useState(1), [destination, setDestination] = useState(2);
  useParameterReveal(bridge.address, (param) => { const pad = /^pad([1-8])\//.exec(param); if (pad) select(Number(pad[1])); });
  const [pads, setPads] = useState<readonly DrumPadMedia[]>(() => media?.pads() ?? []);
  const [busy, setBusy] = useState(false), [fault, setFault] = useState<string>();
  const mounted = useRef(false), generation = useRef(0);
  const release = useRef<(() => void) | undefined>(undefined);
  const { level } = useAnalysisFeed(bridge);
  useEffect(() => {
    mounted.current = true;
    const token = ++generation.current;
    setBusy(false); setFault(undefined); select(1); setDestination(2);
    return () => { mounted.current = false; if (generation.current === token) ++generation.current; release.current?.(); release.current = undefined; };
  }, [bridge, media]);
  useEffect(() => { setPads(media?.pads() ?? []); return media?.subscribe(() => setPads([...media.pads()])); }, [media]);
  const selectPad = (pad: number) => { release.current?.(); release.current = undefined; select(pad); setFault(undefined); if (destination === pad) setDestination(pad === 8 ? 1 : pad + 1); };
  const run = async (op: () => Promise<boolean | undefined> | boolean, refused: string) => {
    if (busy) return;
    const token = generation.current;
    setBusy(true); setFault(undefined);
    try { const ok = await op(); if (mounted.current && generation.current === token && ok === false) setFault(refused); }
    catch { if (mounted.current && generation.current === token) setFault("The pad action could not be completed."); }
    finally { if (mounted.current && generation.current === token) setBusy(false); }
  };
  const hit = () => { release.current?.(); release.current = auditionPad(bridge, selected); };
  const off = () => { release.current?.(); release.current = undefined; };
  return <div className="pf pf-drumkit" data-face="drumkit" data-host={host}>
    <div className="pf-face-head"><span className="pf-wordmark">Drum Kit</span><PresetStrip bridge={bridge} {...(history ?? {})} /></div>
    <Glass tint="#4E4A5E" label="Eight drum pads with sample waveforms">
      <div className="pf-drumkit-pads" role="group" aria-label="Select a pad">{Array.from({ length: 8 }, (_, i) => <Pad key={`${bridge.address}/${i}`} bridge={bridge} pad={i + 1} media={pads[i]} selected={selected === i + 1} onSelect={() => selectPad(i + 1)} />)}</div>
    </Glass>
    <div className="pf-drumkit-toolbar" role="group" aria-label={`Pad ${selected} actions`}>
      <span className="pf-drumkit-selected">Pad {selected}</span>
      <button type="button" className="pf-key" disabled={busy || !media?.samplePayload} title={media?.samplePayload ? undefined : "Sample selection is unavailable here"} onClick={() => { if (media) void run(() => choosePadSample(bridge, selected, media), "No sample was assigned."); }}>Sample</button>
      <button type="button" className="pf-key" disabled={busy || selected === destination} onClick={() => { void run(() => copyPad(bridge, selected, destination), "The pad could not be copied."); }}>Copy</button>
      <Segments label="Copy to pad" options={Array.from({ length: 8 }, (_, i) => String(i + 1))} compact index={destination - 1} disabled={busy} onSelect={(i) => setDestination(i + 1)} />
      <button type="button" className="pf-key" disabled={busy} onClick={() => { void run(() => clearPad(bridge, selected), "The pad could not be cleared."); }}>Clear</button>
      <button type="button" className="pf-key pf-drumkit-hit" disabled={!bridge.capabilities.audition || !bridge.audition} aria-label={`Audition pad ${selected}`} onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); hit(); }} onPointerUp={off} onPointerCancel={off} onLostPointerCapture={off} onBlur={off} onKeyDown={(e) => { if (e.key === "Escape") off(); if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); hit(); } }} onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); off(); } }}>Play pad</button>
      <Knob bridge={bridge} param="accent_gain" label="Accent" />
      <Meter label="Output" level={meterNorm(level?.db ?? -Infinity)} peak={level ? meterNorm(level.peak) : undefined} />
    </div>
    {fault && <p className="pf-drumkit-fault" role="status">{fault}</p>}
    <PadDeck key={`${bridge.address}/${selected}`} bridge={bridge} pad={selected} />
    <KeyStrip bridge={bridge} from={36} />
  </div>;
}
