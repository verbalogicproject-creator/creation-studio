// The AHDSR envelope editor (design spec 4): a drawn curve with draggable points for attack, hold,
// decay (which also sets the sustain level) and release, and under it the same five values as tapes
// that open number entry, which is the tap alternative for every drag. A hold point exists only when
// the module has a hold parameter.
//
// The geometry (values <-> points, hit testing, clamping) is in envelope.ts and has no DOM. Here:
// while a point is dragged its values go to the engine (liveParam); ONE command is committed when it
// is let go, however many parameters that moved (the decay point moves two). Handles are focusable
// sliders: left and right change their time, up and down change the sustain level on the decay handle,
// Enter (or a tap on the point) types a value.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { liveParam, setTouched } from "../audio.ts";
import { clampValue, formatParam, TAP_SLOP } from "../controls/logic.ts";
import { Key } from "../controls/Key.tsx";
import { NumberEntry } from "../controls/NumberEntry.tsx";
import { Tape } from "../controls/Tape.tsx";
import { changedStages, clampValues, curvePath, displayPoint, dragAxis, fillPath, fitWindow, gridLines, handlesOf, hitTest, HANDLE_RADIUS, HOLD_TAB, layoutAxis, nudgeHandle, nudgeHandleSync, stepLabel, stepSeconds, toCanvas, type Axis, type EnvKey, type EnvRanges, type EnvValues, type Handle, type Size, type Stage } from "../envelope.ts";
import { taperOf, type ControlModel, type EnvelopeModel } from "../layouts.ts";
import { headNode } from "../params.ts";
import { synthStore, useSynth } from "../store.ts";

const SIZE: Size = { width: 360, height: 136, pad: 20 };
const KEY_COMMIT_MS = 500;
const STAGE_LABEL: Record<Stage, string> = { attack: "Attack", hold: "Hold", decay: "Decay", sustain: "Sustain", release: "Release" };
const STAGE_LETTER: Record<Stage, string> = { attack: "A", hold: "H", decay: "D", sustain: "S", release: "R" };
const NO_PARAMS: Record<string, number> = {};

/** The parameter values of the channel's instrument as the song has them (a stable object until the song changes). */
export function useInstrumentParams(channelId: string): Record<string, number> {
  return useSynth((s) => {
    const channel = s.song.channels.find((c) => c.id === channelId);
    return (channel === undefined ? undefined : headNode(channel))?.state.params ?? NO_PARAMS;
  });
}

const controlOf = (m: EnvelopeModel, stage: Stage): ControlModel | undefined => m.params[stage];

/** The model's stage values in the module's units, taking the DSP default where the song has none. */
export function envelopeValues(m: EnvelopeModel, params: Record<string, number>): EnvValues {
  const v = (stage: Stage) => {
    const c = controlOf(m, stage);
    return c === undefined ? undefined : (params[c.param] ?? c.native.default);
  };
  const hold = v("hold");
  return { attack: v("attack")!, ...(hold === undefined ? {} : { hold }), decay: v("decay")!, sustain: v("sustain")!, release: v("release")! };
}

export function envelopeRanges(m: EnvelopeModel): EnvRanges {
  const r = (c: ControlModel) => ({ min: c.native.min, max: c.native.max });
  return { attack: r(m.params.attack), ...(m.params.hold === undefined ? {} : { hold: r(m.params.hold) }), decay: r(m.params.decay), release: r(m.params.release) };
}

type Session = { id: number; handle: Handle; start: EnvValues; last: EnvValues; moved: boolean; x: number; y: number; axis: Axis; at: { x: number; y: number }; extras: Set<number> };

