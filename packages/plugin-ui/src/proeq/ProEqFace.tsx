import { useParameterReveal } from "../kit/reveal.ts";
// The Pro EQ face (PF4, `docs/design/plugin-spec.md` §2): the glass with this EQ's own output spectrum (the T22 feed), the
// response curves (stereo, and mid and side when a band is set to one), and the band handles; the band strip of eight keys;
// the deck for the selected band. Every change goes through the ParamBridge, one undo step per gesture.
//
// On the glass: drag a handle to move frequency and gain (Shift for fine, a second finger pinches Q), turn the wheel over it
// for Q, double-click the glass to add a band there, double-click a handle to remove its band, Alt-click a handle to turn
// it on or off. Holding Alt on a handle (or a long press on touch) listens to that band's region while held; the Listen key
// in the band's deck does the same as a latch (`listen.ts`: a gesture that is never committed). Keys on a focused handle: arrows move it, Shift for fine, Delete removes it.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import type { ParamBridge } from "../bridge.ts";
import { paintInsertSpectrum, useAnalysisFeed } from "../kit/feed.ts";
import type { FaceProps } from "../faces.tsx";
import { TINTS } from "../manifest.ts";
import { Glass, Readout } from "../kit/Glass.tsx";
import { Knob } from "../kit/Knob.tsx";
import { Latch } from "../kit/Latch.tsx";
import { Meter } from "../kit/Meter.tsx";
import { PresetStrip } from "../kit/PresetStrip.tsx";
import { Segments } from "../kit/Segments.tsx";
import { BandKey } from "../kit/BandKey.tsx";
import { meterNorm } from "../kit/Spectrum.tsx";
import { formatValue } from "../kit/values.ts";
import { createBandGesture } from "./gesture.ts";
import { freqAt, gainAt, xAt, yAt, type Point } from "./geometry.ts";
import { clamp, fromParams, maxSlope, MODES, removeBand, SLOPES, TYPES, type Band, type EqState } from "./model.ts";
import { createListen } from "./listen.ts";
import { response } from "./response.ts";

export const BAND_COLORS = ["#e8b967", "#ea8e77", "#de87b7", "#a993db", "#7ca8dc", "#75c0be", "#99c17a", "#c4bc74"];
/** Where a new band lands when its key is pressed before it has a place: spread over the range, low to high. */
export const BAND_HOMES = [60, 150, 400, 1000, 2500, 5000, 9000, 15000];
const FIELDS = ["on", "type", "freq", "gain", "q", "slope", "stereo"] as const;
const SHORT_TYPES = TYPES;
const FREQ_MARKS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const GAIN_MARKS = [18, 12, 6, 0, -6, -12, -18];
const SR = 48000;
/** Alt held longer than this is a listen, not a click to turn the band on or off; a touch held this long listens. */
const CLICK_MS = 250, LONG_PRESS_MS = 450, SLOP = 6;

const fmtHz = (f: number) => formatValue(f, { unit: "Hz" });
const fmtDb = (g: number) => `${g > 0 ? "+" : ""}${formatValue(g, { unit: "dB" })}`;
const paramsOf = (id: number) => FIELDS.map((f) => `b${id}_${f}`);

/** The EQ as the face shows it: the set values (a gesture's value while one is open), and what the engine applies. */
function useEq(bridge: ParamBridge) {
  const names = useMemo(() => bridge.spec.params.map((p) => p.name), [bridge]);
  const defaults = useMemo(() => Object.fromEntries(bridge.spec.params.map((p) => [p.name, p.default])), [bridge]);
  const read = () => {
    const set: Record<string, number> = {}, applied: Record<string, number> = {};
    for (const n of names) { const v = bridge.get(n); set[n] = v.gesture ?? v.base; applied[n] = v.applied ?? v.gesture ?? v.base; }
    return { set: fromParams(set, defaults), applied: fromParams(applied, defaults), cabled: names.filter((n) => (bridge.get(n).modulation?.cables ?? 0) > 0) };
  };
  const [eq, setEq] = useState(read);
  useEffect(() => { setEq(read()); return bridge.subscribe(() => setEq(read())); }, [bridge]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...eq, defaults };
}

/** Write a band's settings in one step. */
function writeBand(bridge: ParamBridge, values: Record<string, number>) {
  const g = bridge.begin(Object.keys(values));
  for (const [k, v] of Object.entries(values)) g.set(k, v);
  return g.commit();
}

