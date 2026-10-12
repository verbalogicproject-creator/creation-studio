// Mixer strip parameter specs, read from the desk mixer (apps/web/src/desk/windows/mixer.tsx: PAN, SEND) and
// pages/Synth/params.ts (VOLUME_DB). packages/* never import apps/web, so a test compares these to those lines.
export const STRIP_MODULE = "strip";
export type StripParam = { name: "volDb" | "pan" | "sendLevel"; label: string; min: number; max: number; default: number; unit?: string };
export const STRIP_PARAMS: readonly StripParam[] = [
  { name: "volDb", label: "Volume", min: -96, max: 6, default: 0, unit: "dB" },
  { name: "pan", label: "Pan", min: -1, max: 1, default: 0 },
  { name: "sendLevel", label: "Send level", min: -96, max: 12, default: -12, unit: "dB" },
];
