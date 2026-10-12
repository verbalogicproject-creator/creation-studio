import { parameterAttributes, sagIds } from "./sag.ts";
// The kit's instrument pieces (IF, `docs/design/instrument-spec.md`; the mockups in docs/design/instruments/claude): drawn
// waveforms, the ratio drum, the audition key strip, the envelope graph and the step lane. Every edit goes through the
// ParamBridge: a drag is one gesture (one undo step), a click or wheel notch one step, a lane edit one note action.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import type { Gesture, ParamBridge, PatternView } from "../bridge.ts";
import { stateProps, useParam, type ForcedState } from "./state.ts";
import { Port } from "./Port.tsx";

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

// ---------- waveforms ----------

export type WaveKind = "sine" | "half" | "abs" | "pulse" | "saw" | "square" | "triangle" | "morph";

/** A waveform as an SVG path in a w × h box: two cycles. `morph` blends a saw (0) into a pulse of width `pw` (1). */
export function wavePath(kind: WaveKind, w = 26, h = 14, pw = 0.5, morph = 0): string {
  const m = 2, H = h - 2 * m, mid = h / 2, pts: string[] = [];
  for (let i = 0; i <= 64; i++) {
    const t = i / 64, ph = (t * 2) % 1;
    let y: number;
    switch (kind) {
      case "sine": y = Math.sin(4 * Math.PI * t); break;
      case "half": y = Math.max(0, Math.sin(4 * Math.PI * t)) * 2 - 1; break;
      case "abs": y = Math.abs(Math.sin(4 * Math.PI * t)) * 2 - 1; break;
      case "pulse": y = ph < pw ? 1 : -1; break;
      case "square": y = ph < 0.5 ? 1 : -1; break;
      case "triangle": y = ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph; break;
      case "saw": y = 1 - 2 * ph; break;
      case "morph": y = (1 - morph) * (1 - 2 * ph) + morph * (ph < pw ? 1 : -1); break;
    }
    pts.push(`${(m + t * (w - 2 * m)).toFixed(2)},${(mid - y * H / 2).toFixed(2)}`);
  }
  return `M${pts.join(" L")}`;
}

export function WaveGlyph({ kind, pw, morph, width = 26, height = 14 }: { kind: WaveKind; pw?: number; morph?: number; width?: number; height?: number }) {
  return <svg className="pf-glyph" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true"><path d={wavePath(kind, width, height, pw, morph)} /></svg>;
}

// ---------- the ratio drum ----------

/** FM-style ratios: 0 reads as ½. */
export const ratioText = (v: number) => (Math.round(v) === 0 ? "½" : String(Math.round(v)));

/**
 * A drum of whole values read through a window: drag sideways, the wheel or the arrow keys turn it. A drag is one gesture.
 * Driven by a stepped parameter (its min to max); `text` names each value.
 */
export function RatioDrum({ bridge, param, label, text = ratioText, state, disabled = false }: { bridge: ParamBridge; param: string; label: string; text?: (v: number) => string; state?: ForcedState; disabled?: boolean }) {
  const p = bridge.spec.params.find((x) => x.name === param)!;
  const v = useParam(bridge, param);
  const value = Math.round(v.gesture ?? v.base);
  const drag = useRef<{ g: Gesture; x0: number; v0: number } | undefined>(undefined);
  const values = Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i);
  const sp = stateProps("pf-drum", state, disabled, (v.modulation?.cables ?? 0) > 0);
  const step = (d: number) => { void bridge.set(param, clamp(value + d, p.min, p.max)); };
  return (
    <div {...sp}>
      <span className="pf-legend">{label}<Port address={bridge.address} param={param} cabled={(v.modulation?.cables ?? 0) > 0} /></span>
      <div {...parameterAttributes(bridge.address, param)} className="pf-drum-window" role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={p.min} aria-valuemax={p.max} aria-valuenow={value} aria-valuetext={`${label} ${text(value)}`}
        onPointerDown={disabled ? undefined : (e: PointerEvent<HTMLDivElement>) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { g: bridge.begin([param]), x0: e.clientX, v0: value }; }}
        onPointerMove={(e) => { const d = drag.current; if (d) d.g.set(param, clamp(Math.round(d.v0 - (e.clientX - d.x0) / 28), p.min, p.max)); }}
        onPointerUp={() => { const d = drag.current; drag.current = undefined; if (d) void d.g.commit(); }}
        onPointerCancel={() => { drag.current?.g.cancel(); drag.current = undefined; }}
        onWheel={disabled ? undefined : (e) => step(e.deltaY > 0 ? 1 : -1)}
        onKeyDown={disabled ? undefined : (e: KeyboardEvent) => { const d = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 } as Record<string, number>)[e.key]; if (d) { e.preventDefault(); step(d); } }}>
        <div className="pf-drum-strip" style={{ transform: `translateX(${42 - (value - p.min) * 28}px)` }}>
          {values.map((x) => <span key={x} className={x === value ? "is-on" : undefined}>{text(x)}</span>)}
        </div>
        <i className="pf-drum-frame" aria-hidden="true" />
      </div>
    </div>
  );
}

