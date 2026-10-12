export type FilterCurveState = {
  cutoff: number;
  resonance: number;
  envAmount: number;
  envelope: number;
};

export const FILTER_MIN = 40;
export const FILTER_MAX = 18000;

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** A logarithmic x axis, matching how a producer reads a filter's frequency range. */
export function filterX(hz: number, width: number) {
  return Math.log(clamp(hz, FILTER_MIN, FILTER_MAX) / FILTER_MIN) / Math.log(FILTER_MAX / FILTER_MIN) * width;
}

/** A display-only resonant low-pass shape. It explains the settings; it is not a DSP response measurement. */
export function filterCurvePath({ cutoff, resonance, envAmount, envelope }: FilterCurveState, width = 400, height = 166, points = 96) {
  const liftedCutoff = clamp(cutoff + envAmount * envelope, FILTER_MIN, FILTER_MAX);
  const peakX = filterX(liftedCutoff, width);
  const q = clamp(resonance / 0.95, 0, 1);
  return Array.from({ length: points + 1 }, (_, i) => {
    const x = i / points * width;
    const rolloff = 1 / (1 + Math.exp((x - peakX) / Math.max(7, 30 - q * 18)));
    const peak = Math.exp(-(((x - peakX) / Math.max(10, 42 - q * 30)) ** 2)) * q * .45;
    const y = clamp(height - (rolloff + peak) * height * .76, 12, height - 12);
    return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
}

/** The filter readout's peak frequency after its envelope has moved it. */
export function envelopeCutoff(cutoff: number, amount: number, envelope: number) {
  return clamp(cutoff + amount * envelope, FILTER_MIN, FILTER_MAX);
}
