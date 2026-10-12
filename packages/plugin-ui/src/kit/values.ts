// Pure value maths of the kit (plugin-spec §3): the taper between a parameter's value and its 0..1 position, the display
// text with its unit, and the parser behind the knob's number entry ("3.24k", "−6", "50%", "a4"). No React, no DOM: the
// gestures and the tests use these directly.
import type { ParamSpecN } from "@creation-studio/synth";

/** The display options of one control: the layout item's overrides joined to the parameter's spec. */
export type ValueFormat = {
  unit?: string;
  /** A 0..1 value shown and typed as 0..100 %. */
  percent?: boolean;
  /** A pitch in Hz: "show" prints the nearest note and cents beside the value. */
  note?: "show" | "accept";
};

export type Range = { min: number; max: number; curve: "lin" | "log"; step?: number };

export const rangeOf = (p: Pick<ParamSpecN, "min" | "max" | "curve" | "step">, taper?: "lin" | "log"): Range => {
  const curve = (taper ?? p.curve) === "log" && p.min > 0 ? "log" : "lin";
  return { min: p.min, max: p.max, curve, ...(p.step ? { step: p.step } : {}) };
};

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Value to its 0..1 position along the knob's travel. */
export function toNorm(r: Range, v: number): number {
  if (r.max <= r.min) return 0;
  const c = clamp(v, r.min, r.max);
  return r.curve === "log" ? Math.log(c / r.min) / Math.log(r.max / r.min) : (c - r.min) / (r.max - r.min);
}

/** A 0..1 position to its value, snapped to the parameter's step when it has one. */
export function fromNorm(r: Range, n: number): number {
  const t = clamp(n, 0, 1);
  const v = r.curve === "log" ? r.min * Math.pow(r.max / r.min, t) : r.min + t * (r.max - r.min);
  return snap(r, v);
}

export function snap(r: Range, v: number): number {
  const c = clamp(v, r.min, r.max);
  if (!r.step || r.step <= 0) return c;
  const s = r.min + Math.round((c - r.min) / r.step) * r.step;
  // Trim float noise (0.1 steps) without losing a real fraction.
  return clamp(Number(s.toFixed(6)), r.min, r.max);
}

/** A stepped parameter: few whole choices, moved one value at a time. */
export const isStepped = (r: Range) => !!r.step && r.step >= 1 && (r.max - r.min) / r.step <= 64;

const MINUS = "−";
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Three significant figures, no trailing zeros past the point, a true minus sign. */
export function trimNumber(v: number): string {
  const a = Math.abs(v);
  const digits = a >= 100 ? 0 : a >= 10 ? 1 : 2;
  let s = a.toFixed(digits);
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return (v < 0 && Number(s) !== 0 ? MINUS : "") + s;
}

export function noteOf(hz: number): string {
  if (!(hz > 0)) return "";
  const midi = 69 + 12 * Math.log2(hz / 440);
  const n = Math.round(midi);
  const cents = Math.round((midi - n) * 100);
  return `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}${cents === 0 ? "" : cents > 0 ? ` +${cents}` : ` ${MINUS}${-cents}`}`;
}

/** The text of a value with its unit: "3.24 kHz", "−6 dB", "50 %", "1.2 s". */
export function formatValue(v: number, f: ValueFormat = {}): string {
  if (f.percent) return `${trimNumber(v * 100)} %`;
  const u = f.unit ?? "";
  let text: string;
  if (u === "Hz" && Math.abs(v) >= 1000) text = `${trimNumber(v / 1000)} kHz`;
  else if (u === "ms" && Math.abs(v) >= 1000) text = `${trimNumber(v / 1000)} s`;
  else text = u === "" ? trimNumber(v) : u === "x" || u === "×" ? `${trimNumber(v)} ×` : `${trimNumber(v)} ${u}`;
  if (f.note === "show" && u === "Hz" && v > 0) text += `, ${noteOf(v)}`;
  return text;
}

/**
 * Reads what the person typed into the number entry. Accepts a true minus or a hyphen, a decimal comma, a unit suffix that
 * matches the parameter's unit ("k" and "kHz" for Hz, "s" and "ms" for milliseconds, "dB", "%"), and a note name for a
 * pitch in Hz. Returns undefined for text it cannot read; the caller clamps to the range.
 */
export function parseValue(text: string, f: ValueFormat = {}): number | undefined {
  const t = text.trim().replace(/[−–—]/g, "-").replace(",", ".").replace(/\s+/g, " ");
  if (t === "") return undefined;
  const u = f.unit ?? "";
  if ((f.note === "show" || f.note === "accept") && u === "Hz") {
    const m = /^([a-gA-G])([#b♯♭]?)(-?\d)$/.exec(t.replace(/\s/g, ""));
    if (m) {
      const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]!.toUpperCase() as "C"]!;
      const acc = m[2] === "#" || m[2] === "♯" ? 1 : m[2] ? -1 : 0;
      return 440 * Math.pow(2, (base + acc + (Number(m[3]) + 1) * 12 - 69) / 12);
    }
  }
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*([a-zA-Zµ%]*)$/.exec(t);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return undefined;
  const suffix = m[2]!.toLowerCase();
  if (f.percent) return suffix === "" || suffix === "%" ? n / 100 : undefined;
  if (suffix === "") return n;
  const ul = u.toLowerCase();
  if (suffix === "%" ) return undefined;
  if (ul === "hz") return suffix === "hz" ? n : suffix === "k" || suffix === "khz" ? n * 1000 : undefined;
  if (ul === "ms") return suffix === "ms" ? n : suffix === "s" ? n * 1000 : undefined;
  if (ul === "s") return suffix === "s" ? n : suffix === "ms" ? n / 1000 : undefined;
  if (ul === "db") return suffix === "db" ? n : undefined;
  if (ul === "x" || ul === "×") return suffix === "x" || suffix === "×" ? n : undefined;
  return suffix === ul ? n : undefined;
}
