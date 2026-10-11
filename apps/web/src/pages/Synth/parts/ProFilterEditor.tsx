import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { liveParam, setTouched, useAudio } from "../audio.ts";
import { Key } from "../controls/Key.tsx";
import { NumberEntry } from "../controls/NumberEntry.tsx";
import { controlFor, taperOf, PROFILTER_LAYOUT } from "../layouts.ts";
import { insertParamsCommand, ownerKey, type Owner } from "../fx.ts";
import { useModules, loadModuleFacts } from "../modules.ts";
import { insertsOf } from "../params.ts";
import { useAppliedValues } from "../applied.ts";
import { synthStore, useSynth } from "../store.ts";
import { useWire } from "../wire.ts";
import { createPointGesture, type Pos } from "../profilter/gesture.ts";
import { CHARACTERS, SLOPES, TYPES, clamp, curve, freqAt, fromParams, typeAllowed, xAt, yOfDb, yOfReso } from "../profilter/model.ts";
import { connectXyToFilter } from "../profilter/xy.ts";
import { FxKnob } from "./FxControls.tsx";
import { Wire } from "./Wire.tsx";
import "../profilter/profilter.css";

const SIZE = { width: 360, height: 190 };
const EMPTY: Record<string, number> = {};
const items = Object.fromEntries(PROFILTER_LAYOUT.plates.flatMap((p) => p.items ?? []).map((i) => [i.param, i]));

