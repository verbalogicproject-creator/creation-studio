import { maxSlope } from "./equations.mjs";
export { maxSlope };
export const TYPES = ["Bell", "Low shelf", "High shelf", "Low-pass", "High-pass", "Notch"];
export const SLOPES = [6, 12, 18, 24, 36, 48];
export const MODES = ["Stereo", "Mid", "Side"];
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const MAX_PCM_BYTES = 256 * 1024 * 1024;
export const defaults = () => ({ version: 1, output: 0, bypass: false,
  bands: Array.from({ length: 8 }, (_, i) => ({ id: i + 1, used: false, on: false, type: 0,
    freq: 1000, gain: 0, q: Math.SQRT1_2, slope: 1, stereo: 0 })) });

export function validateState(input) {
  if (!input || input.version !== 1 || !Array.isArray(input.bands) || input.bands.length !== 8) throw new Error("Expected a version 1 preset with eight bands.");
  const finite = (value, lo, hi, integer = false) => {
    if (!Number.isFinite(value) || value < lo || value > hi || (integer && !Number.isInteger(value))) throw new Error("Preset parameter is out of range.");
    return value;
  };
  if (typeof input.bypass !== "boolean") throw new Error("Invalid bypass.");
  return { version: 1, output: finite(input.output, -24, 24), bypass: input.bypass,
    bands: input.bands.map((b, i) => {
      if (!b || b.id !== i + 1 || typeof b.used !== "boolean" || typeof b.on !== "boolean" || (b.on && !b.used)) throw new Error("Invalid band slot.");
      return { id: b.id, used: b.used, on: b.on, type: finite(b.type, 0, 5, true), freq: finite(b.freq, 10, 22000),
        gain: finite(b.gain, -24, 24), q: finite(b.q, 0.1, 18), slope: Math.min(maxSlope(b.id), finite(b.slope, 0, 5, true)), stereo: finite(b.stereo, 0, 2, true) };
    }) };
}

export function parameters(state) {
  const p = { output: state.output, bypass: Number(state.bypass) };
  for (const b of state.bands) for (const field of ["on", "type", "freq", "gain", "q", "slope", "stereo"]) p[`b${b.id}_${field}`] = Number(field === "slope" ? Math.min(maxSlope(b.id), b[field]) : b[field]);
  return p;
}

export class History {
  constructor(initial = defaults(), onChange = () => {}, gestures = {}) {
    this.state = structuredClone(initial); this.onChange = onChange; this.gestures = gestures; this.undoStack = []; this.redoStack = []; this.before = null;
  }
  begin() { if (!this.before) { this.before = structuredClone(this.state); this.gestures.begin?.(this.before); } }
  preview(next) { this.state = structuredClone(next); this.onChange(this.state); this.gestures.preview?.(this.state); }
  commit() {
    if (this.before && JSON.stringify(this.before) !== JSON.stringify(this.state)) {
      this.undoStack.push(this.before); if (this.undoStack.length > 100) this.undoStack.shift(); this.redoStack = [];
    }
    if (this.before) this.gestures.commit?.(this.state, this.before);
    this.before = null; this.onChange(this.state);
  }
  cancel() { if (this.before) { this.state = this.before; this.gestures.cancel?.(this.state); } this.before = null; this.onChange(this.state); }
  edit(fn) { this.begin(); const next = structuredClone(this.state); fn(next); this.preview(next); this.commit(); }
  undo() { this.cancel(); const s = this.undoStack.pop(); if (s) { this.redoStack.push(this.state); this.preview(s); } }
  redo() { this.cancel(); const s = this.redoStack.pop(); if (s) { this.undoStack.push(this.state); this.preview(s); } }
}

export const freqAt = (x, width, sr = 48000) => 10 * (Math.min(22000, sr * 0.49) / 10) ** clamp(x / width, 0, 1);
export const xAt = (freq, width, sr = 48000) => Math.log(freq / 10) / Math.log(Math.min(22000, sr * 0.49) / 10) * width;
export const gainAt = (y, height, range = 24) => clamp((0.5 - y / height) * range * 2, -24, 24);
export const yAt = (gain, height, range = 24) => (0.5 - gain / (range * 2)) * height;
export const pinchQ = (initialQ, initialDistance, distance) => clamp(initialQ * initialDistance / Math.max(1, distance), 0.1, 18);
export function addBand(state, freq = 1000, gain = 0) {
  const b = state.bands.find(b => !b.used);
  if (!b) return null;
  Object.assign(b, { used: true, on: true, type: 0, freq, gain, q: Math.SQRT1_2, slope: 1, stereo: 0 });
  return b.id;
}

export function sectionPlan(band) {
  if (band.type !== 3 && band.type !== 4) return [{ type: band.type, q: band.q, gain: band.gain }];
  const order = [1, 2, 3, 4, 6, 8][Math.min(maxSlope(band.id), band.slope)];
  const result = [];
  if (order % 2) result.push({ type: band.type, firstOrder: true, q: band.q, gain: 0 });
  for (let k = 0; k < Math.floor(order / 2); k++) {
    const q = 1 / (2 * Math.cos(Math.PI * (2 * k + 1) / (2 * order)));
    result.push({ type: band.type, q: q * band.q / Math.SQRT1_2, gain: 0 });
  }
  return result;
}
