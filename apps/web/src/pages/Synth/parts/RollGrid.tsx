// The Roll's drawing parts: the time ruler (bars, beats, the kick's hits, the pattern's end, the playhead), the keyboard column, the grid with its notes and
// ghosts, and the lanes under it (velocity, slide, accent). They draw from props and report pointers; what a pointer means is in rollgesture.ts, and every
// number in roll.ts. All of it is plain SVG and buttons, so it renders in a test.
import type { Note, Song } from "@creation-studio/synth";
import type { KeyboardEvent, PointerEvent, ReactNode, Ref } from "react";
import { isBlackKey, isC, isTonic, inScale, noteRect, pitchName, xOfBeat, yOfRow, type Ghost, type Pt, type RowMap, type View } from "../roll.ts";
import type { Cap } from "../params.ts";
import type { Lane } from "../rollui.ts";

export const KEY_COL = 52;
export const RULER_H = 30;
export const LANE_H = 96;

const capVar = (cap: Cap) => `var(--cs-cap-${cap})`;

/** The first and last row that touch the view. */
const rowSpan = (v: View, h: number, rows: number) => ({ from: Math.max(0, Math.floor(v.y)), to: Math.min(rows - 1, Math.ceil(v.y + h / v.rowPx)) });

export type RulerProps = { width: number; view: View; lengthBeats: number; beatsPerBar: number; kicks: readonly number[]; playhead: number | undefined };

/** Bars and beats along the top, the kick's hits as marks (so a bass note can be put against them), the pattern's end, and the playhead. */
export function Ruler({ width, view, lengthBeats, beatsPerBar, kicks, playhead }: RulerProps) {
  const first = Math.max(0, Math.floor(view.x)), last = Math.ceil(view.x + width / view.ppb);
  const items: ReactNode[] = [];
  for (let b = first; b <= last; b++) {
    const x = xOfBeat(view, b);
    const bar = b % beatsPerBar === 0;
    items.push(<line key={`t${b}`} x1={x} x2={x} y1={bar ? 4 : 16} y2={RULER_H - 9} className={bar ? "cs-roll__tick cs-roll__tick--bar" : "cs-roll__tick"} />);
    if (bar && x < width - 8) items.push(<text key={`n${b}`} x={x + 4} y={14} className="cs-roll__num">{b / beatsPerBar + 1}</text>);
  }
  return (
    <svg className="cs-roll__ruler" width={width} height={RULER_H} viewBox={`0 0 ${width} ${RULER_H}`} role="img" aria-label="Time ruler: bars and beats, with the kick's hits marked" data-ctl="roll.ruler">
      {items}
      {kicks.map((k, i) => {
        const x = xOfBeat(view, k);
        return x < -6 || x > width + 6 ? null : <rect key={`k${i}`} x={x - 3} y={RULER_H - 9} width={6} height={7} rx={1} className="cs-roll__kick" data-ctl="roll.kick" />;
      })}
      <line x1={xOfBeat(view, lengthBeats)} x2={xOfBeat(view, lengthBeats)} y1={0} y2={RULER_H} className="cs-roll__end" />
      {playhead !== undefined && <path d={`M${xOfBeat(view, playhead) - 5} 0h10l-5 8z`} className="cs-roll__head" data-ctl="roll.playhead.mark" />}
    </svg>
  );
}

export type KeysProps = { height: number; view: View; map: RowMap; classes: readonly number[] | undefined; songKey: Song["key"]; onKey: (pitch: number) => void; channelName: string };

/** The note names down the left, in the same rows as the grid. Tap one to hear it. Scale rows are lit, C rows are marked, the tonic carries a dot. */
export function Keys({ height, view, map, classes, songKey, onKey, channelName }: KeysProps) {
  const { from, to } = rowSpan(view, height, map.pitches.length);
  const out: ReactNode[] = [];
  for (let r = from; r <= to; r++) {
    const pitch = map.pitches[r]!;
    out.push(
      <button
        key={pitch}
        type="button"
        className={`cs-roll__pkey${isBlackKey(pitch) ? " is-black" : ""}${classes !== undefined && inScale(pitch, classes) ? " is-scale" : ""}${isC(pitch) ? " is-c" : ""}`}
        style={{ top: yOfRow(view, r), height: view.rowPx }}
        data-ctl={`roll.pkey.${pitch}`}
        aria-label={`Hear ${pitchName(pitch)} on ${channelName}`}
        onClick={() => onKey(pitch)}
      >
        <span>{pitchName(pitch)}</span>
        {isTonic(pitch, songKey) && <i aria-hidden="true">●</i>}
      </button>,
    );
  }
  return (
    <div className="cs-roll__keys" style={{ width: KEY_COL, height }} data-ctl="roll.keys">
      {out}
    </div>
  );
}

