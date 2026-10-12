import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { getMasterSpectrum, releaseMasterSpectrum, liveParam, setTouched, useAudio } from "../audio.ts";
import { Key } from "../controls/Key.tsx";
import { NumberEntry } from "../controls/NumberEntry.tsx";
import { controlFor, taperOf } from "../layouts.ts";
import { insertParamsCommand, ownerKey, type Owner } from "../fx.ts";
import { useModules, loadModuleFacts } from "../modules.ts";
import { insertsOf } from "../params.ts";
import { useAppliedValues } from "../applied.ts";
import { synthStore, useSynth } from "../store.ts";
import { storedMarks, useWire } from "../wire.ts";
import { createBandGesture } from "../proeq/gesture.ts";
import { freqAt as frequencyAt, gainAt, xAt as positionAt, yAt, type Point } from "../proeq/geometry.ts";
import { addBand, bandParams, clamp, fromParams, maxSlope, MODES, SLOPES, TYPES, type Band } from "../proeq/model.ts";
import { response } from "../proeq/response.ts";
import { connectXyToBand } from "../proeq/xy.ts";
import { FxKnob } from "./FxControls.tsx";
import { Wire } from "./Wire.tsx";
import "../proeq/proeq.css";

const SIZE = { width: 360, height: 190 };
const EMPTY: Record<string, number> = {};
const COLORS = ["#e8b967", "#ea8e77", "#de87b7", "#a993db", "#7ca8dc", "#75c0be", "#99c17a", "#c4bc74"];
const bandY = (b: Band) => yAt(b.type < 3 ? b.gain : 0, SIZE.height);

/** Pro EQ edits exactly the insert's stable parameter ports. Graph drags preview in the engine;
 * only release writes to the song. Channel/return spectrum is deliberately unavailable. */
