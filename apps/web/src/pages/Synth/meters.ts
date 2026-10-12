// Live meters: the numbers the engine measures (a strip's peak, the compressor's and limiter's gain
// reduction), turned into what a meter shows. The maths is pure and tested; `useMeter` is the one
// animation loop of the page: a single requestAnimationFrame loop that runs only while some meter is on
// screen, and reads the transport (audio.ts sampleMeter) for each subscriber.
//
// Peak: dBFS with a fall-off of about 20 dB per second (it rises at once), a clip mark above -0.1 dBFS held for a
// second. Gain reduction: dB = 20 log10(1 - x) for the engine's linear x (0 = none). Every meter also has its
// value as text, so nothing is shown by colour or by a bar alone.
import { useEffect, useRef, useState } from "react";
import { sampleMeter } from "./audio.ts";
import { clamp01, levelToDb, METER_FLOOR_DB } from "./controls/logic.ts";
import type { ParamTarget } from "./params.ts";

/** What a meter reads: a strip (a channel, a bus, the master) or the `reduction` of an insert (comp, limiter). */
export type MeterSource = { kind: "strip"; target: Extract<ParamTarget, { kind: "strip" | "bus" | "master" }> } | { kind: "reduction"; owner: string; node: string };

export const FALL_DB_PER_S = 20;
export const CLIP_DB = -0.1;
export const CLIP_HOLD_MS = 1000;

export type PeakState = { /** The dBFS shown (falling). */ db: number; /** When it was last updated, ms. */ at: number; /** The clip mark is on until this time, ms. */ clipUntil: number };

/** A linear peak (1 = 0 dBFS) to dBFS, floored at -120. */
export const peakToDb = (linear: number): number => levelToDb(linear);

/**
 * One frame of a peak meter: rises to a new peak at once and falls at FALL_DB_PER_S; a peak above CLIP_DB holds the
 * clip mark for CLIP_HOLD_MS. `linear` is the larger of the two channels' peaks.
 */
export function stepPeak(prev: PeakState | undefined, linear: number, now: number): PeakState {
  const db = peakToDb(linear);
  const fallen = prev === undefined ? -Infinity : prev.db - (FALL_DB_PER_S * Math.max(0, now - prev.at)) / 1000;
  return { db: Math.max(db, fallen, -120), at: now, clipUntil: db > CLIP_DB ? now + CLIP_HOLD_MS : (prev?.clipUntil ?? 0) };
}

export const isClipping = (s: PeakState | undefined, now: number): boolean => s !== undefined && now < s.clipUntil;

/** The gain reduction in dB for the engine's linear reduction x (0 = none, toward 1 = all): 20 log10(1 - x), never below -60. */
export function reductionDb(x: number): number {
  if (!Number.isFinite(x) || x <= 0) return 0;
  return Math.max(-60, 20 * Math.log10(Math.max(1e-6, 1 - x)));
}

/** Below this estimated input level (dBFS) a compressor has no signal to act on: its meter's reading is then not a reduction (LABS section 67: it reads 0.99 on silence). */
export const SIGNAL_FLOOR_DB = -70;

export type ReductionReadout = { kind: "waiting" } | { kind: "nosignal" } | { kind: "reduction"; db: number; fill: number };

/**
 * What a keyed compressor's reduction place shows. `reduction` is its meter; `level` is the peak of the strip it sits on (after the insert), so the input is
 * estimated as that level plus the reduction. With no estimated input above SIGNAL_FLOOR_DB the reading is "no signal", never a full reduction. Pure.
 */
export function reductionReadout(reduction: MeterReading, level: MeterReading): ReductionReadout {
  if (reduction === undefined || reduction.kind !== "reduction" || level === undefined || level.kind !== "level") return { kind: "waiting" };
  const input = level.db - reduction.db;
  if (!(input > SIGNAL_FLOOR_DB)) return { kind: "nosignal" };
  return { kind: "reduction", db: reduction.db, fill: reduction.fill };
}