export type GridProps = {
  width: number;
  height: number;
  view: View;
  map: RowMap;
  classes: readonly number[] | undefined;
  songKey: Song["key"];
  notes: readonly Note[];
  selection: readonly string[];
  ghosts: readonly Ghost[];
  ghostCap: (channel: string) => { cap: Cap; label: string };
  cap: Cap;
  lengthBeats: number;
  grid: number;
  beatsPerBar: number;
  playhead: number | undefined;
  box: { a: Pt; b: Pt } | undefined;
  tool: string;
  pointer: {
    onPointerDown: (e: PointerEvent<SVGSVGElement>) => void;
    onPointerMove: (e: PointerEvent<SVGSVGElement>) => void;
    onPointerUp: (e: PointerEvent<SVGSVGElement>) => void;
    onPointerCancel: (e: PointerEvent<SVGSVGElement>) => void;
    onKeyDown: (e: KeyboardEvent<SVGSVGElement>) => void;
    onDoubleClick?: React.MouseEventHandler<SVGSVGElement>;
  };
  svgRef?: Ref<SVGSVGElement>;
};

export function Grid(p: GridProps) {
  const { view: v, width: w, height: h, map } = p;
  const { from, to } = rowSpan(v, h, map.pitches.length);
  const rows: ReactNode[] = [];
  for (let r = from; r <= to; r++) {
    const pitch = map.pitches[r]!;
    const cls = ["cs-roll__row", isBlackKey(pitch) ? "is-black" : "", p.classes !== undefined && inScale(pitch, p.classes) ? "is-scale" : "", isC(pitch) ? "is-c" : "", isTonic(pitch, p.songKey) ? "is-tonic" : ""].filter(Boolean).join(" ");
    rows.push(<rect key={pitch} x={0} y={yOfRow(v, r)} width={w} height={v.rowPx} className={cls} data-pitch={pitch} />);
  }
  const lines: ReactNode[] = [];
  const firstBeat = Math.max(0, Math.floor(v.x)), lastBeat = Math.ceil(v.x + w / v.ppb);
  const showCells = p.grid * v.ppb >= 9 && p.grid < 1;
  if (showCells) {
    for (let c = Math.floor(firstBeat / p.grid); c * p.grid <= lastBeat; c++) {
      const b = c * p.grid;
      if (Math.abs(b - Math.round(b)) < 1e-6) continue;
      lines.push(<line key={`c${c}`} x1={xOfBeat(v, b)} x2={xOfBeat(v, b)} y1={0} y2={h} className="cs-roll__cell" />);
    }
  }
  for (let b = firstBeat; b <= lastBeat; b++) lines.push(<line key={`b${b}`} x1={xOfBeat(v, b)} x2={xOfBeat(v, b)} y1={0} y2={h} className={b % p.beatsPerBar === 0 ? "cs-roll__bar" : "cs-roll__beat"} />);
  const endX = xOfBeat(v, p.lengthBeats);
  const sel = new Set(p.selection);
  return (
    <svg
      ref={p.svgRef}
      className={`cs-roll__grid is-${p.tool}`}
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      role="application"
      tabIndex={0}
      aria-label="Piano roll grid. Arrow keys move the selected notes, Alt with the arrows changes their length, Delete removes them."
      data-ctl="roll.grid"
      {...p.pointer}
    >
      {rows}
      {lines}
      {endX < w && <rect x={Math.max(0, endX)} y={0} width={w - Math.max(0, endX)} height={h} className="cs-roll__beyond" data-ctl="roll.beyond" />}
      <line x1={endX} x2={endX} y1={0} y2={h} className="cs-roll__end" />
      {p.ghosts.map((g, i) => {
        const r = noteRect(g.note, v, map);
        if (r === undefined || r.x > w || r.x + r.w < 0 || r.y > h || r.y + r.h < 0) return null;
        const { cap, label } = p.ghostCap(g.channel);
        return (
          <g key={`g${i}`} className="cs-roll__ghost" data-ctl="roll.ghost" style={{ stroke: capVar(cap) }}>
            <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={3} />
            {r.w > 18 && <text x={r.x + 5} y={r.y + r.h / 2 + 4} style={{ fill: capVar(cap) }}>{label}</text>}
          </g>
        );
      })}
      {p.notes.map((n) => {
        const r = noteRect(n, v, map);
        if (r === undefined || r.x > w || r.x + r.w < 0 || r.y > h || r.y + r.h < 0) return null;
        const beyond = n.start >= p.lengthBeats - 1e-6;
        const cls = ["cs-roll__note", sel.has(n.id) ? "is-selected" : "", n.slide ? "has-slide" : "", n.accent ? "has-accent" : "", beyond ? "is-beyond" : "", n.muted ? "is-muted" : ""].filter(Boolean).join(" ");
        return (
          <g key={n.id} className={cls} data-ctl={`roll.note.${n.id}`} data-pitch={n.pitch} data-start={n.start}>
            <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={3} className="cs-roll__body" style={{ fill: capVar(p.cap), fillOpacity: 0.35 + 0.65 * n.velocity }} />
            {r.w > 14 && <rect x={r.x + r.w - 5} y={r.y} width={5} height={r.h} className="cs-roll__grip" />}
            {r.w > 40 && <rect x={r.x} y={r.y} width={4} height={r.h} className="cs-roll__grip" />}
            {n.slide && <path d={`M${r.x - 12} ${r.y + r.h / 2 + 4}q6 -10 12 0`} className="cs-roll__tie" />}
            {n.accent && <path d={`M${Math.max(r.x + 2, r.x + r.w - 14)} ${r.y + 2}h12v12z`} className="cs-roll__acc" />}
            {sel.has(n.id) && <rect x={r.x - 1} y={r.y - 1} width={r.w + 2} height={r.h + 2} rx={4} className="cs-roll__ring" />}
          </g>
        );
      })}
      {p.playhead !== undefined && <line x1={xOfBeat(v, p.playhead)} x2={xOfBeat(v, p.playhead)} y1={0} y2={h} className="cs-roll__playhead" data-ctl="roll.playhead" />}
      {p.box !== undefined && <rect x={Math.min(p.box.a.x, p.box.b.x)} y={Math.min(p.box.a.y, p.box.b.y)} width={Math.abs(p.box.a.x - p.box.b.x)} height={Math.abs(p.box.a.y - p.box.b.y)} className="cs-roll__box" data-ctl="roll.box" />}
    </svg>
  );
}