// ---------- the key strip ----------

const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export const noteName = (n: number) => `${NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;

/** Track every input owner as well as every held pitch: overlapping fingers and keys release independently. */
export function heldKeys(audition: ParamBridge["audition"]) {
  const held = new Set<number>(), sources = new Map<string, number>();
  const release = (source: string) => {
    const pitch = sources.get(source);
    sources.delete(source);
    if (pitch !== undefined && ![...sources.values()].includes(pitch)) { held.delete(pitch); audition?.noteOff(pitch); }
  };
  return {
    held,
    press(pitch: number, source: string) {
      if (sources.has(source)) return;
      sources.set(source, pitch);
      if (!held.has(pitch)) { held.add(pitch); audition?.noteOn(pitch, 100); }
    },
    release,
    clear() { for (const pitch of held) audition?.noteOff(pitch); held.clear(); sources.clear(); },
  };
}

export function auditionKey(keys: ReturnType<typeof heldKeys>, pitch: number, key: string, pressed: boolean): boolean {
  if (key !== "Enter" && key !== " ") return false;
  const source = `key:${pitch}:${key}`;
  if (pressed) keys.press(pitch, source);
  else keys.release(source);
  return true;
}

/** An audition keyboard on `bridge.audition`. Without one it is disabled and says why. */
export function KeyStrip({ bridge, from = 36, octaves = 2, state }: { bridge: ParamBridge; from?: number; octaves?: number; state?: ForcedState }) {
  const audition = bridge.capabilities.audition ? bridge.audition : undefined;
  const keys = useMemo(() => heldKeys(audition), [audition]);
  const [down, setDown] = useState<Set<number>>(() => new Set());
  const refresh = () => setDown(new Set(keys.held));
  const notes = Array.from({ length: octaves * 12 + 1 }, (_, i) => from + i);
  const whites = notes.filter((n) => !NAMES[n % 12]!.includes("♯"));
  const sp = stateProps("pf-keys", state, audition === undefined, false);
  useEffect(() => () => keys.clear(), [keys]);
  const events = (n: number) => ({
    onPointerDown(e: PointerEvent<HTMLButtonElement>) {
      e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
      keys.press(n, `pointer:${e.pointerId}`); refresh();
    },
    onPointerUp(e: PointerEvent<HTMLButtonElement>) { keys.release(`pointer:${e.pointerId}`); refresh(); },
    onPointerCancel(e: PointerEvent<HTMLButtonElement>) { keys.release(`pointer:${e.pointerId}`); refresh(); },
    onLostPointerCapture(e: PointerEvent<HTMLButtonElement>) { keys.release(`pointer:${e.pointerId}`); refresh(); },
    onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
      if (auditionKey(keys, n, e.key, true)) { e.preventDefault(); refresh(); }
    },
    onKeyUp(e: KeyboardEvent<HTMLButtonElement>) {
      if (auditionKey(keys, n, e.key, false)) { e.preventDefault(); refresh(); }
    },
    onBlur() { keys.release(`key:${n}:Enter`); keys.release(`key:${n}: `); refresh(); },
  });
  return (
    <div {...sp} role="group" aria-label={audition ? "Audition keys" : "Audition keys: start the audio to play them"} title={audition ? undefined : "Start the audio to play these keys"}>
      {whites.map((n, wi) => {
        const black = NAMES[(n + 1) % 12]!.includes("♯") && n + 1 <= notes.at(-1)! ? n + 1 : undefined;
        return <div key={n} className="pf-key-slot">
          <button data-sag-id={sagIds.face("note", bridge.address, n)} type="button" className={`pf-white${down.has(n) ? " is-down" : ""}`} aria-label={noteName(n)} disabled={!audition} {...events(n)}>{n % 12 === 0 || wi === 0 ? noteName(n) : ""}</button>
          {black !== undefined && <button data-sag-id={sagIds.face("note", bridge.address, black)} type="button" className={`pf-black${down.has(black) ? " is-down" : ""}`} aria-label={noteName(black)} disabled={!audition} {...events(black)} />}
        </div>;
      })}
    </div>
  );
}

// ---------- the envelope graph ----------

export type EnvelopeParams = { attack: string; hold?: string; decay: string; sustain: string; release: string };

/** All arrows edit the focused handle’s parameter. One bridge write per key. */
export function envelopeKey(bridge: ParamBridge, params: EnvelopeParams, which: "a" | "d" | "s" | "r", key: string, fine = false): boolean {
  const dx = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
  const dy = key === "ArrowUp" ? 1 : key === "ArrowDown" ? -1 : 0;
  if (!dx && !dy) return false;
  const name = which === "a" ? params.attack : which === "r" ? params.release : which === "s" ? params.sustain : params.decay;
  const p = bridge.spec.params.find((p) => p.name === name)!;
  const v = bridge.get(name);
  void bridge.set(name, clamp((v.gesture ?? v.base) + (dx || dy) * (p.max - p.min) * (fine ? 0.005 : 0.03), p.min, p.max));
  return true;
}

/**
 * Attack, (hold,) decay to sustain and release on a glass, with handles: attack, decay and sustain (separate handles),
 * release. Times sit on a square-root axis so a 2 ms attack and a 4 s release are both reachable. Each drag is one gesture.
 */
export type EnvelopeGhost = { params: EnvelopeParams; label: string; colour?: string; onSelect?: () => void };

/** A faint, non-interactive trace behind the handles. Pure: no hooks, no focus, no drag; a click only calls `onSelect`. */
export function GhostCurve({ d, label, colour, onSelect }: { d: string; label: string; colour?: string; onSelect?: () => void }) {
  return <g className="pf-env-ghost" data-ghost={label} aria-hidden="true" {...(colour ? { style: { "--pf-ghost": colour } as CSSProperties } : {})}>
    <path className="pf-env-ghost-line" d={d} />
    <path className="pf-env-ghost-hit" d={d} {...(onSelect ? { onClick: onSelect } : {})} />
  </g>;
}

export function EnvelopeGraph({ bridge, params, width = 320, height = 200, title, ghosts }: { bridge: ParamBridge; params: EnvelopeParams; width?: number; height?: number; title?: string; ghosts?: EnvelopeGhost[] }) {
  const read = (n: string) => { const v = bridge.get(n); return v.gesture ?? v.base; };
  const [, setTick] = useState(0);
  const watched = [params, ...(ghosts ?? []).map((g) => g.params)].flatMap((p) => Object.values(p)).filter(Boolean).join("|");
  useEffect(() => bridge.subscribe((c) => { if (watched.split("|").some((n) => n && c.includes(n))) setTick((t) => t + 1); }), [bridge, watched]);
  const spec = (n: string) => bridge.spec.params.find((p) => p.name === n)!;
  const L = 12, R = width - 12, T = 28, B = height - 22, HELD = 0.16;
  const span = Math.sqrt(spec(params.attack).max) + Math.sqrt(spec(params.decay).max) + Math.sqrt(spec(params.release).max) + (params.hold ? Math.sqrt(spec(params.hold).max) : 0);
  const xs = (sec: number) => Math.sqrt(Math.max(0, sec)) / span * (R - L) * (1 - HELD);
  const back = (dx: number) => (dx / ((R - L) * (1 - HELD)) * span) ** 2;
  const a = read(params.attack), h = params.hold ? read(params.hold) : 0, d = read(params.decay), s = read(params.sustain), r = read(params.release);
  const xa = L + xs(a), xh = xa + xs(h), xd = xh + xs(d), xk = xd + (R - L) * HELD, xr = xk + xs(r);
  const y = (l: number) => B - l * (B - T);
  const curve = (xa: number, xh: number, xd: number, s: number, xk: number, xr: number) => `M${L} ${B} L${xa} ${y(1)} L${xh} ${y(1)} C ${xh + (xd - xh) * 0.25} ${y(s)}, ${xd - 3} ${y(s)}, ${xd} ${y(s)} L${xk} ${y(s)} C ${xk + (xr - xk) * 0.25} ${B}, ${xr - 2} ${B}, ${xr} ${B}`;
  const path = curve(xa, xh, xd, s, xk, xr);
  const ghostPath = (g: EnvelopeParams) => {
    const ga = L + xs(read(g.attack)), gh = ga + xs(g.hold ? read(g.hold) : 0), gd = gh + xs(read(g.decay)), gk = gd + (R - L) * HELD;
    return curve(ga, gh, gd, read(g.sustain), gk, gk + xs(read(g.release)));
  };
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ g: Gesture; which: "a" | "d" | "s" | "r" } | undefined>(undefined);
  const local = (e: { clientX: number; clientY: number }) => { const b = svg.current!.getBoundingClientRect(); return { x: (e.clientX - b.left) / b.width * width, y: (e.clientY - b.top) / b.height * height }; };
  const start = (which: "a" | "d" | "s" | "r") => (e: PointerEvent<SVGGElement>) => {
    e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { which, g: bridge.begin(which === "a" ? [params.attack] : which === "d" ? [params.decay, params.sustain] : which === "s" ? [params.sustain] : [params.release]) };
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const dr = drag.current; if (!dr) return;
    const p = local(e);
    if (dr.which === "a") dr.g.set(params.attack, clamp(back(p.x - L), spec(params.attack).min, spec(params.attack).max));
    if (dr.which === "d") { dr.g.set(params.decay, clamp(back(p.x - xh), spec(params.decay).min, spec(params.decay).max)); dr.g.set(params.sustain, clamp((B - p.y) / (B - T), 0, 1)); }
    if (dr.which === "s") dr.g.set(params.sustain, clamp((B - p.y) / (B - T), spec(params.sustain).min, spec(params.sustain).max));
    if (dr.which === "r") dr.g.set(params.release, clamp(back(p.x - xk), spec(params.release).min, spec(params.release).max));
  };
  const end = () => { const dr = drag.current; drag.current = undefined; if (dr) void dr.g.commit(); };
  const handle = (which: "a" | "d" | "s" | "r", x: number, yy: number, label: string) => (
    <g {...parameterAttributes(bridge.address, which === "a" ? params.attack : which === "d" ? params.decay : which === "s" ? params.sustain : params.release)} className="pf-env-handle" onPointerDown={start(which)} role="slider" tabIndex={0} aria-label={label}
      aria-valuemin={spec(which === "a" ? params.attack : which === "d" ? params.decay : which === "s" ? params.sustain : params.release).min}
      aria-valuemax={spec(which === "a" ? params.attack : which === "d" ? params.decay : which === "s" ? params.sustain : params.release).max}
      aria-valuenow={which === "a" ? a : which === "d" ? d : which === "s" ? s : r} aria-valuetext={label}
      onKeyDown={(e) => { if (envelopeKey(bridge, params, which, e.key, e.shiftKey)) e.preventDefault(); }}><circle className="pf-env-hit" cx={x} cy={yy} r={16} /><circle className="pf-env-dot" cx={x} cy={yy} r={6.5} /></g>
  );
  return (
    <svg ref={svg} className="pf-env" viewBox={`0 0 ${width} ${height}`} role="group" aria-label={title ?? "Envelope"} onPointerMove={move} onPointerUp={end} onPointerCancel={() => { drag.current?.g.cancel(); drag.current = undefined; }}>
      {[1, 2, 3].map((i) => <line key={i} className="pf-env-grid" x1={L} x2={R} y1={T + (B - T) * i / 4} y2={T + (B - T) * i / 4} />)}
      {ghosts?.map((g) => <GhostCurve key={g.label} d={ghostPath(g.params)} label={g.label} {...(g.colour ? { colour: g.colour } : {})} {...(g.onSelect ? { onSelect: g.onSelect } : {})} />)}
      <path className="pf-env-fill" d={`${path} Z`} />
      <path className="pf-env-line" d={path} />
      {handle("a", xa, y(1), `Attack ${a.toFixed(3)} s`)}
      {handle("d", xd, y(s), `Decay ${d.toFixed(3)} s`)}
      {handle("s", xk, y(s), `Sustain ${Math.round(s * 100)} %`)}
      {handle("r", xr, B, `Release ${r.toFixed(3)} s`)}
    </svg>
  );
}

// ---------- the step lane ----------

/** The steps of a pattern view: per 1/16, the note that starts there (if any). */
export function laneSteps(view: PatternView | undefined, count = 16) {
  return Array.from({ length: count }, (_, i) => view?.notes.find((n) => Math.abs(n.start - i * 0.25) < 1e-6));
}

export async function noteActionResult(result: Promise<boolean> | boolean): Promise<void> {
  if (!await result) throw new Error("This note could not be changed: the pattern or note may no longer exist, or the edit is outside its allowed range.");
}

/**
 * Sixteen cells over `bridge.context`: the note name or "Rest", an accent dot, a slide tie. A click toggles a note (at the
 * last pitch used), Alt-click an accent, Shift-click a slide, the wheel moves the pitch. Each is one note action (one undo).
 */
export function StepLane({ bridge, pitch = 45, state }: { bridge: ParamBridge; pitch?: number; state?: ForcedState }) {
  const ctx = bridge.context;
  const [view, setView] = useState<PatternView | undefined>(() => ctx?.pattern());
  useEffect(() => { if (!ctx) return; setView(ctx.pattern()); return ctx.subscribe(() => setView(ctx.pattern())); }, [ctx]);
  const steps = laneSteps(view);
  const [fault, setFault] = useState<string>();
  const act = async (name: string, payload: unknown) => {
    try { await noteActionResult(bridge.action(name, payload)); setFault(undefined); }
    catch (e) { setFault(e instanceof Error ? e.message : "This note could not be changed."); }
  };
  const sp = stateProps("pf-lane", state, ctx === undefined, false);
  if (!ctx) return <div {...sp} role="group" aria-label="Steps"><p className="pf-lane-none">This instrument has no pattern here</p></div>;
  return (
    <div {...sp} role="group" aria-label={`Pattern ${view?.name ?? ""}: sixteen steps`}>
      {steps.map((n, i) => (
        <button key={i} type="button" className={`pf-step${n ? "" : " is-rest"}${n?.slide ? " has-slide" : ""}${i % 4 === 0 ? " is-beat" : ""}`}
          disabled={!view || i >= view.steps} title={!view ? "This instrument has no pattern here" : i >= view.steps ? "Past the pattern length: extend the pattern to edit this step" : undefined}
          aria-label={`Step ${i + 1}: ${n ? noteName(n.pitch) : "rest"}${n?.accent ? ", accent" : ""}${n?.slide ? ", slide" : ""}`}
          onClick={(e) => {
            if (n && e.altKey) void act("note-accent", { id: n.id, on: !n.accent });
            else if (n && e.shiftKey) void act("note-slide", { id: n.id, on: !n.slide });
            else void act("note-toggle", { step: i, pitch: n?.pitch ?? pitch });
          }}
          onWheel={(e) => { if (view && i < view.steps && n) void act("note-pitch", { id: n.id, pitch: clamp(n.pitch + (e.deltaY < 0 ? 1 : -1), 0, 127) }); }}>
          <span className="pf-step-note">{n ? noteName(n.pitch) : "Rest"}</span>
          <i className={`pf-step-acc${n?.accent ? " is-on" : ""}`} aria-hidden="true" />
        </button>
      ))}
      {fault && <p role="alert">{fault}</p>}
    </div>
  );
}