/** How far up a level meter fills (0..1): -60 dBFS at the bottom, 0 dBFS at the top. */
export const levelFill = (db: number): number => clamp01((db - METER_FLOOR_DB) / -METER_FLOOR_DB);
/** How far a reduction meter fills (0..1): 0 dB none, 24 dB or more full. */
export const reductionFill = (db: number): number => clamp01(-db / 24);

/** "−12.3 dB", "−∞ dB" below the floor, "—" when there is no reading. */
export function dbText(db: number | undefined): string {
  if (db === undefined || Number.isNaN(db)) return "—";
  if (db <= -90) return "−∞ dB";
  const body = Math.abs(db).toFixed(1);
  return `${Number(body) === 0 ? "" : db < 0 ? "−" : "+"}${body} dB`;
}

export type MeterReading = { kind: "level"; db: number; fill: number; clip: boolean } | { kind: "reduction"; db: number; fill: number } | undefined;

/** The reading for one frame from what the transport gave (undefined = no meter or the audio is off). Pure. */
export function readingOf(raw: { left: number; right: number } | { value: number } | undefined, source: MeterSource, prev: PeakState | undefined, now: number): { reading: MeterReading; state: PeakState | undefined } {
  if (raw === undefined) return { reading: undefined, state: undefined };
  if (source.kind === "reduction") {
    const value = (raw as { value: number }).value;
    if (Number.isNaN(value)) return { reading: undefined, state: undefined };
    const db = reductionDb(value);
    return { reading: { kind: "reduction", db, fill: reductionFill(db) }, state: undefined };
  }
  const { left, right } = raw as { left: number; right: number };
  if (Number.isNaN(left) && Number.isNaN(right)) return { reading: undefined, state: undefined };
  const state = stepPeak(prev, Math.max(Number.isNaN(left) ? 0 : left, Number.isNaN(right) ? 0 : right), now);
  return { reading: { kind: "level", db: state.db, fill: levelFill(state.db), clip: isClipping(state, now) }, state };
}

// ---------- the loop ----------

type Sub = { source: MeterSource; state: PeakState | undefined; push: (r: MeterReading) => void; last: number };
const subs = new Set<Sub>();
let frame = 0;
/** About 30 readings a second is plenty for a text and a bar. */
const MIN_GAP_MS = 33;

function tick(now: number) {
  frame = 0;
  for (const s of subs) {
    if (now - s.last < MIN_GAP_MS) continue;
    s.last = now;
    const { reading, state } = readingOf(sampleMeter(s.source), s.source, s.state, now);
    s.state = state;
    s.push(reading);
  }
  if (subs.size > 0 && typeof document !== "undefined" && document.visibilityState === "visible") frame = requestAnimationFrame(tick);
}

function subscribe(source: MeterSource, push: (r: MeterReading) => void): () => void {
  const sub: Sub = { source, state: undefined, push, last: 0 };
  subs.add(sub);
  if (frame === 0) frame = requestAnimationFrame(tick);
  return () => {
    subs.delete(sub);
    if (subs.size === 0 && frame !== 0) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };
}

/** Restart the loop when the page comes back to the front (the loop stops while hidden). */
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && subs.size > 0 && frame === 0) frame = requestAnimationFrame(tick);
  });
}

/** The live reading of a meter, or undefined while there is none (audio off, no such unit, engine not reporting yet). */
export function useMeter(source: MeterSource | undefined): MeterReading {
  const [reading, setReading] = useState<MeterReading>(undefined);
  const key = source === undefined ? "" : JSON.stringify(source);
  const latest = useRef(source);
  latest.current = source;
  useEffect(() => {
    if (latest.current === undefined) {
      setReading(undefined);
      return;
    }
    return subscribe(latest.current, setReading);
  }, [key]);
  return reading;
}
