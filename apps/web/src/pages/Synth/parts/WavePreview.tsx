// The selected pad's waveform with S and E handles bound to the pad's start and end (fractions of the
// sample). Drag a handle (44 units of hit area), or type the value with the Start and End tapes beside it:
// the tap alternative. While a handle is dragged its value goes to the engine (liveParam); the song is
// edited once when it is let go. Arrow keys on a focused handle move it (Shift for fine), joined into one
// edit after half a second, as on the knobs.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { liveParam, setTouched } from "../audio.ts";
import { padParam } from "../drumkit.ts";
import { paramValue } from "../params.ts";
import { synthStore, useSynth } from "../store.ts";

const W = 360, H = 96;
/** The closest the two handles may come, as a fraction of the sample. */
export const MIN_REGION = 0.02;
const KEY_MS = 500;

type Region = { start: number; end: number };
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** Move one handle to `value` (0..1), keeping the region at least MIN_REGION wide. Pure. */
export function moveHandle(region: Region, handle: "start" | "end", value: number): Region {
  return handle === "start" ? { ...region, start: clamp(value, 0, region.end - MIN_REGION) } : { ...region, end: clamp(value, region.start + MIN_REGION, 1) };
}

/** The handle nearest x (canvas units), within the 22-unit reach of a 44 unit target, or undefined. */
export function pickHandle(region: Region, x: number, reach = 22): "start" | "end" | undefined {
  const ds = Math.abs(x - region.start * W), de = Math.abs(x - region.end * W);
  if (Math.min(ds, de) > reach) return undefined;
  return ds <= de ? "start" : "end";
}

export function WavePreview({ channelId, pad, peaks }: { channelId: string; pad: number; peaks: number[] | undefined }) {
  const startV = useSynth((s) => paramValue(s.song, { kind: "instrument", channel: channelId, param: padParam(pad, "start") })) ?? 0;
  const endV = useSynth((s) => paramValue(s.song, { kind: "instrument", channel: channelId, param: padParam(pad, "end") })) ?? 1;
  const [live, setLive] = useState<Region | null>(null);
  const region = live ?? { start: startV, end: endV };
  const svg = useRef<SVGSVGElement>(null);
  const session = useRef<{ id: number; handle: "start" | "end"; start: Region; last: Region } | null>(null);
  const keys = useRef<{ timer: number; start: Region; last: Region } | null>(null);
  const latest = useRef({ startV, endV });
  latest.current = { startV, endV };

  const target = (name: "start" | "end") => ({ kind: "instrument", channel: channelId, param: padParam(pad, name) }) as const;
  const commit = (from: Region, to: Region) => {
    for (const h of ["start", "end"] as const) if (to[h] !== from[h]) synthStore.getState().setInstrumentParam(channelId, padParam(pad, h), Number(to[h].toFixed(4)));
  };
  const emit = (to: Region, from: Region) => {
    for (const h of ["start", "end"] as const) if (to[h] !== from[h]) liveParam(target(h), Number(to[h].toFixed(4)));
  };
  const flushKeys = () => {
    const k = keys.current;
    if (k === null) return;
    window.clearTimeout(k.timer);
    keys.current = null;
    setLive(null);
    commit(k.start, k.last);
    setTouched(false);
  };
  useEffect(() => () => flushKeys(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const point = (e: { clientX: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return r.width > 0 ? ((e.clientX - r.left) / r.width) * W : 0;
  };
  const onDown = (e: PointerEvent<SVGSVGElement>) => {
    if (session.current !== null) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    flushKeys();
    const now = { start: latest.current.startV, end: latest.current.endV };
    const handle = pickHandle(now, point(e));
    if (handle === undefined) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    session.current = { id: e.pointerId, handle, start: now, last: now };
    setTouched(true);
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const s = session.current;
    if (s === null || e.pointerId !== s.id) return;
    const next = moveHandle(s.last, s.handle, point(e) / W);
    emit(next, s.last);
    s.last = next;
    setLive(next);
  };
  const finish = (e: PointerEvent<SVGSVGElement>, cancelled: boolean) => {
    const s = session.current;
    if (s === null || e.pointerId !== s.id) return;
    session.current = null;
    setLive(null);
    setTouched(false);
    if (cancelled) emit(s.start, s.last);
    else commit(s.start, s.last);
  };
  const onKey = (handle: "start" | "end") => (e: KeyboardEvent<SVGGElement>) => {
    const dir = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
    if (dir === 0) return;
    e.preventDefault();
    const base = keys.current?.last ?? { start: latest.current.startV, end: latest.current.endV };
    const next = moveHandle(base, handle, base[handle] + dir * (e.shiftKey ? 0.002 : 0.01));
    if (next[handle] === base[handle]) return;
    if (keys.current === null) {
      setTouched(true);
      keys.current = { timer: 0, start: base, last: next };
    } else window.clearTimeout(keys.current.timer);
    keys.current.last = next;
    keys.current.timer = window.setTimeout(flushKeys, KEY_MS);
    emit(next, base);
    setLive(next);
  };

  const bars = peaks ?? [];
  const bw = bars.length > 0 ? W / bars.length : 0;
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  return (
    <svg
      ref={svg}
      className="cs-wave"
      viewBox={`0 0 ${W} ${H}`}
      role="group"
      aria-label="Sample waveform: drag S and E to set where the sound starts and ends"
      data-ctl="drums.wave"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={(e) => finish(e, false)}
      onPointerCancel={(e) => finish(e, true)}
      onLostPointerCapture={(e) => finish(e, true)}
    >
      <rect className="cs-wave__bg" x="0" y="0" width={W} height={H} rx="4" />
      {bars.map((p, i) => (
        <line key={i} className="cs-wave__bar" x1={i * bw + bw / 2} x2={i * bw + bw / 2} y1={H / 2 - p * (H / 2 - 6)} y2={H / 2 + p * (H / 2 - 6)} />
      ))}
      {bars.length === 0 && <text className="cs-wave__none" x={W / 2} y={H / 2} textAnchor="middle">no waveform</text>}
      <rect className="cs-wave__cut" x="0" y="0" width={region.start * W} height={H} />
      <rect className="cs-wave__cut" x={region.end * W} y="0" width={(1 - region.end) * W} height={H} />
      {(["start", "end"] as const).map((h) => {
        const x = region[h] * W;
        return (
          <g
            key={h}
            className="cs-wave__handle"
            role="slider"
            tabIndex={0}
            data-ctl={`drums.${h}`}
            aria-label={h === "start" ? "Start" : "End"}
            aria-orientation="horizontal"
            aria-valuemin={0}
            aria-valuemax={1}
            aria-valuenow={region[h]}
            aria-valuetext={pct(region[h])}
            onKeyDown={onKey(h)}
            onBlur={flushKeys}
          >
            <rect className="cs-wave__hit" x={x - 22} y="0" width="44" height={H} />
            <line className="cs-wave__line" x1={x} x2={x} y1="0" y2={H} />
            <rect className="cs-wave__tab" x={h === "start" ? x : x - 18} y="0" width="18" height="18" rx="3" />
            <text className="cs-wave__letter" x={h === "start" ? x + 9 : x - 9} y="13" textAnchor="middle">{h === "start" ? "S" : "E"}</text>
          </g>
        );
      })}
    </svg>
  );
}
