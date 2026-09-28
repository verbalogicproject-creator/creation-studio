// Every Lyria model the Gemini API offers, with what it can do and what it costs.
// Source: ai.google.dev music-generation, realtime-music-generation and pricing pages
// (checked 2026-09-28). Update here when Google changes a model; everything reads this.

export type ModelId =
  | "lyria-3.5"
  | "lyria-3.5-clip-preview"
  | "lyria-3.5-pro-preview"
  | "lyria-3-clip-preview"
  | "lyria-3-pro-preview"
  | "lyria-realtime-exp";

export type ModelInfo = {
  id: ModelId;
  name: string;
  kind: "clip" | "pro" | "realtime";
  legacy?: boolean;
  /** Fixed length in seconds, or null when the prompt decides. */
  seconds: number | null;
  usdPerCall: number | null;
  sampleRate: number;
  formats: ("mp3" | "wav" | "pcm")[];
  images: number;
  vocals: boolean;
  timestamps: boolean;
  bestFor: string;
};

export const MODELS: Record<ModelId, ModelInfo> = {
  // What the API actually serves (models.list, 2026-09-28): a single "lyria-3.5" id. The docs'
  // "-clip-preview"/"-pro-preview" 3.5 ids return 404 on this key. See discoverModels().
  "lyria-3.5": {
    id: "lyria-3.5", name: "Lyria 3.5", kind: "pro", seconds: null, usdPerCall: 0.08,
    sampleRate: 44100, formats: ["mp3", "wav"], images: 10, vocals: true, timestamps: true,
    bestFor: "Current generation as served by the API. Length follows the prompt; priced like Pro until confirmed.",
  },
  "lyria-3.5-clip-preview": {
    id: "lyria-3.5-clip-preview", name: "Lyria 3.5 Clip", kind: "clip", seconds: 30, usdPerCall: 0.04,
    sampleRate: 44100, formats: ["mp3"], images: 10, vocals: true, timestamps: false,
    bestFor: "Documented, but not served on this key yet (404). Sketches and loops.",
  },
  "lyria-3.5-pro-preview": {
    id: "lyria-3.5-pro-preview", name: "Lyria 3.5 Pro", kind: "pro", seconds: null, usdPerCall: 0.08,
    sampleRate: 44100, formats: ["mp3", "wav"], images: 10, vocals: true, timestamps: true,
    bestFor: "Documented, but not served on this key yet (404); use lyria-3.5.",
  },
  "lyria-3-clip-preview": {
    id: "lyria-3-clip-preview", name: "Lyria 3 Clip", kind: "clip", seconds: 30, usdPerCall: 0.04,
    sampleRate: 44100, formats: ["mp3"], images: 10, vocals: true, timestamps: false,
    bestFor: "30-second sketches and loops. The clip model this API key actually serves (3.5 Clip isn't).",
  },
  "lyria-3-pro-preview": {
    id: "lyria-3-pro-preview", name: "Lyria 3 Pro", kind: "pro", legacy: true, seconds: null, usdPerCall: 0.08,
    sampleRate: 44100, formats: ["mp3"], images: 10, vocals: true, timestamps: true,
    bestFor: "Previous generation; same price as 3.5 Pro. Kept for comparison.",
  },
  "lyria-realtime-exp": {
    id: "lyria-realtime-exp", name: "Lyria RealTime", kind: "realtime", seconds: null, usdPerCall: null,
    sampleRate: 48000, formats: ["pcm"], images: 0, vocals: false, timestamps: false,
    bestFor: "Live, steerable instrumental stream: play a mood like an instrument, then record a take.",
  },
};

export const DEFAULT_MODEL: Record<"clip" | "pro", ModelId> = {
  clip: "lyria-3-clip-preview",
  pro: "lyria-3.5",
};

export function modelInfo(id: string): ModelInfo {
  const m = MODELS[id as ModelId];
  if (!m) throw new Error(`Unknown model "${id}". Known: ${Object.keys(MODELS).join(", ")}`);
  return m;
}

/** RealTime scales: each value covers a major key and its relative minor. */
export const SCALES = [
  "C_MAJOR_A_MINOR", "D_FLAT_MAJOR_B_FLAT_MINOR", "D_MAJOR_B_MINOR", "E_FLAT_MAJOR_C_MINOR",
  "E_MAJOR_D_FLAT_MINOR", "F_MAJOR_D_MINOR", "G_FLAT_MAJOR_E_FLAT_MINOR", "G_MAJOR_E_MINOR",
  "A_FLAT_MAJOR_F_MINOR", "A_MAJOR_G_FLAT_MINOR", "B_FLAT_MAJOR_G_MINOR", "B_MAJOR_A_FLAT_MINOR",
  "SCALE_UNSPECIFIED",
] as const;
export type Scale = (typeof SCALES)[number];