/** The Pro Filter editor. The curve is drawn from the DSP's own equations (Clean exactly; Ladder is the small-signal model). */
export function ProFilterEditor({ owner, node }: { owner: Owner; node: string }) {
  const ownerId = ownerKey(owner);
  const sr = useAudio((s) => s.sampleRate) ?? 48000;
  const insert = useSynth((s) => insertsOf(s.song, ownerId)?.nodes.find((n) => n.id === node));
  const facts = useModules((s) => s.facts.profilter);
  const wiring = useWire((s) => s.on);
  const defaults = useMemo(() => Object.fromEntries((facts?.parameters ?? []).map((p) => [p.name, p.default])), [facts]);
  const connections = useSynth((s) => s.song.connections);
  const driven = useMemo(() => [...new Set(connections.flatMap((c) => c.on && c.target.kind === "insert" && c.target.owner === ownerId && c.target.node === node ? [c.target.param] : []))], [connections, ownerId, node]);
  const applied = useAppliedValues(insert?.bypass || driven.length === 0 ? undefined : `${ownerId}/${node}`, driven);
  const saved = useMemo(() => fromParams(insert?.state.params ?? EMPTY, defaults), [insert?.state.params, defaults]);
  const sounding = useMemo(() => fromParams({ ...insert?.state.params, ...applied }, defaults), [insert?.state.params, applied, defaults]);
  const [draft, setDraft] = useState<Pos | null>(null);
  const [entry, setEntry] = useState<"cutoff" | "reso" | null>(null);
  const [message, setMessage] = useState("");
  const [fine, setFine] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const shown = draft ? { ...sounding, ...draft } : sounding;
  const latest = useRef({ saved, wiring, fine }); latest.current = { saved, wiring, fine };
  const ctl = `hqfx.${ownerId}.${node}`;
  const target = (param: string) => ({ kind: "insert" as const, owner: ownerId, node, param });
  const commit = (values: Record<string, number>, label: string) => {
    const s = synthStore.getState();
    const command = insertParamsCommand(s.song, owner, node, values);
    if (command) s.edit(label, [command]);
  };
  const gesture = useMemo(() => createPointGesture(SIZE, {
    preview: (p) => { liveParam(target("cutoff"), p.cutoff); liveParam(target("reso"), p.reso); setDraft(p); },
    commit: (before, after) => {
      const values: Record<string, number> = {};
      if (before.cutoff !== after.cutoff) values.cutoff = after.cutoff;
      if (before.reso !== after.reso) values.reso = after.reso;
      commit(values, "Pro Filter cutoff / resonance"); setDraft(null); setTouched(false);
    },
    restore: (b) => { liveParam(target("cutoff"), b.cutoff); liveParam(target("reso"), b.reso); setDraft(null); setTouched(false); },
  }), [ownerId, owner.kind, node]);
  useEffect(() => { void loadModuleFacts(["profilter"]); }, []);
  useEffect(() => () => { gesture.cancel(); setTouched(false); }, [gesture]);
  useEffect(() => { if (wiring) gesture.cancel(); }, [wiring, gesture]);

  const point = (e: { clientX: number; clientY: number }) => {
    const rect = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width * SIZE.width, y: (e.clientY - rect.top) / rect.height * SIZE.height };
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (latest.current.wiring || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    const s = latest.current.saved;
    gesture.down(e.pointerId, point(e), { cutoff: s.cutoff, reso: s.reso });
    setTouched(true);
  };
  const finish = (e: PointerEvent<SVGSVGElement>, cancel: boolean) => {
    if (cancel) gesture.cancel(); else gesture.up(e.pointerId);
    if (!gesture.active) { setDraft(null); setTouched(false); }
  };
  const control = (name: string) => {
    const p = facts?.parameters.find((q) => q.name === name);
    const item = items[name];
    return p && item ? controlFor(p, item) : undefined;
  };
  const choose = (field: "character" | "type" | "slope", value: number) => {
    const values: Record<string, number> = { [field]: value };
    // Ladder has no Notch or Peak: the type follows to Low-pass in the same step.
    if (field === "character" && value === 1 && !typeAllowed(1, saved.type)) values.type = 0;
    for (const [k, v] of Object.entries(values)) liveParam(target(k), v);
    commit(values, `Pro Filter ${field}`);
  };
  const paths = useMemo(() => [0, 1].map((ch) => curve(shown, sr, ch).map((p, i) => `${i ? "L" : "M"}${(p.x * SIZE.width).toFixed(2)},${yOfDb(p.db, SIZE.height).toFixed(2)}`).join(" ")), [shown, sr]);
  const dotX = clamp(xAt(shown.cutoff, SIZE.width), 12, SIZE.width - 12), dotY = clamp(yOfReso(shown.reso, SIZE.height), 12, SIZE.height - 12);
  const entryModel = entry ? control(entry) : undefined;
  if (!insert) return null;
  return <div className="cs-proeq cs-pf" data-ctl={ctl}>
    <div className="cs-proeq__legend"><strong>Pro Filter</strong><span>{saved.character === 1 ? "Ladder · small-signal curve" : "Clean"}{saved.spread !== 0 ? <> · L <i className="cs-proeq__mid" /> R <i className="cs-proeq__side" /></> : null}</span></div>
    <svg ref={svg} className="cs-proeq__graph" viewBox={`0 0 ${SIZE.width} ${SIZE.height}`} role="group" aria-label="Pro Filter response: drag cutoff along, resonance up" onPointerDown={down} onPointerMove={(e) => gesture.move(e.pointerId, point(e), latest.current.fine || e.shiftKey)} onPointerUp={(e) => finish(e, false)} onPointerCancel={(e) => finish(e, true)} onLostPointerCapture={(e) => { if (gesture.hasPointer(e.pointerId)) finish(e, true); }}>
      <rect width={SIZE.width} height={SIZE.height} className="cs-proeq__bg" />
      {[30, 100, 300, 1000, 3000, 10000].map((f) => <g key={f}><line x1={xAt(f, SIZE.width)} x2={xAt(f, SIZE.width)} y1="0" y2={SIZE.height} className="cs-proeq__grid" /><text x={xAt(f, SIZE.width) + 3} y={SIZE.height - 5} className="cs-proeq__label">{f >= 1000 ? `${f / 1000}k` : f}</text></g>)}
      {[-36, -24, -12, 0, 12].map((g) => <g key={g}><line x1="0" x2={SIZE.width} y1={yOfDb(g, SIZE.height)} y2={yOfDb(g, SIZE.height)} className={`cs-proeq__grid${g === 0 ? " is-zero" : ""}`} /><text x="3" y={yOfDb(g, SIZE.height) - 3} className="cs-proeq__label">{g > 0 ? "+" : ""}{g}</text></g>)}
      {paths.map((d, i) => (i === 1 && shown.spread === 0) ? null : <path key={i} d={d} className={`cs-proeq__curve${i === 1 ? " is-side" : ""}`} />)}
      <g className="cs-proeq__handle is-selected" role="img" aria-label={`Cutoff ${Math.round(shown.cutoff)} Hz, resonance ${Math.round(shown.reso * 100)} %`} style={{ color: "#e8b967" }}>
        <circle cx={dotX} cy={dotY} r="22" className="cs-proeq__hit" />
        <circle cx={dotX} cy={dotY} r="11" className="cs-proeq__dot" />
        {wiring && <circle cx={dotX + 11} cy={dotY - 11} r="4" className="cs-proeq__handle-socket" />}
      </g>
    </svg>
    <p className="cs-proeq__hint">{wiring ? "Mark Cutoff or Resonance below." : "Drag the dot: cutoff along, resonance up · second finger: fine"}</p>
    <p className="cs-proeq__hint">The dot follows engine values while a cable moves it; drags edit the saved base.</p>
    <div className="cs-pf__chips" role="group" aria-label="Character, type and slope">
      <Wire target={target("character")}><div className="cs-pf__row" role="group" aria-label="Character">
        {CHARACTERS.map((name, i) => <button type="button" key={name} className={`cs-proeq__chip${saved.character === i ? " is-selected" : ""}`} aria-pressed={saved.character === i} data-ctl={`${ctl}.character.${i}`} onClick={() => choose("character", i)}>{name}</button>)}
      </div></Wire>
      <Wire target={target("type")}><div className="cs-pf__row" role="group" aria-label="Type">
        {TYPES.map((name, i) => { const ok = typeAllowed(saved.character, i); return <button type="button" key={name} className={`cs-proeq__chip${saved.type === i ? " is-selected" : ""}${ok ? "" : " is-off"}`} aria-pressed={saved.type === i} disabled={!ok} title={ok ? undefined : "Clean character only"} data-ctl={`${ctl}.type.${i}`} onClick={() => choose("type", i)}>{name}</button>; })}
      </div></Wire>
      <Wire target={target("slope")}><div className="cs-pf__row" role="group" aria-label="Slope">
        {SLOPES.map((name, i) => <button type="button" key={name} className={`cs-proeq__chip${saved.slope === i ? " is-selected" : ""}`} aria-pressed={saved.slope === i} data-ctl={`${ctl}.slope.${i}`} onClick={() => choose("slope", i)}>{name}</button>)}
      </div></Wire>
    </div>
    <div className="cs-pf__xy">
      <Key ctl={`${ctl}.xy`} label="Connect XY to filter" onClick={() => {
        const s = synthStore.getState();
        const result = connectXyToFilter(s.song, ownerId, node);
        if ("problem" in result) setMessage(result.problem);
        else if (s.edit("Connect XY to Pro Filter", result.commands)) setMessage("XY added in Macros · X cutoff, Y resonance");
      }} />
      {message && <p className="cs-proeq__hint" role="status">{message}</p>}
    </div>
    {wiring && <div className="cs-proeq__sockets">{(["cutoff", "reso"] as const).map((field) => <Wire key={field} target={target(field)}><button className="cs-proeq__socket cs-key" type="button" data-ctl={`${ctl}.wire.${field}`}>{field === "cutoff" ? "Cutoff" : "Resonance"}</button></Wire>)}</div>}
    <div className="cs-proeq__knobs">{["drive", "spread", "mix", "level"].map((name) => {
      const model = control(name);
      return model ? <FxKnob key={name} owner={owner} node={node} model={model} ctl={`${ctl}.${name}`} size="sm" /> : null;
    })}</div>
    <div className="cs-proeq__footer"><Key ctl={`${ctl}.fine`} toggle on={fine} label="Fine" disabled={wiring} onClick={() => setFine(!fine)} />
      <Key ctl={`${ctl}.cutoff.enter`} label="Cutoff…" onClick={() => setEntry("cutoff")} /><Key ctl={`${ctl}.reso.enter`} label="Resonance…" onClick={() => setEntry("reso")} /></div>
    {entryModel && entry && <NumberEntry open ctl={`${ctl}.${entry}.entry`} title={`Pro Filter · ${entryModel.label}`} value={shown[entry] * entryModel.scale} spec={entryModel.spec} taper={taperOf(entryModel)} onClose={() => setEntry(null)} onSet={(value) => { const v = Number((value / entryModel.scale).toFixed(6)); liveParam(target(entry), v); commit({ [entry]: v }, `Pro Filter ${entry}`); setEntry(null); }} />}
  </div>;
}
