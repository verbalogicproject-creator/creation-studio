/** Static musical preview, not a measured spectrum or audio waveform. */
export const PERC_MODELS = ["Hat", "Noise hat", "Shaker", "Ride", "Bell", "Clap", "Snare", "Tom"] as const;
export const METAL_RATIOS = [1, 1.483, 1.8, 2.546, 2.634, 3.902] as const;
export type PercShape = { model: number; decay: number; tone: number; tune: number; metal: number; sync: number; sync_decay: number; bpm: number };
export const decaySeconds = (s: PercShape) => s.sync ? Math.max(0.002, 15 / Math.max(20, s.bpm) * s.sync_decay - 0.001) : s.decay;
export function envelopeAt(s: PercShape, seconds: number) {
  const a = seconds < 0.001 ? seconds / 0.001 : Math.max(0, 1 - (seconds - 0.001) / decaySeconds(s));
  const model = Math.round(s.model);
  if (model === 5 && seconds < 0.03) {
    const phase = seconds % 0.01;
    return Math.min(1, phase / 0.0007) * Math.max(0, Math.min(1, (0.0047 - phase) / 0.0007));
  }
  return model === 2 ? a ** 3 : model === 3 || model === 4 ? a : a ** 2;
}
export function envelopePath(s: PercShape) {
  const duration = Math.max(0.04, decaySeconds(s) + 0.004);
  return Array.from({ length: 321 }, (_, i) => `${i ? "L" : "M"}${(18 + i / 320 * 340).toFixed(2)},${(180 - 130 * envelopeAt(s, i / 320 * duration)).toFixed(2)}`).join(" ");
}
/** Magnitude of the DSP's one-pole HP→LP (and a second HP for Hat/Ride).
 * Unity velocity and 48 kHz, without oscillator/noise amplitudes or transient. */
export function filterMagnitude(s: PercShape, hz: number) {
  const lp = Math.exp(-2 * Math.PI * s.tone / 48000), hp = Math.exp(-2 * Math.PI * Math.max(80, s.tone * 0.36) / 48000);
  const c = Math.cos(2 * Math.PI * hz / 48000);
  const low = (1 - lp) / Math.sqrt(1 + lp * lp - 2 * lp * c);
  const high = hp * Math.sqrt(2 - 2 * c) / Math.sqrt(1 + hp * hp - 2 * hp * c);
  return low * high ** ([0, 3].includes(Math.round(s.model)) ? 2 : 1);
}
export const frequencyX = (hz: number) => 395 + Math.log(Math.max(30, Math.min(20000, hz)) / 30) / Math.log(20000 / 30) * 340;
export function spectrumPath(s: PercShape) {
  return Array.from({ length: 181 }, (_, i) => {
    const hz = 30 * (20000 / 30) ** (i / 180);
    const db = 20 * Math.log10(Math.max(1e-8, filterMagnitude(s, hz)));
    return `${i ? "L" : "M"}${frequencyX(hz).toFixed(2)},${(55 + Math.min(48, Math.max(0, -db)) / 48 * 125).toFixed(2)}`;
  }).join(" ");
}
export const bankFrequencies = (s: PercShape) => METAL_RATIOS.map((r) => 205 * 2 ** (s.tune / 12) * (1 + (r - 1) * (0.45 + 0.75 * s.metal)));