export function ProEqEditor({ owner, node }: { owner: Owner; node: string }) {
  const ownerId = ownerKey(owner);
  const sr = useAudio((s) => s.sampleRate) ?? 48000;
  const freqAt = (x: number, width: number) => frequencyAt(x, width, sr);
  const xAt = (freq: number, width: number) => positionAt(freq, width, sr);
  const songId = useSynth((s) => s.song.id);
  const insert = useSynth((s) => insertsOf(s.song, ownerId)?.nodes.find((n) => n.id === node));
  const facts = useModules((s) => s.facts.proeq);
  const wiring = useWire((s) => s.on);
  const marks = useWire((s) => s.marks[songId]);
  const markedBand = (id: number) => (marks ?? storedMarks(songId)).some((m) => m.kind === "insert" && m.owner === ownerId && m.node === node && ["freq", "gain", "q"].some((field) => m.param === `b${id}_${field}`));
  const defaults = useMemo(() => Object.fromEntries((facts?.parameters ?? []).map((p) => [p.name, p.default])), [facts]);
  const saved = useMemo(() => fromParams(insert?.state.params ?? EMPTY, defaults), [insert?.state.params, defaults]);
  const connections = useSynth((s) => s.song.connections);
  const drivenParams = useMemo(() => [...new Set(connections.flatMap((c) => c.on && c.target.kind === "insert" && c.target.owner === ownerId && c.target.node === node ? [c.target.param] : []))], [connections, ownerId, node]);
  const applied = useAppliedValues(insert?.bypass || drivenParams.length === 0 ? undefined : `${ownerId}/${node}`, drivenParams);
  const sounding = useMemo(() => fromParams({ ...insert?.state.params, ...applied }, defaults), [insert?.state.params, applied, defaults]);
  const [selected, setSelected] = useState(1);
  const [draft, setDraft] = useState<Band | null>(null);
  const [entry, setEntry] = useState<"freq" | "gain" | "q" | null>(null);
  const [spectrum, setSpectrum] = useState<{ data: Float32Array; sampleRate: number } | undefined>();
  const [fine, setFine] = useState(false);
  const [connectionMessage, setConnectionMessage] = useState("");
  const svg = useRef<SVGSVGElement>(null);
  const shown = draft ? { ...sounding, bands: sounding.bands.map((b) => b.id === draft.id ? draft : b) } : sounding;
  const band = shown.bands.find((b) => b.id === selected)!;
  const latest = useRef({ saved, wiring, fine }); latest.current = { saved, wiring, fine };
  const ctl = `hqfx.${ownerId}.${node}`;
  const target = (param: string) => ({ kind: "insert" as const, owner: ownerId, node, param });
  const emit = (b: Band) => {
    for (const field of ["freq", "gain", "q"] as const) liveParam(target(`b${b.id}_${field}`), b[field]);
  };
  const commit = (values: Record<string, number>, label = "Pro EQ band") => {
    const s = synthStore.getState();
    const command = insertParamsCommand(s.song, owner, node, values);
    if (command) s.edit(label, [command]);
  };
  const gesture = useMemo(() => createBandGesture(SIZE, {
    preview: (b) => { emit(b); setDraft(b); },
    commit: (before, after) => {
      const values: Record<string, number> = {};
      for (const field of ["freq", "gain", "q"] as const) if (before[field] !== after[field]) values[`b${after.id}_${field}`] = after[field];
      commit(values, `Pro EQ band ${after.id}`); setDraft(null); setTouched(false);
    },
    tap: (b) => { setSelected(b.id); setEntry("freq"); setDraft(null); setTouched(false); },
    restore: (b) => { emit(b); setDraft(null); setTouched(false); },
  }, sr), [ownerId, owner.kind, node, songId, sr]);
  useEffect(() => { void loadModuleFacts(["proeq"]); }, []);
  useEffect(() => () => { gesture.cancel(); setTouched(false); }, [gesture]);
  useEffect(() => { if (wiring) gesture.cancel(); }, [wiring, gesture]);
  useEffect(() => {
    if (owner.kind !== "master") { setSpectrum(undefined); return; }
    const timer = window.setInterval(() => {
      const next = getMasterSpectrum();
      setSpectrum(next ? { data: next.data.slice(), sampleRate: next.sampleRate } : undefined);
    }, 100);
    return () => { window.clearInterval(timer); releaseMasterSpectrum(); };
  }, [owner.kind]);

  const point = (e: { clientX: number; clientY: number }): Point => {
    const rect = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width * SIZE.width, y: (e.clientY - rect.top) / rect.height * SIZE.height };
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (latest.current.wiring || (e.pointerType === "mouse" && e.button !== 0)) return;
    const p = point(e);
    const id = Number((e.target as Element).closest("[data-band]")?.getAttribute("data-band"));
    const grabbed = latest.current.saved.bands.find((b) => b.id === id && b.used);
    if (!gesture.active && !grabbed) return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    gesture.down(e.pointerId, p, grabbed);
    if (grabbed) setSelected(grabbed.id);
    setTouched(true);
  };
  const finish = (e: PointerEvent<SVGSVGElement>, cancel: boolean) => {
    if (cancel) gesture.cancel(); else gesture.up(e.pointerId);
    if (!gesture.active) { setDraft(null); setTouched(false); }
  };
  const change = (field: string, value: number) => {
    const param = `b${selected}_${field}`;
    liveParam(target(param), value); commit({ [param]: value }, `Pro EQ band ${selected} ${field}`);
  };
  const control = (name: string, label: string) => {
    const p = facts?.parameters.find((p) => p.name === name);
    return p ? controlFor(p, { param: name, label, ...(name.endsWith("_on") || name === "bypass" ? { control: "switch" as const } : {}) }) : undefined;
  };
  const paths = useMemo(() => [1, 2].map((domain) => Array.from({ length: 181 }, (_, i) => {
    const x = i / 180 * SIZE.width;
    return `${i ? "L" : "M"}${x.toFixed(2)},${clamp(yAt(response(shown, freqAt(x, SIZE.width), sr, domain), SIZE.height), -100, SIZE.height + 100).toFixed(2)}`;
  }).join(" ")), [shown, sr]);
  const spectrumPath = spectrum ? Array.from({ length: 181 }, (_, i) => {
    const x = i / 180 * SIZE.width;
    const bin = Math.min(spectrum.data.length - 1, Math.round(freqAt(x, SIZE.width) / (spectrum.sampleRate / 2) * spectrum.data.length));
    const db = spectrum.data[bin];
    const y = SIZE.height * (1 - clamp((db + 100) / 100, 0, 1));
    return `${i ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(" ") + ` L${SIZE.width},${SIZE.height} L0,${SIZE.height} Z` : undefined;
  const entryModel = entry ? control(`b${selected}_${entry}`, entry === "freq" ? "Frequency" : entry === "gain" ? "Gain" : "Q") : undefined;
  if (!insert) return null;
  return <div className="cs-proeq" data-ctl={ctl}>
    <div className="cs-proeq__legend"><strong>Pro EQ</strong><span>Mid <i className="cs-proeq__mid" /> Side <i className="cs-proeq__side" /></span></div>
    <svg ref={svg} className="cs-proeq__graph" viewBox={`0 0 ${SIZE.width} ${SIZE.height}`} role="group" aria-label="Pro EQ response: drag frequency and gain; pinch width; double-click to add a band" onDoubleClick={(e) => {
      // A new band where you double-click (not on a handle): its frequency and gain are that point.
      if (wiring || (typeof (e.target as Element).closest === "function" && (e.target as Element).closest(".cs-proeq__handle"))) return;
      const at = point(e), next = structuredClone(saved), id = addBand(next, Math.round(freqAt(at.x, SIZE.width)), Math.round(gainAt(at.y, SIZE.height) * 10) / 10);
      if (id !== null) { commit(bandParams(next.bands[id - 1]!), "Add Pro EQ band"); setSelected(id); }
    }} onPointerDown={down} onPointerMove={(e) => gesture.move(e.pointerId, point(e), latest.current.fine || e.shiftKey)} onPointerUp={(e) => finish(e, false)} onPointerCancel={(e) => finish(e, true)} onLostPointerCapture={(e) => { if (gesture.hasPointer(e.pointerId)) finish(e, true); }}>
      <rect width={SIZE.width} height={SIZE.height} className="cs-proeq__bg" />
      {spectrumPath && <path d={spectrumPath} className="cs-proeq__spectrum" />}
      {[30, 100, 300, 1000, 3000, 10000].map((f) => <g key={f}><line x1={xAt(f, SIZE.width)} x2={xAt(f, SIZE.width)} y1="0" y2={SIZE.height} className="cs-proeq__grid" /><text x={xAt(f, SIZE.width) + 3} y={SIZE.height - 5} className="cs-proeq__label">{f >= 1000 ? `${f / 1000}k` : f}</text></g>)}
      {[-18, -12, -6, 0, 6, 12, 18].map((g) => <g key={g}><line x1="0" x2={SIZE.width} y1={yAt(g, SIZE.height)} y2={yAt(g, SIZE.height)} className={`cs-proeq__grid${g === 0 ? " is-zero" : ""}`} /><text x="3" y={yAt(g, SIZE.height) - 3} className="cs-proeq__label">{g > 0 ? "+" : ""}{g}</text></g>)}
      {paths.map((d, i) => <path key={i} d={d} className={`cs-proeq__curve${i === 1 ? " is-side" : ""}`} />)}
      {!shown.bands.some((b) => b.used) && <text x={SIZE.width / 2} y={SIZE.height / 2 - 12} textAnchor="middle" className="cs-proeq__empty" data-ctl={`${ctl}.empty`}>No bands yet. Double-click here, or press + Band.</text>}
      {shown.bands.filter((b) => b.used).map((b) => <g key={b.id} data-band={b.id} className={`cs-proeq__handle${selected === b.id ? " is-selected" : ""}${b.on ? "" : " is-off"}`} role="button" tabIndex={0} aria-label={`Band ${b.id}: ${Math.round(b.freq)} Hz, ${b.gain.toFixed(1)} dB${wiring ? ". Select wiring targets" : ". Tap to enter frequency"}`} onClick={() => { if (wiring) setSelected(b.id); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(b.id); if (!wiring) setEntry("freq"); } }} style={{ color: COLORS[b.id - 1] }}>
        <circle cx={clamp(xAt(b.freq, SIZE.width), 13, SIZE.width - 13)} cy={clamp(bandY(b), 13, SIZE.height - 13)} r="22" className="cs-proeq__hit" />
        <circle cx={clamp(xAt(b.freq, SIZE.width), 13, SIZE.width - 13)} cy={clamp(bandY(b), 13, SIZE.height - 13)} r="11" className="cs-proeq__dot" /><text x={clamp(xAt(b.freq, SIZE.width), 13, SIZE.width - 13)} y={clamp(bandY(b), 13, SIZE.height - 13) + 4} textAnchor="middle" className="cs-proeq__number">{b.id}</text>
        {wiring && <circle cx={clamp(xAt(b.freq, SIZE.width), 13, SIZE.width - 13) + 11} cy={clamp(bandY(b), 13, SIZE.height - 13) - 11} r="4" className={`cs-proeq__handle-socket${markedBand(b.id) ? " is-marked" : ""}`} />}
      </g>)}
    </svg>
    <p className="cs-proeq__hint">{wiring ? "Tap a band, then Freq, Gain or Q to mark its socket." : "Drag frequency / gain · second finger: fine + pinch Q"}</p>
    <p className="cs-proeq__hint">Handles follow engine values; drags edit the saved base. Display can lead playback by the audio buffer.</p>
    <p className="cs-proeq__hint" data-ctl={`${ctl}.spectrum.label`}>{owner.kind === "master" ? "Master output spectrum · after the complete master chain" : "Spectrum available on Master only"}</p>
    <div className="cs-proeq__bands">
      {saved.bands.filter((b) => b.used).map((b) => <button type="button" key={b.id} className={`cs-proeq__chip${selected === b.id ? " is-selected" : ""}${b.on ? "" : " is-off"}`} aria-pressed={selected === b.id} data-ctl={`${ctl}.band.${b.id}`} onClick={() => setSelected(b.id)} style={{ color: COLORS[b.id - 1] }}>{b.id}<span>{MODES[b.stereo]}</span></button>)}
      <Key ctl={`${ctl}.addband`} label="+ Band" disabled={saved.bands.every((b) => b.used) || wiring} onClick={() => {
        const next = structuredClone(saved); const id = addBand(next);
        if (id !== null) { commit(bandParams(next.bands[id - 1]), "Add Pro EQ band"); setSelected(id); }
      }} />
    </div>
    {band.used && <div className="cs-proeq__inspector" data-ctl={`${ctl}.inspector`}>
      <strong style={{ color: COLORS[selected - 1] }}>Band {selected}</strong>
      <Key ctl={`${ctl}.band.${selected}.xy`} label="Connect XY to band" onClick={() => {
        const s = synthStore.getState();
        const result = connectXyToBand(s.song, ownerId, node, selected);
        if ("problem" in result) setConnectionMessage(result.problem);
        else if (s.edit(`Connect XY to Pro EQ band ${selected}`, result.commands)) setConnectionMessage("XY added in Macros · X frequency, Y gain");
      }} />
      {connectionMessage && <p className="cs-proeq__hint" role="status">{connectionMessage}</p>}
      {wiring && <div className="cs-proeq__sockets">{(["freq", "gain", "q"] as const).map((field) => <Wire key={field} target={target(`b${selected}_${field}`)}><button className="cs-proeq__socket cs-key" type="button" data-ctl={`${ctl}.band.${selected}.wire.${field}`}>{field === "freq" ? "Freq" : field === "gain" ? "Gain" : "Q"}</button></Wire>)}</div>}
      <div className="cs-proeq__knobs">{["on", "freq", "gain", "q"].map((field) => {
        const model = control(`b${selected}_${field}`, field === "freq" ? "Freq" : field === "gain" ? "Gain" : field === "q" ? "Q" : "On");
        return model ? <FxKnob key={field} owner={owner} node={node} model={model} ctl={`${ctl}.b${selected}_${field}`} size="sm" /> : null;
      })}</div>
      <div className="cs-proeq__choices">
        <Wire target={target(`b${selected}_type`)}><label>Shape<select value={band.type} data-ctl={`${ctl}.b${selected}_type`} onChange={(e) => change("type", Number(e.target.value))}>{TYPES.map((t, i) => <option key={t} value={i}>{t}</option>)}</select></label></Wire>
        <Wire target={target(`b${selected}_stereo`)}><label>Domain<select value={band.stereo} data-ctl={`${ctl}.b${selected}_stereo`} onChange={(e) => change("stereo", Number(e.target.value))}>{MODES.map((m, i) => <option key={m} value={i}>{m}</option>)}</select></label></Wire>
        {(band.type === 3 || band.type === 4) && <Wire target={target(`b${selected}_slope`)}><label>Slope<select value={band.slope} data-ctl={`${ctl}.b${selected}_slope`} onChange={(e) => change("slope", Number(e.target.value))}>{SLOPES.slice(0, maxSlope(selected) + 1).map((s, i) => <option key={s} value={i}>{s} dB/oct</option>)}</select></label></Wire>}
      </div>
    </div>}
    <div className="cs-proeq__footer"><Key ctl={`${ctl}.fine`} toggle on={fine} label="Fine" disabled={wiring} onClick={() => setFine(!fine)} />{["output", "bypass"].map((param) => { const model = control(param, param === "output" ? "Trim" : "Bypass"); return model ? <FxKnob key={param} owner={owner} node={node} model={model} ctl={`${ctl}.${param}`} size="sm" /> : null; })}</div>
    {entryModel && entry && <NumberEntry open ctl={`${ctl}.b${selected}_${entry}`} title={`Band ${selected} · ${entryModel.label}`} value={band[entry]} spec={entryModel.spec} taper={taperOf(entryModel)} onClose={() => setEntry(null)} onSet={(value) => { change(entry, value); setEntry(null); }} />}
  </div>;
}
