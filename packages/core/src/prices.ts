// Published prices (USD, paid tier) for every non-Lyria model the studio calls. Lyria's
// per-song prices live in models.ts. Checked 2026-09-29 against
// ai.google.dev/gemini-api/docs/pricing and developers.openai.com/api/docs/pricing.
// Several Gemini prices double on 2027-01-01, so each model has dated rates.
// A model that isn't here has an unknown price, and billedCall() refuses to call it.

export const PRICES_CHECKED = "2026-09-29";

type Rate = {
  /** ISO date the rate starts; the latest one not in the future applies. */
  since?: string;
  /** Per million tokens. Gemini counts audio input as input tokens (32 per second). */
  inPerM?: number;
  outPerM?: number;
  /** Per image, by image_size ("0.5K", "1K", "2K", "4K"). */
  perImage?: Record<string, number>;
  /** Embeddings: per input image and per second of input audio. */
  perImageIn?: number;
  perAudioSecondIn?: number;
};

const TABLE: Record<string, Rate[]> = {
  "gemini-3.8-flash": [{ inPerM: 0.75, outPerM: 3.75 }, { since: "2027-01-01", inPerM: 1.5, outPerM: 7.5 }],
  "gemini-3.8-flash-tts": [{ inPerM: 0.5, outPerM: 9 }, { since: "2027-01-01", inPerM: 1, outPerM: 18 }],
  "gemini-embedding-2": [{ inPerM: 0.2, perImageIn: 0.00012, perAudioSecondIn: 0.00016 }],
  "gemini-3.1-flash-image": [{ perImage: { "0.5K": 0.045, "1K": 0.067, "2K": 0.101, "4K": 0.151 } }],
  "gemini-3-pro-image": [{ perImage: { "1K": 0.134, "2K": 0.134, "4K": 0.24 } }],
  "gpt-4o-mini-tts": [{ inPerM: 0.6, outPerM: 12 }],
  // Prompts up to 100,000 tokens (the Copilot's are far below); checked 2026-10-12 on platform.claude.com pricing.
  "claude-haiku-5-5": [{ inPerM: 0.1, outPerM: 0.5 }],
};

/** Audio tokens per second (Gemini input audio; used for estimates before a call). */
export const AUDIO_TOKENS_PER_SECOND = 32;

/** "models/gemini-3.8-flash" and dated ids like "gpt-4o-mini-tts-2025-12-15" resolve to their base model. */
function baseModel(model: string): string | undefined {
  const id = model.replace(/^models\//, "");
  if (TABLE[id]) return id;
  return Object.keys(TABLE).sort((a, b) => b.length - a.length).find((k) => id.startsWith(`${k}-`));
}

export function rate(model: string, at: Date = new Date()): Rate | null {
  const key = baseModel(model);
  if (!key) return null;
  const day = at.toISOString().slice(0, 10);
  const rates = TABLE[key]!.filter((r) => !r.since || r.since <= day);
  return rates.at(-1) ?? null;
}

export type Usage = { input?: number; output?: number };

/** Cost of a token count, or null when the model or its token rates are unknown. */
export function tokenUsd(model: string, usage: Usage, at?: Date): number | null {
  const r = rate(model, at);
  if (!r || r.inPerM === undefined) return null;
  return ((usage.input ?? 0) * r.inPerM + (usage.output ?? 0) * (r.outPerM ?? 0)) / 1e6;
}

/** Cost of `n` generated images at `size`, or null when unknown. */
export function imageUsd(model: string, size: string, n = 1, at?: Date): number | null {
  const price = rate(model, at)?.perImage?.[size];
  return price === undefined ? null : price * n;
}

/** Cost of one embedding request, or null when unknown. */
export function embeddingUsd(model: string, input: { textTokens?: number; images?: number; audioSeconds?: number }, at?: Date): number | null {
  const r = rate(model, at);
  if (!r || r.inPerM === undefined) return null;
  return ((input.textTokens ?? 0) * r.inPerM) / 1e6 + (input.images ?? 0) * (r.perImageIn ?? 0) + (input.audioSeconds ?? 0) * (r.perAudioSecondIn ?? 0);
}

/** Token usage from a Gemini response: Interactions (`usage`) or generateContent (`usageMetadata`). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function usageOf(response: any): Usage | null {
  const u = response?.usage;
  if (u && (u.total_input_tokens !== undefined || u.total_output_tokens !== undefined)) return { input: u.total_input_tokens ?? 0, output: u.total_output_tokens ?? 0 };
  const m = response?.usageMetadata;
  if (m && (m.promptTokenCount !== undefined || m.candidatesTokenCount !== undefined)) {
    return { input: m.promptTokenCount ?? 0, output: (m.candidatesTokenCount ?? 0) + (m.thoughtsTokenCount ?? 0) };
  }
  return null;
}
