// One immutable clip revision. Playback never enters these props; pattern/shape identity does.
import { memo, useCallback, useMemo, type MouseEvent } from "react";
import type { Block, Command, Pattern, Shape } from "@creation-studio/synth";
import { clipGainY, clipLevelCommand, fadePoints, kindOf, LANE_H, notesMini, peaksMini, seams, xOfBeat, type ClipOverlap, type PView } from "../playlist.ts";
import { modeOf } from "../stretchmode.ts";
import { AutoClip } from "./AutoClip.tsx";

const KIND_LABEL = { notes: "Notes", audio: "Audio", modulation: "Modulation" } as const;
export type PlaylistBlockActions = {
  open: (lane: string, block: string) => void;
  select: (lane: string, block: string) => void;
  context: (lane: string, block: string, event: MouseEvent<HTMLDivElement>) => void;
  menu: (lane: string, block: string) => void;
  toggleSteps: () => void;
  commit: (label: string, commands: Command[]) => void;
};
export type PlaylistBlockProps = {
  block: Block; pattern: Pattern; shape?: Shape;
  wave?: { peaks: number[]; duration: number }; bpm: number;
  lane: string; index: number; x: number; ppb: number; viewportWidth: number;
  name: string; colour?: string; stripes: string; position: string; bars: string;
  selected: boolean; muted: boolean; pastEnd: boolean; draft: boolean;
  desktop: boolean; enabled: boolean; tool: "paint" | "select" | "erase"; grid: number; steps: boolean;
  actions: PlaylistBlockActions;
};
export const PlaylistBlock = memo(function PlaylistBlock(p: PlaylistBlockProps) {
  const { block: b, pattern, actions, lane, x, ppb } = p;
  const kind = kindOf(pattern), w = Math.max(6, b.length * ppb);
  const clock = useMemo(() => ({ offset: b.offset, length: b.length, patternLength: pattern.lengthBeats, ppb }), [b.offset, b.length, pattern.lengthBeats, ppb]);
  const viewport = useMemo(() => ({ left: Math.max(0, -x), right: Math.max(Math.max(0, -x), Math.min(w, p.viewportWidth - x)) }), [x, w, p.viewportWidth]);
  const dashes = useMemo(() => notesMini({ patterns: [pattern] }, pattern.id, 96, clock), [pattern, clock]);
  const peaks = useMemo(() => pattern.kind === "audio" ? peaksMini(p.wave?.peaks, 96, { block: b, pattern, duration: p.wave?.duration ?? 0, bpm: p.bpm }) : [], [b, pattern, p.wave, p.bpm]);
  const open = useCallback(() => actions.open(lane, b.id), [actions, lane, b.id]);
  const select = useCallback(() => actions.select(lane, b.id), [actions, lane, b.id]);
  const menu = useCallback(() => actions.menu(lane, b.id), [actions, lane, b.id]);
  return <div
    className={`cs-pl__blk cs-pl__blk--${kind}${p.selected ? " is-sel" : ""}${p.muted ? " is-muted" : ""}${p.pastEnd ? " is-past-end" : ""}`}
    data-ctl={`playlist.block.${b.id}`}
    data-param-port={pattern.kind === "automation" ? "automation" : pattern.kind === "audio" ? "clip" : undefined}
    onDoubleClick={p.desktop || pattern.kind !== "midi" ? (e) => { e.preventDefault(); e.stopPropagation(); open(); } : undefined}
    onContextMenu={p.desktop || pattern.kind !== "midi" ? (e) => actions.context(lane, b.id, e) : undefined}
    onClick={p.desktop ? (e) => { if (e.detail === 0) select(); } : undefined}
    data-kind={kind} data-selected={p.selected ? "true" : undefined}
    style={{ left: x, width: w, top: p.index * LANE_H + 3, height: LANE_H - 6, ...(p.colour === undefined ? {} : { ["--blk" as string]: `var(--cs-cap-${p.colour})` }) }}
    aria-label={`${p.name}, ${KIND_LABEL[kind]}, ${p.position}, ${p.bars} bars${b.muted ? ", muted" : ""}`}>
    <span className="cs-pl__blkname" data-ctl={`playlist.block.${b.id}.title`}>{p.name}</span>
    {p.stripes && <span aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", height: 4 }}>{p.stripes.split(",").map((colour, i) => <i key={i} style={{ flex: 1, background: `var(--cs-cap-${colour})` }} />)}</span>}
    {pattern.kind === "automation" ? p.shape && <AutoClip viewport={viewport} shape={p.shape} block={b.id} clock={clock} height={LANE_H - 24}
      enabled={p.enabled} tool={p.tool} grid={p.grid} steps={p.steps} toggleSteps={actions.toggleSteps}
      select={select} open={open} menu={menu} commit={actions.commit} /> :
      <svg className={`cs-pl__mini${kind === "audio" ? " cs-pl__mini--peaks" : ""}`} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {kind === "notes" ? dashes.map((d, i) => <rect key={i} x={d.x * 100} y={6 + d.y * 82} width={Math.max(0.8 / w, d.w) * 100} height={8} rx="1.5" />) :
          peaks.map((v, i) => <rect key={i} x={i / peaks.length * 100} y={50 - v * 40} width={100 / peaks.length - 0.6} height={Math.max(0, v * 80)} />)}
      </svg>}
    {pattern.kind === "audio" && <>
      <svg className="cs-pl__fades" width={w} height={LANE_H - 6} aria-hidden="true">
        {(["fadeIn", "fadeOut"] as const).map((side) => {
          const fade = b[side];
          if (!fade) return null;
          const fw = fade.beats * ppb;
          return <g key={side} transform={`translate(${side === "fadeOut" ? w - fw : 0}, 16)`}><polygon points={`0,40 ${fadePoints(fade, side, fw)} ${fw},40`} /><polyline points={fadePoints(fade, side, fw)} fill="none" /></g>;
        })}
      </svg>
      <i className="cs-pl__fadehandle" data-ctl={`playlist.block.${b.id}.fadeIn`} title="Fade in: drag, Alt for free timing" style={{ left: Math.max(7, (b.fadeIn?.beats ?? 0) * ppb) - 6 }} />
      <i className="cs-pl__fadehandle" data-ctl={`playlist.block.${b.id}.fadeOut`} title="Fade out: drag, Alt for free timing" style={{ left: w - Math.max(7, (b.fadeOut?.beats ?? 0) * ppb) - 6 }} />
      <i className="cs-pl__gain" data-ctl={`playlist.block.${b.id}.gain`} title={`Gain ${b.gainDb ?? 0} dB; double-click to reset`}
        style={{ top: clipGainY(b.gainDb) - 8 }} onDoubleClick={(e) => { e.preventDefault(); e.stopPropagation(); actions.commit("Reset clip gain", [clipLevelCommand(lane, b.id, { gainDb: null })]); }} />
      {p.draft && <span className="cs-pl__gainvalue">{(b.gainDb ?? 0).toFixed(1)} dB</span>}
    </>}
    {(pattern.kind === "audio" && !pattern.loop ? [] : seams(b, pattern.lengthBeats)).map((s) => <i key={s} className="cs-pl__seam" style={{ left: (s - b.start) * ppb }} aria-hidden="true" />)}
    {pattern.kind === "audio" && modeOf(pattern) === "stretch" && <i className="cs-pl__mark" data-ctl={`playlist.block.${b.id}.stretch`} title="Stretch: follows the tempo, keeps the pitch" aria-hidden="true">S</i>}
    {w >= 44 && <i className="cs-pl__grip" aria-hidden="true" />}
  </div>;
});

export function NoteOverlap({ overlap: o, view, index }: { overlap: ClipOverlap; view: PView; index: number }) {
  return <i className="cs-pl__overlap" data-ctl={`playlist.overlap.${o.left.block.id}.${o.right.block.id}`} title="Overlapping note clips play together" aria-hidden="true"
    style={{ left: xOfBeat(view, o.start), width: (o.end - o.start) * view.ppb, top: index * LANE_H + 3, height: LANE_H - 6 }} />;
}

/** A visible playing clock paints at the display cadence; a stopped clock only watches seeks.
 * `read` mutates DOM refs, never React state. The caller supplies the audible position (R7). */
type ClockView = Partial<Pick<Window, "requestAnimationFrame" | "cancelAnimationFrame" | "setInterval" | "clearInterval">>;
export function watchPlaylistClock(read: () => void, visible: boolean, playing: boolean, host?: ClockView): (() => void) | undefined {
  if (!visible) return;
  // Resolved when used: the window showing the playlist when it has the method, else the global one.
  const view = {
    requestAnimationFrame: (f: FrameRequestCallback) => (host?.requestAnimationFrame ? host.requestAnimationFrame(f) : globalThis.requestAnimationFrame(f)),
    cancelAnimationFrame: (id: number) => (host?.cancelAnimationFrame ? host.cancelAnimationFrame(id) : globalThis.cancelAnimationFrame(id)),
    setInterval: (f: () => void, ms: number) => (host?.setInterval ? host.setInterval(f, ms) : globalThis.setInterval(f, ms)) as unknown as number,
    clearInterval: (id: number) => (host?.clearInterval ? host.clearInterval(id) : globalThis.clearInterval(id)),
  };
  read();
  // `view` is the window that shows the playlist (a detached popup has its own frames; the opener's may be throttled).
  if (!playing) {
    // Stopped: a ruler click or a key seek moves the line within 100 ms.
    const timer = view.setInterval(read, 100);
    return () => view.clearInterval(timer);
  }
  let frame = view.requestAnimationFrame(function tick() { read(); frame = view.requestAnimationFrame(tick); });
  return () => view.cancelAnimationFrame(frame);
}
