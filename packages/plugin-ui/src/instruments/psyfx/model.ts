// FX3, "the sweep": one note's five curves, with the shipped Faust bend and a data-only step painter.
import { parsePsyfxSeq, seqAt, seqWithParams, type PsyfxPattern } from "@creation-studio/synth";
import type { ParamBridge } from "../../bridge.ts";
import { startDrag } from "../../kit/gestures.ts";
import { clamp, rangeOf, toNorm } from "../../kit/values.ts";

export const CURVES = [
  { id: "pitch", label: "Pitch" }, { id: "cutoff", label: "Filter" }, { id: "amp", label: "Level" },
  { id: "pan", label: "Pan" }, { id: "fx_depth", label: "FX depth" },
] as const;
export type CurveId = typeof CURVES[number]["id"];
export type Handle = "start" | "end" | "bend";
export const TAB_IDS = ["sources", "filter", "effects", "seq", "mod"];
export const LANES = [
  { id: "pitch", label: "Pitch", min: -24, max: 24 }, { id: "filter", label: "Filter", min: 0, max: 1 },
  { id: "gate", label: "Gate", min: 0, max: 1 }, { id: "fx", label: "FX depth", min: 0, max: 1 },
  { id: "prob", label: "Chance", min: 0, max: 1 },
] as const;
export type LaneId = typeof LANES[number]["id"];
export const valueOf = (bridge: ParamBridge, param: string, applied = false) => {
  const v = bridge.get(param);
  return v.gesture ?? (applied ? v.applied : undefined) ?? v.base;
};
/** Faust pfx_curve interpolates values, including Hz, before the log display axis. */
export const bendAt = (t: number, bend: number) => t / Math.max(0.05, 1 + bend * 0.95 * (t - 1));
export function endpoints(bridge: ParamBridge, id: CurveId, applied = false) {
  const a = valueOf(bridge, `${id}_start`, applied), b = valueOf(bridge, `${id}_end`, applied);
  const def = (suffix: string) => bridge.spec.params.find((p) => p.name === `${id}_${suffix}`)!.default;
  const reverse = valueOf(bridge, "mode", applied) === 1 && a === def("start") && b === def("end");
  return reverse ? [b, a] as const : [a, b] as const;
}
export function curveValue(bridge: ParamBridge, id: CurveId, t: number, applied = false) {
  const [a, b] = endpoints(bridge, id, applied);
  const progress = valueOf(bridge, "mode", applied) === 4 ? 1 - Math.abs(2 * t - 1) : t;
  return a + (b - a) * bendAt(progress, valueOf(bridge, `${id}_bend`, applied));
}
export function curveNorm(bridge: ParamBridge, id: CurveId, t: number, applied = false) {
  return toNorm(rangeOf(bridge.spec.params.find((p) => p.name === `${id}_start`)!, id === "cutoff" ? "log" : "lin"), curveValue(bridge, id, t, applied));
}
export function curvePath(bridge: ParamBridge, id: CurveId, applied = false) {
  return Array.from({ length: 121 }, (_, i) => `${i ? "L" : "M"}${(30 + i / 120 * 880).toFixed(2)} ${(246 - curveNorm(bridge, id, i / 120, applied) * 150).toFixed(2)}`).join(" ");
}
export function beginCurveDrag(bridge: ParamBridge, id: CurveId, handle: Handle) {
  const param = `${id}_${handle}`;
  return startDrag(bridge, param, rangeOf(bridge.spec.params.find((p) => p.name === param)!, id === "cutoff" && handle !== "bend" ? "log" : "lin"));
}
export function readSeq(bridge: ParamBridge): PsyfxPattern {
  const parsed = parsePsyfxSeq(bridge.context?.seq?.());
  return parsePsyfxSeq(seqWithParams(parsed, Object.fromEntries(["seq_steps", "seq_rate", "seq_swing"].map((p) => [p, valueOf(bridge, p)]))));
}
/** Each drag owns a detached draft. Interpolate skipped cells; never mutate context or dispatch per cell. */
export function beginSeqPaint(bridge: ParamBridge, lane: LaneId) {
  const draft = structuredClone(readSeq(bridge)), def = LANES.find((l) => l.id === lane)!;
  let previous: { step: number; value: number } | undefined, changed = false, open = true;
  const write = (step: number, value: number) => {
    const v = lane === "pitch" ? Math.round(value) : value;
    if (draft.lanes[lane][step] !== v) changed = true;
    draft.lanes[lane][step] = v;
  };
  return {
    draft,
    get changed() { return changed; },
    move(step: number, norm: number) {
      if (!open) return;
      const i = clamp(Math.floor(step), 0, draft.steps - 1), v = def.min + clamp(norm, 0, 1) * (def.max - def.min);
      if (previous && previous.step !== i) {
        const direction = i > previous.step ? 1 : -1;
        for (let j = previous.step + direction; j !== i; j += direction) write(j, previous.value + (v - previous.value) * (j - previous.step) / (i - previous.step));
      }
      write(i, v); previous = { step: i, value: v };
    },
    async end() { if (!open) return false; open = false; return changed ? (await bridge.action("seq", draft)) === true : false; },
    cancel() { open = false; },
  };
}
/** Visual audition step, measured from a held key: the engine's own `seqAt` (swing and the 1e-10 beat bias included), so
 * the painted cell agrees with the voice at the same beat. The audible song frame and the transport loop are not on the
 * bridge yet; until a host feed exists this counts from the key, so it can differ from the voice inside a song loop. */
export function auditionStep(pattern: PsyfxPattern, elapsedSeconds: number, bpm: number) {
  return seqAt(pattern, Math.max(0, elapsedSeconds) * bpm / 60, bpm, 0).step;
}

/** A view-only lane change abandons the previous draft; it never edits the song. */
export function switchSeqLane(index: number, painter?: { cancel(): void }): LaneId {
  painter?.cancel();
  return LANES[Math.max(0, Math.min(LANES.length - 1, index))]!.id;
}