export function ProEqFace({ bridge, host, history }: FaceProps) {
  const { set, applied, cabled, defaults } = useEq(bridge);
  const [selected, setSelected] = useState(() => set.bands.find((b) => b.used)?.id ?? 1);
  useParameterReveal(bridge.address, (param) => { const band = /^b([1-8])_/.exec(param); if (band) setSelected(Number(band[1])); });
  const [size, setSize] = useState({ width: 880, height: 300 });
  const [fine, setFine] = useState(false);
  const glass = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const open = useRef<ReturnType<ParamBridge["begin"]> | undefined>(undefined);
  const band = set.bands[selected - 1]!;
  const sounding = applied;

  // Listen: the control is one per bridge; the face reads the band back from the bridge so a held and a latched listen show alike.
  const listen = useMemo(() => createListen(bridge), [bridge]);
  const readHeard = () => (listen.supported ? Math.round(bridge.get("listen").gesture ?? bridge.get("listen").base) : 0);
  const [heard, setHeard] = useState(readHeard);
  useEffect(() => { setHeard(readHeard()); return bridge.subscribe((changed) => { if (changed.includes("listen")) setHeard(readHeard()); }); }, [bridge, listen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const off = () => listen.release();
    window.addEventListener("blur", off);
    return () => { window.removeEventListener("blur", off); listen.dispose(); };
  }, [listen]);
  const press = useRef<{ pointer: number; band: number; at: number; origin: Point; alt: boolean; timer?: ReturnType<typeof setTimeout> } | undefined>(undefined);
  const endPress = (pointer: number, cancelled: boolean) => {
    const p = press.current;
    if (!p || p.pointer !== pointer) return;
    press.current = undefined; clearTimeout(p.timer);
    listen.release();
    // An Alt press that was a click (short, not a hold) keeps its old meaning: turn the band on or off.
    if (p.alt && !cancelled && performance.now() - p.at < CLICK_MS) { const b = latest.current.bands[p.band - 1]; if (b?.used) toggle(b.id, !b.on); }
  };

  // The glass follows its box, so handles stay round at any window size and face scale.
  useEffect(() => {
    const el = glass.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) setSize({ width: Math.round(r.width), height: Math.round(r.height) }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The backdrop: this EQ's output spectrum, and the output meter, from one feed and one frame loop.
  const { level } = useAnalysisFeed(bridge, (bands, input) => paintInsertSpectrum(canvas.current, bands, input, (hz) => xAt(hz, 1, SR)), canvas, true);

  const gesture = useMemo(() => createBandGesture(size, {
    preview: (b) => { const g = open.current; if (!g) return; g.set(`b${b.id}_freq`, b.freq); if (b.type < 3) g.set(`b${b.id}_gain`, b.gain); g.set(`b${b.id}_q`, b.q); },
    commit: () => { void open.current?.commit(); open.current = undefined; },
    tap: () => { open.current?.cancel(); open.current = undefined; },
    restore: () => { open.current?.cancel(); open.current = undefined; },
  }, SR), [size]);
  useEffect(() => () => { gesture.cancel(); }, [gesture]);

  const point = (e: { clientX: number; clientY: number }): Point => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * size.width, y: (e.clientY - r.top) / r.height * size.height };
  };
  const handleOf = (e: { target: EventTarget | null }) => Number((e.target as Element).closest?.("[data-band]")?.getAttribute("data-band")) || undefined;

  /** The band whose handle is under a point (a captured pointer retargets events to the svg, so this goes by position). */
  const handleNear = (at: Point) => {
    let best: number | undefined, bestD = 20;
    for (const b of applied.bands) {
      if (!set.bands[b.id - 1]!.used) continue;
      const d = Math.hypot(clamp(xAt(b.freq, size.width, SR), 12, size.width - 12) - at.x, clamp(yAt(b.type < 3 ? b.gain : 0, size.height), 12, size.height - 12) - at.y);
      if (d <= bestD) { bestD = d; best = b.id; }
    }
    return best;
  };
  const addBandAt = (freq: number, gain: number) => {
    const free = set.bands.find((b) => !b.used);
    if (!free) return;
    if (writeBand(bridge, { [`b${free.id}_on`]: 1, [`b${free.id}_type`]: 0, [`b${free.id}_freq`]: Math.round(freq), [`b${free.id}_gain`]: Math.round(gain * 10) / 10, [`b${free.id}_q`]: Math.SQRT1_2, [`b${free.id}_stereo`]: 0 }) !== false) setSelected(free.id);
  };
  const remove = (id: number) => { void writeBand(bridge, removeBand(id, defaults)); };
  const toggle = (id: number, on: boolean) => { void bridge.set(`b${id}_on`, on ? 1 : 0); };
  const nudge = (b: Band, dx: number, dy: number) => {
    const g = bridge.begin([`b${b.id}_freq`, `b${b.id}_gain`]);
    g.set(`b${b.id}_freq`, freqAt(xAt(b.freq, size.width, SR) + dx, size.width, SR));
    if (b.type < 3) g.set(`b${b.id}_gain`, clamp(b.gain + dy, -24, 24));
    void g.commit();
  };

  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const id = handleOf(e) ?? handleNear(point(e)), b = id ? set.bands[id - 1] : undefined;
    if (b?.used && e.altKey && !gesture.active) {
      e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setSelected(b.id);
      press.current = { pointer: e.pointerId, band: b.id, at: performance.now(), origin: point(e), alt: true };
      listen.hold(b.id);
      return;
    }
    if (!gesture.active && !b?.used) return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    if (b?.used && e.pointerType === "touch" && !gesture.active) {
      const here = point(e), id = b.id, pointer = e.pointerId;
      press.current = { pointer, band: id, at: performance.now(), origin: here, alt: false, timer: setTimeout(() => { if (press.current?.pointer === pointer) listen.hold(id); }, LONG_PRESS_MS) };
    }
    // One bridge gesture per band drag: a second finger only pinches Q inside the open one (DK4 review 1).
    if (b && !gesture.active) { open.current?.cancel(); setSelected(b.id); open.current = bridge.begin([`b${b.id}_freq`, `b${b.id}_gain`, `b${b.id}_q`]); }
    gesture.down(e.pointerId, point(e), b);
  };
  const finish = (e: PointerEvent<SVGSVGElement>, cancel: boolean) => {
    endPress(e.pointerId, cancel);
    if (cancel) gesture.cancel(); else gesture.up(e.pointerId);
  };
  const moved = (e: PointerEvent<SVGSVGElement>) => {
    const p = press.current, at = point(e);
    // A touch that starts to drag is a drag, not a long press.
    if (p && !p.alt && p.timer && Math.hypot(at.x - p.origin.x, at.y - p.origin.y) > SLOP) { clearTimeout(p.timer); p.timer = undefined; }
    gesture.move(e.pointerId, at, fine || e.shiftKey);
  };
  // The wheel over a handle sets Q; it needs a listener that may stop the page from scrolling (React's is passive).
  const latest = useRef(set); latest.current = set;
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (e: globalThis.WheelEvent) => {
      const id = handleOf(e), b = id ? latest.current.bands[id - 1] : undefined;
      if (!b?.used) return;
      e.preventDefault();
      const step = e.shiftKey ? 1.02 : 1.12;
      void bridge.set(`b${b.id}_q`, clamp(e.deltaY < 0 ? b.q * step : b.q / step, 0.1, 18));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [bridge]);
  const keys = (e: KeyboardEvent<SVGGElement>, b: Band) => {
    const step = e.shiftKey ? 1 : 8;
    if (e.key === "ArrowLeft") nudge(b, -step, 0);
    else if (e.key === "ArrowRight") nudge(b, step, 0);
    else if (e.key === "ArrowUp") nudge(b, 0, e.shiftKey ? 0.1 : 0.5);
    else if (e.key === "ArrowDown") nudge(b, 0, e.shiftKey ? -0.1 : -0.5);
    else if (e.key === "Delete" || e.key === "Backspace") remove(b.id);
    else return;
    e.preventDefault(); e.stopPropagation();
  };

  const W = size.width, H = size.height;
  const curves = useMemo(() => {
    const has = (d: number) => sounding.bands.some((b) => b.on && b.stereo === d);
    const path = (domain: number) => Array.from({ length: 241 }, (_, i) => {
      const x = i / 240 * W;
      return `${i ? "L" : "M"}${x.toFixed(1)},${clamp(yAt(response(sounding, freqAt(x, W, SR), SR, domain), H), -50, H + 50).toFixed(1)}`;
    }).join(" ");
    return [{ key: "main", d: path(has(2) && !has(1) ? 2 : 1), cls: "" }, ...(has(1) && has(2) ? [{ key: "side", d: path(2), cls: " is-side" }] : [])];
  }, [sounding, W, H]);
  const setCurve = useMemo(() => (cabled.length ? Array.from({ length: 241 }, (_, i) => {
    const x = i / 240 * W;
    return `${i ? "L" : "M"}${x.toFixed(1)},${clamp(yAt(response(set, freqAt(x, W, SR), SR, 1), H), -50, H + 50).toFixed(1)}`;
  }).join(" ") : undefined), [set, cabled.length, W, H]);

  const any = set.bands.some((b) => b.used);
  const readout = band.used ? (() => {
    const a = sounding.bands[selected - 1]!;
    const moved = Math.abs(a.freq - band.freq) > 0.5 || Math.abs(a.gain - band.gain) > 0.05;
    const s = `${fmtHz(band.freq)}${band.type < 3 ? `, ${fmtDb(band.gain)}` : ""}, Q ${band.q.toFixed(2)}`;
    return <div className="pf-eq-readout"><span className="pf-eq-readout-band" style={{ color: BAND_COLORS[selected - 1] }}>Band {selected}, {SHORT_TYPES[band.type]}</span>
      <Readout large set={s} {...(moved ? { applied: `${fmtHz(a.freq)}${a.type < 3 ? `, ${fmtDb(a.gain)}` : ""}` } : {})} /></div>;
  })() : undefined;

  const p = (f: (typeof FIELDS)[number]) => `b${selected}_${f}`;
  const tint = TINTS.proeq;
  return (
    <div className="pf pf-proeq" data-face="proeq" data-host={host} style={{ "--pf-tint": tint } as CSSProperties}>
      <div className="pf-face-head">
        <span className="pf-wordmark">Pro EQ</span>
        <PresetStrip bridge={bridge} {...(history ?? {})} />
        <span className="pf-eq-head-out">
          <Knob bridge={bridge} param="output" label="Output" size="S" />
          <Latch bridge={bridge} param="bypass" label="Bypass" />
        </span>
      </div>
      <div className="pf-eq-display">
        <div className="pf-eq-lip-y" aria-hidden="true">{GAIN_MARKS.map((g) => <span key={g} style={{ top: `${yAt(g, 100)}%` }}>{g > 0 ? `+${g}` : g}</span>)}</div>
        <Glass tint={tint} label="Pro EQ response">
          <div ref={glass} className="pf-eq-glass" data-fine={fine ? "true" : "false"}>
            <canvas ref={canvas} className="pf-eq-spectrum" aria-hidden="true" />
            <svg ref={svg} className="pf-eq-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H}
              role="group" aria-label="Pro EQ bands: drag a handle for frequency and gain, the wheel for Q; double-click to add or remove a band"
              onPointerDown={down} onPointerMove={moved} onContextMenu={(e) => e.preventDefault()}
              onPointerUp={(e) => finish(e, false)} onPointerCancel={(e) => finish(e, true)}
              onLostPointerCapture={(e) => { if (gesture.hasPointer(e.pointerId) || press.current?.pointer === e.pointerId) finish(e, true); }}
              onDoubleClick={(e) => { const at = point(e), id = handleNear(at); if (id) { remove(id); return; } addBandAt(freqAt(at.x, W, SR), gainAt(at.y, H)); }}>
              {FREQ_MARKS.map((f) => <line key={f} className="pf-eq-grid" x1={xAt(f, W, SR)} x2={xAt(f, W, SR)} y1={0} y2={H} />)}
              {GAIN_MARKS.map((g) => <line key={g} className={`pf-eq-grid${g === 0 ? " is-zero" : ""}`} x1={0} x2={W} y1={yAt(g, H)} y2={yAt(g, H)} />)}
              {setCurve && <path className="pf-eq-curve is-set" d={setCurve} />}
              {curves.map((c) => <path key={c.key} className={`pf-eq-curve${c.cls}`} d={c.d} />)}
              {set.bands.filter((b) => b.used).map((b) => {
                const a = sounding.bands[b.id - 1]!;
                const x = clamp(xAt(a.freq, W, SR), 12, W - 12), y = clamp(yAt(a.type < 3 ? a.gain : 0, H), 12, H - 12);
                return <g key={b.id} data-band={b.id} className={`pf-eq-handle${selected === b.id ? " is-selected" : ""}${b.on ? "" : " is-off"}${heard === b.id ? " is-listening" : ""}`}
                  style={{ color: BAND_COLORS[b.id - 1] }} tabIndex={0} role="button"
                  aria-label={`Band ${b.id}, ${SHORT_TYPES[b.type]}, ${fmtHz(b.freq)}${b.type < 3 ? `, ${fmtDb(b.gain)}` : ""}${b.on ? "" : ", off"}`}
                  onFocus={() => setSelected(b.id)} onKeyDown={(e) => keys(e, b)}>
                  <circle className="pf-eq-hit" cx={x} cy={y} r={20} />
                  <circle className="pf-eq-dot" cx={x} cy={y} r={10} />
                  <text className="pf-eq-num" x={x} y={y + 4} textAnchor="middle">{b.id}</text>
                </g>;
              })}
            </svg>
            {!any && <p className="pf-eq-empty">Double-click the curve to add a band</p>}
            {heard > 0 && <p className="pf-eq-listening" role="status">Listening to band {heard}</p>}
            {readout}
            <div className="pf-eq-meter"><Meter label="Output" level={meterNorm(level?.db ?? -Infinity)} peak={level ? meterNorm(level.peak) : undefined} valueText={level && Number.isFinite(level.db) ? `${level.db.toFixed(1)} dB` : "No signal"} /></div>
          </div>
        </Glass>
        <div className="pf-eq-lip-x" aria-hidden="true">{FREQ_MARKS.map((f) => <span key={f} style={{ left: `${xAt(f, 100, SR)}%` }}>{f >= 1000 ? `${f / 1000}k` : f}</span>)}</div>
      </div>
      <div className="pf-eq-strip" role="group" aria-label="Bands">
        {set.bands.map((b) => <BandKey address={bridge.address} key={b.id} band={b.id} shape={b.used ? SHORT_TYPES[b.type]! : "Empty"} frequency={b.used ? fmtHz(b.freq) : "Add"} channel={MODES[b.stereo]!}
          on={b.used && b.on} selected={selected === b.id}
          onSelect={() => { setSelected(b.id); if (!b.used) void writeBand(bridge, { [`b${b.id}_on`]: 1, [`b${b.id}_freq`]: BAND_HOMES[b.id - 1]!, [`b${b.id}_type`]: b.id === 1 ? 4 : b.id === 8 ? 3 : 0 }); }}
          onToggle={(on) => { if (b.used) toggle(b.id, on); else { setSelected(b.id); void writeBand(bridge, { [`b${b.id}_on`]: 1, [`b${b.id}_freq`]: BAND_HOMES[b.id - 1]! }); } }} />)}
        <Latch label="Fine" on={fine} onToggle={setFine} />
      </div>
      <div className="pf-deck pf-eq-deck" data-band={selected} aria-label={`Band ${selected}`}>
        <section className="pf-plate" aria-label="Shape">
          <Segments bridge={bridge} param={p("type")} label="Shape" options={TYPES} disabled={!band.used} />
          <Segments bridge={bridge} param={p("stereo")} label="Applies to" options={MODES} disabled={!band.used} />
        </section>
        <section className="pf-plate" aria-label="Band">
          <Knob bridge={bridge} param={p("freq")} label="Frequency" size="L" disabled={!band.used} />
          <Knob bridge={bridge} param={p("gain")} label="Gain" size="L" disabled={!band.used || band.type >= 3} />
          <Knob bridge={bridge} param={p("q")} label="Q" size="L" disabled={!band.used} />
        </section>
        <section className="pf-plate" aria-label="Slope">
          <Segments bridge={bridge} param={p("slope")} label="Slope" options={SLOPES.slice(0, maxSlope(selected) + 1).map((s) => `${s} dB`)} disabled={!band.used || (band.type !== 3 && band.type !== 4)} />
          <Latch bridge={bridge} param={p("on")} label="On" disabled={!band.used} />
          {listen.supported && <Latch label="Listen" on={heard === selected && listen.latched === selected} disabled={!band.used} onToggle={() => { listen.toggleLatch(selected); setHeard(listen.band); }} />}
          <button type="button" className="pf-key" disabled={!band.used} onClick={() => remove(selected)}>Remove band</button>
        </section>
      </div>
    </div>
  );
}