export function EnvelopeEditor({ channelId, model: given }: { channelId: string; model: EnvelopeModel }) {
  const params = useInstrumentParams(channelId);
  const bpm = useSynth((s) => s.song.tempo[0]?.bpm ?? 145);
  // Tempo sync: the graph spans one 1/16 step, and decay and release are shares of it (envelope.ts). The controls of those two stages are
  // the share parameters then, so the tapes, the entry and the commit all follow from the model.
  const syncOn = given.sync !== undefined && (params[given.sync.on.param] ?? given.sync.on.native.default) >= 0.5;
  const model = useMemo<EnvelopeModel>(() => (syncOn && given.sync !== undefined ? { ...given, params: { ...given.params, decay: given.sync.decay, release: given.sync.release } } : given), [given, syncOn]);
  const step = stepSeconds(bpm);
  const values = useMemo(() => envelopeValues(model, params), [model, params]);
  const ranges = useMemo(() => envelopeRanges(model), [model]);
  const [live, setLive] = useState<EnvValues | null>(null);
  const [selected, setSelected] = useState<Handle | undefined>(undefined);
  const [entry, setEntry] = useState<Stage | null>(null);
  const [fine, setFine] = useState(false);
  const [fingers, setFingers] = useState(0);
  const shown = live ?? values;
  // The time axis fits the envelope at rest and stays put while a gesture is on, so the curve never moves under the finger.
  const axisOf = (v: EnvValues): Axis => (syncOn ? { mode: "sync", step } : { mode: "free", window: fitWindow(v) });
  const gestureAxis = useRef<Axis>(axisOf(values));
  const axis = live === null ? axisOf(values) : gestureAxis.current;
  const points = layoutAxis(shown, ranges, SIZE, axis);
  const grid = useMemo(() => gridLines(SIZE), []);
  const svg = useRef<SVGSVGElement>(null);
  const session = useRef<Session | null>(null);
  const keys = useRef<{ timer: number; start: EnvValues; last: EnvValues } | null>(null);
  const fineRef = useRef(false);
  fineRef.current = fine;
  const latest = useRef({ values, model, ranges, syncOn, step });
  latest.current = { values, model, ranges, syncOn, step };

  const stages = (["attack", "hold", "decay", "sustain", "release"] as const).filter((s) => model.params[s] !== undefined);

  /** Snap every stage to what its control allows (its decimals), so what is committed is a clean number. */
  const snap = (v: EnvValues): EnvValues => {
    const out = { ...clampValues(v, latest.current.ranges) };
    for (const s of stages) {
      const c = model.params[s]!;
      const value = out[s];
      if (value !== undefined) out[s] = Number((clampValue(value * c.scale, c.spec) / c.scale).toFixed(6));
    }
    return out;
  };
  const emit = (from: EnvValues, to: EnvValues) => {
    for (const s of changedStages(from, to)) {
      const c = model.params[s];
      if (c !== undefined && to[s] !== undefined) liveParam({ kind: "instrument", channel: channelId, param: c.param }, to[s]!);
    }
  };
  const commit = (start: EnvValues, end: EnvValues, handle: Handle | undefined) => {
    const set: Record<string, number> = {};
    for (const s of changedStages(start, end)) {
      const c = model.params[s];
      if (c !== undefined && end[s] !== undefined) set[c.param] = end[s]!;
    }
    if (Object.keys(set).length > 0) synthStore.getState().setInstrumentParams(channelId, set, `${channelName()} envelope${handle === undefined ? "" : ` ${handle}`}`);
  };
  const channelName = () => synthStore.getState().song.channels.find((c) => c.id === channelId)?.name ?? channelId;

  const flushKeys = () => {
    const k = keys.current;
    if (k === null) return;
    window.clearTimeout(k.timer);
    keys.current = null;
    setLive(null);
    commit(k.start, k.last, undefined);
    setTouched(false);
  };
  // A panel that goes away mid-gesture must not leave the engine "touched" or a key nudge uncommitted.
  useEffect(
    () => () => {
      flushKeys();
      if (session.current !== null) {
        session.current = null;
        setTouched(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const canvasPoint = (e: { clientX: number; clientY: number }) => toCanvas(e.clientX, e.clientY, svg.current!.getBoundingClientRect(), SIZE);

  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (session.current !== null) {
      // A second finger held anywhere on the canvas makes the drag fine (a tenth as far).
      if (e.pointerId !== session.current.id) {
        session.current.extras.add(e.pointerId);
        setFingers(session.current.extras.size);
      }
      return;
    }
    if (e.pointerType === "mouse" && e.button !== 0) return;
    flushKeys();
    const p = canvasPoint(e);
    const now = latest.current;
    const fixed: Axis = now.syncOn ? { mode: "sync", step: now.step } : { mode: "free", window: fitWindow(now.values) };
    const handle = hitTest(layoutAxis(now.values, now.ranges, SIZE, fixed), p.x, p.y);
    if (handle === undefined) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    gestureAxis.current = fixed;
    session.current = { id: e.pointerId, handle, start: latest.current.values, last: latest.current.values, moved: false, x: e.clientX, y: e.clientY, axis: fixed, at: p, extras: new Set() };
    setSelected(handle);
    setTouched(true);
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const s = session.current;
    if (s === null || e.pointerId !== s.id) return;
    if (!s.moved && Math.hypot(e.clientX - s.x, e.clientY - s.y) <= TAP_SLOP) return;
    s.moved = true;
    const p = canvasPoint(e);
    const isFine = fineRef.current || e.shiftKey || s.extras.size > 0;
    const next = snap(dragAxis(s.handle, p.x - s.at.x, p.y - s.at.y, s.last, latest.current.ranges, SIZE, s.axis, isFine));
    s.at = p;
    emit(s.last, next);
    s.last = next;
    setLive(next);
  };
  const finish = (e: PointerEvent<SVGSVGElement>, cancelled: boolean) => {
    const s = session.current;
    if (s !== null && e.pointerId !== s.id) {
      s.extras.delete(e.pointerId);
      setFingers(s.extras.size);
      return;
    }
    if (s === null || e.pointerId !== s.id) return;
    setFingers(0);
    session.current = null;
    setLive(null);
    setTouched(false);
    if (cancelled) {
      // The drag moved the engine but committed nothing: put it back.
      emit(s.last, s.start);
    } else if (s.moved) {
      commit(s.start, s.last, s.handle);
    } else {
      setEntry(s.handle as Stage);
    }
  };

  const onKeyDown = (handle: Handle) => (e: KeyboardEvent<SVGGElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      setEntry(handle);
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const base = keys.current?.last ?? latest.current.values;
    const next = snap((latest.current.syncOn ? nudgeHandleSync : nudgeHandle)(handle, e.key as EnvKey, e.shiftKey, base, latest.current.ranges));
    if (changedStages(base, next).length === 0) return;
    if (keys.current === null) {
      gestureAxis.current = latest.current.syncOn ? { mode: "sync", step: latest.current.step } : { mode: "free", window: fitWindow(base) };
      setTouched(true);
      keys.current = { timer: 0, start: base, last: next };
    } else window.clearTimeout(keys.current.timer);
    keys.current.last = next;
    keys.current.timer = window.setTimeout(flushKeys, KEY_COMMIT_MS);
    emit(base, next);
    setLive(next);
  };

  const entryControl = entry === null ? undefined : controlOf(model, entry);
  const entryValue = entryControl === undefined ? 0 : (params[entryControl.param] ?? entryControl.native.default) * entryControl.scale;

  return (
    <div className="cs-env" data-ctl={`panel.${channelId}.envelope`}>
      {given.sync !== undefined && (
        <div className="cs-env__mode">
          <Key
            ctl={`panel.${channelId}.${given.sync.on.param}`}
            toggle
            on={syncOn}
            label="Sync"
            ariaLabel={`Tempo sync ${syncOn ? "on" : "off"}: the envelope is one 1/16 step`}
            onClick={() => {
              // One command that only flips `sync`.
              liveParam({ kind: "instrument", channel: channelId, param: given.sync!.on.param }, syncOn ? 0 : 1);
              synthStore.getState().setInstrumentParam(channelId, given.sync!.on.param, syncOn ? 0 : 1);
            }}
          />
          {syncOn && (
            <span className="cs-env__step" data-ctl={`panel.${channelId}.env.step`}>
              {stepLabel(bpm)}
            </span>
          )}
        </div>
      )}
      <svg
        ref={svg}
        className="cs-env__svg"
        viewBox={`0 0 ${SIZE.width} ${SIZE.height}`}
        role="group"
        aria-label="Amp envelope: drag a point, or use the values below"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => finish(e, false)}
        onPointerCancel={(e) => finish(e, true)}
        onLostPointerCapture={(e) => finish(e, true)}
      >
        <rect className="cs-env__bg" x="0" y="0" width={SIZE.width} height={SIZE.height} rx="4" />
        {grid.x.map((x) => (
          <line key={`x${x}`} className="cs-env__grid" x1={x} y1={SIZE.pad} x2={x} y2={SIZE.height - SIZE.pad!} />
        ))}
        {grid.y.map((y) => (
          <line key={`y${y}`} className="cs-env__grid" x1={SIZE.pad} y1={y} x2={SIZE.width - SIZE.pad!} y2={y} />
        ))}
        <path className="cs-env__fill" d={fillPath(points)} />
        <path className="cs-env__curve" d={curvePath(points)} />
        {handlesOf(points).map((h) => {
          const p = displayPoint(points, h);
          const c = model.params[h]!;
          const value = shown[h] ?? c.native.default;
          const text = formatParam(value * c.scale, c.spec);
          const range = c.native;
          // The hold tab sits above the curve: its letter goes beside it, so no two letters overlap.
          const tab = h === "hold";
          const labelX = tab ? p.x + 13 : p.x;
          const labelY = tab ? p.y + 4 : p.y + 20 > SIZE.height - 2 ? p.y - 11 : p.y + 20;
          return (
            <g
              key={h}
              className={`cs-env__handle${selected === h ? " is-selected" : ""}`}
              role="slider"
              tabIndex={0}
              data-ctl={`panel.${channelId}.${c.param}`}
              aria-label={STAGE_LABEL[h]}
              aria-orientation="horizontal"
              aria-valuemin={range.min}
              aria-valuemax={range.max}
              aria-valuenow={value}
              aria-valuetext={h === "decay" ? `${text}, sustain ${formatParam(shown.sustain * 100, model.params.sustain.spec)}` : text}
              onKeyDown={onKeyDown(h)}
              onBlur={flushKeys}
              onFocus={() => setSelected(h)}
            >
              <circle className="cs-env__hit" cx={p.x} cy={p.y} r="22" />
              {selected === h && <circle className="cs-env__ring" cx={p.x} cy={p.y} r="12" />}
              <circle className="cs-env__dot" cx={p.x} cy={p.y} r={HANDLE_RADIUS} />
              {tab && <line className="cs-env__stem" x1={p.x} y1={p.y + HANDLE_RADIUS} x2={p.x} y2={p.y + HOLD_TAB} />}
              <text className="cs-env__letter" x={labelX} y={labelY} textAnchor={tab ? "start" : "middle"}>
                {STAGE_LETTER[h]}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="cs-env__tapes">
        {stages.map((s) => {
          const c = model.params[s]!;
          const shownValue = (shown[s] ?? c.native.default) * c.scale;
          const text = formatParam(shownValue, c.spec);
          return (
            <Tape key={s} size="s" ctl={`panel.${channelId}.${c.param}.value`} onClick={() => setEntry(s)} ariaLabel={`${STAGE_LABEL[s]} ${text}. Tap to type a value.`}>
              {STAGE_LETTER[s]} {text}
            </Tape>
          );
        })}
      </div>
      <Key ctl={`panel.${channelId}.env.fine`} toggle on={fine || fingers > 0} label="Fine" ariaLabel="Fine drag: a tenth as far. Shift or a second finger does the same." onClick={() => setFine(!fine)} />
      {entryControl !== undefined && entry !== null && (
        <NumberEntry
          open
          ctl={`panel.${channelId}.${entryControl.param}`}
          title={`${STAGE_LABEL[entry]}`}
          subtitle="amp envelope"
          value={entryValue}
          spec={entryControl.spec}
          taper={taperOf(entryControl)}
          onSet={(v) => {
            setEntry(null);
            if (v === entryValue) return;
            const song = Number((v / entryControl.scale).toFixed(6));
            liveParam({ kind: "instrument", channel: channelId, param: entryControl.param }, song);
            synthStore.getState().setInstrumentParam(channelId, entryControl.param, song);
          }}
          onClose={() => setEntry(null)}
        />
      )}
    </div>
  );
}
