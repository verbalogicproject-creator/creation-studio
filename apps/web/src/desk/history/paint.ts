// The History window's 2D painters (Flat and Ridges), on a canvas, from the ring. Monochrome in the workspace tokens.
import type { SpectrumRing } from "./model.ts";

/** The painters' shading range: a mix sits between about -72 and -6 dB, so the full -90 dB floor would wash every view out. */
const SHADE_LO = -72, SHADE_HI = -6;
export const shadeOf = (db: number): number => Math.min(1, Math.max(0, (db - SHADE_LO) / (SHADE_HI - SHADE_LO)));

/** Level 0..1 to a grey on the bench: well (dark) to paper (light), as 0xRRGGBB parts. */
const WELL = [0x22, 0x27, 0x2b] as const;
const PAPER = [0xe8, 0xec, 0xeb] as const;

let strip: HTMLCanvasElement | undefined;

function fitCanvas(el: HTMLCanvasElement): { g: CanvasRenderingContext2D; w: number; h: number } | undefined {
  const g = el.getContext("2d");
  if (!g) return undefined;
  const w = el.clientWidth, h = el.clientHeight, dpr = el.ownerDocument.defaultView?.devicePixelRatio || 1;
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}

/** Flat: a spectrogram, time left (old) to right (new), frequency low at the bottom. */
export function paintFlat(el: HTMLCanvasElement | null, ring: SpectrumRing): void {
  const fit = el && fitCanvas(el);
  if (!el || !fit) return;
  const { g, w, h } = fit;
  strip ??= el.ownerDocument.createElement("canvas");
  strip.width = ring.rows; strip.height = ring.bands;
  const sg = strip.getContext("2d");
  if (!sg) return;
  const img = sg.createImageData(ring.rows, ring.bands);
  for (let age = 0; age < ring.rows; age++) {
    const row = ring.at(age);
    const x = ring.rows - 1 - age;
    for (let b = 0; b < ring.bands; b++) {
      const t = row ? shadeOf(row[b]!) : 0;
      const o = ((ring.bands - 1 - b) * ring.rows + x) * 4;
      img.data[o] = WELL[0] + (PAPER[0] - WELL[0]) * t;
      img.data[o + 1] = WELL[1] + (PAPER[1] - WELL[1]) * t;
      img.data[o + 2] = WELL[2] + (PAPER[2] - WELL[2]) * t;
      img.data[o + 3] = 255;
    }
  }
  sg.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true;
  g.drawImage(strip, 0, 0, w, h);
}

export const RIDGE_COUNT = 28;

/** How many rows back ridge `i` is (0 is the newest): the painter and the hover readout share it. */
export const ridgeAge = (i: number, rows: number): number => i * Math.max(1, Math.floor(rows / RIDGE_COUNT));

/** Ridges: stacked line plots, the newest in front (bottom), older ones higher up and fading. Returns the baseline y of each ridge (as 0..1 of the height) for hover. */
export function paintRidges(el: HTMLCanvasElement | null, ring: SpectrumRing): number[] {
  const fit = el && fitCanvas(el);
  if (!el || !fit) return [];
  const { g, w, h } = fit;
  g.fillStyle = "#22272b"; g.fillRect(0, 0, w, h);
  // A ridge rises at most four spacings, so the ones behind stay readable and the oldest stays inside the window.
  const base = h * 0.96, spacing = (h * 0.7) / (RIDGE_COUNT - 1), top = base - spacing * (RIDGE_COUNT - 1), amp = spacing * 4;
  const baselines: number[] = [];
  for (let i = RIDGE_COUNT - 1; i >= 0; i--) {
    const age = ridgeAge(i, ring.rows), row = ring.at(age);
    const y0 = base - (i / (RIDGE_COUNT - 1)) * (base - top);
    baselines[i] = y0 / h;
    g.beginPath(); g.moveTo(0, y0);
    for (let b = 0; b < ring.bands; b++) g.lineTo((b / (ring.bands - 1)) * w, y0 - (row ? shadeOf(row[b]!) : 0) * amp);
    g.lineTo(w, y0);
    g.fillStyle = "#22272b"; g.fill();
    g.strokeStyle = `rgba(232, 236, 235, ${(0.9 - (i / RIDGE_COUNT) * 0.75).toFixed(3)})`;
    g.lineWidth = 1; g.stroke();
  }
  return baselines;
}