// ---------- lanes ----------

export type LanesProps = {
  width: number;
  view: View;
  lane: Lane;
  notes: readonly Note[];
  selection: readonly string[];
  cap: Cap;
  lengthBeats: number;
  svgRef?: Ref<SVGSVGElement>;
  pointer: {
    onPointerDown: (e: PointerEvent<SVGSVGElement>) => void;
    onPointerMove: (e: PointerEvent<SVGSVGElement>) => void;
    onPointerUp: (e: PointerEvent<SVGSVGElement>) => void;
    onPointerCancel: (e: PointerEvent<SVGSVGElement>) => void;
  };
};

/** The x where a note's mark sits in a lane: a little right of its start, so the mark is under the note. */
export const laneX = (v: View, n: Pick<Note, "start" | "duration">): number => xOfBeat(v, n.start) + Math.min(7, (n.duration * v.ppb) / 2);

/** The note whose mark is nearest an x (within `reach` px), the later one on a tie; undefined when none is near. */
export function nearestMark(notes: readonly Note[], v: View, x: number, reach = 22): Note | undefined {
  let best: Note | undefined, bestD = reach + 1;
  for (const n of notes) {
    const d = Math.abs(laneX(v, n) - x);
    if (d <= reach && d <= bestD) (best = n), (bestD = d);
  }
  return best;
}

export function Lanes({ width, view: v, lane, notes, selection, cap, lengthBeats, svgRef, pointer }: LanesProps) {
  const sel = new Set(selection);
  const marks = notes.filter((n) => xOfBeat(v, n.start) > -20 && xOfBeat(v, n.start) < width + 20);
  const endX = xOfBeat(v, lengthBeats);
  return (
    <svg ref={svgRef} className={`cs-roll__lane is-${lane}`} width={width} height={LANE_H} viewBox={`0 0 ${width} ${LANE_H}`} role="group" aria-label={lane === "velocity" ? "Velocity bars: drag a bar up or down" : lane === "slide" ? "Slide marks: tap a note's mark" : "Accent marks: tap a note's mark"} data-ctl={`roll.lane.${lane}`} {...pointer}>
      <rect x={0} y={0} width={width} height={LANE_H} className="cs-roll__lanebg" />
      {endX < width && <rect x={Math.max(0, endX)} y={0} width={width - Math.max(0, endX)} height={LANE_H} className="cs-roll__beyond" />}
      {lane === "velocity" &&
        marks.map((n) => {
          const x = laneX(v, n), bar = Math.max(2, n.velocity * (LANE_H - 8));
          return <rect key={n.id} x={x - 7} y={LANE_H - 4 - bar} width={14} height={bar} rx={2} className={`cs-roll__vbar${sel.has(n.id) ? " is-selected" : ""}`} style={{ fill: capVar(cap) }} data-ctl={`roll.vel.${n.id}`} data-velocity={Math.round(n.velocity * 127)} />;
        })}
      {lane !== "velocity" &&
        marks.map((n) => {
          const x = laneX(v, n), on = lane === "slide" ? n.slide : n.accent;
          return (
            <g key={n.id} className={`cs-roll__mark${on ? " is-on" : ""}${sel.has(n.id) ? " is-selected" : ""}`} data-ctl={`roll.${lane}.${n.id}`} data-on={on ? "1" : "0"}>
              <circle cx={x} cy={LANE_H / 2} r={13} />
              <text x={x} y={LANE_H / 2 + 5} textAnchor="middle">{lane === "slide" ? (on ? "S" : "·") : on ? "!" : "·"}</text>
            </g>
          );
        })}
    </svg>
  );
}
