// The prompt engine: turns a plain brief into Lyria prompts that follow Google's guidance,
// checks prompts before they cost anything, and rewrites prompts the safety filter blocked.
import { analyzeAsset } from "@creation-studio/analysis";
import { billedCall, generate, genai, modelInfo, tokenUsd, usageOf, type Cue, type GenerateRequest, type Pack, type Progress } from "@creation-studio/core";

export const TEXT_MODEL = process.env.STUDIO_TEXT_MODEL ?? "gemini-3.8-flash";

/** The structured description Gemini fills in; every renderer reads from this. */
export type MusicSpec = {
  title: string;
  genre: string;
  instruments: string[];
  bpm: number;
  key: string;
  mood: string[];
  instrumental: boolean;
  lengthSeconds: number;
  sections: { from: string; to: string; label: string; description: string }[];
  avoid: string[];
  notes: string;
};

const SPEC_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    genre: { type: "string", description: "Genre or blend, specific (e.g. 'ambient neoclassical')." },
    instruments: { type: "array", items: { type: "string" }, description: "3-6 named instruments or sounds." },
    bpm: { type: "integer", minimum: 40, maximum: 200 },
    key: { type: "string", description: "Key and mode, e.g. 'G major', 'D minor'." },
    mood: { type: "array", items: { type: "string" }, description: "3-5 precise mood adjectives." },
    instrumental: { type: "boolean" },
    lengthSeconds: { type: "integer", minimum: 10, maximum: 300 },
    sections: {
      type: "array",
      items: {
        type: "object",
        properties: {
          from: { type: "string", description: "m:ss" },
          to: { type: "string", description: "m:ss" },
          label: { type: "string" },
          description: { type: "string" },
        },
        required: ["from", "to", "label", "description"],
      },
    },
    avoid: { type: "array", items: { type: "string" }, description: "Things to keep out, e.g. 'drums', 'big crescendo'." },
    notes: { type: "string", description: "One sentence on how this serves the brief." },
  },
  required: ["title", "genre", "instruments", "bpm", "key", "mood", "instrumental", "lengthSeconds", "sections", "avoid", "notes"],
};

const GUIDE = `You are a film and media music director writing briefs for Google's Lyria music model.
Follow Google's prompting guidance: name the genre, specific instruments, tempo (BPM), key and mode,
precise mood adjectives, and the structure. Never name real artists, bands, songs or copyrighted lyrics.
Prefer concrete, sensory, musical language over emotional labels. Keep music that sits under a voice
sparse in the midrange (no busy melody, no drums unless asked). Loops need even energy and no ending.`;

/** One Gemini text call, billed: reserved from a generous token estimate, settled from its usage. */
async function askJson<T>(prompt: string, schema: object): Promise<T> {
  const reserve = tokenUsd(TEXT_MODEL, { input: Math.ceil(prompt.length / 3) + 500, output: 8000 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r: any = await billedCall({ model: TEXT_MODEL, usd: reserve, note: "prompt writing" }, () =>
    genai().interactions.create({
      model: TEXT_MODEL,
      input: prompt,
      store: false,
      response_format: { type: "text", mime_type: "application/json", schema },
    } as never), (res) => {
      const u = usageOf(res);
      return { usd: u ? tokenUsd(TEXT_MODEL, u) : null };
    });
  return JSON.parse(r.output_text);
}

/** Brief → N distinct musical interpretations. */
export async function craftSpecs(brief: string, opts: { variants?: number; pack?: Pack; lengthSeconds?: number; loop?: boolean } = {}): Promise<MusicSpec[]> {
  const n = Math.max(1, Math.min(opts.variants ?? 3, 5));
  const rules = [
    opts.pack?.rules?.instrumental ? "Instrumental only: no vocals at all." : "",
    opts.pack?.rules?.guidance ? `Project rules: ${opts.pack.rules.guidance}` : "",
    opts.loop ? "It must loop seamlessly: even energy, no intro swell, no ending." : "",
    opts.lengthSeconds ? `Target length: ${opts.lengthSeconds} seconds.` : "",
  ].filter(Boolean).join("\n");
  const out = await askJson<{ variants: MusicSpec[] }>(
    `${GUIDE}\n\n${rules}\n\nBrief: ${brief}\n\nWrite ${n} clearly different interpretations (different instrumentation, tempo or colour), each a complete spec.`,
    { type: "object", properties: { variants: { type: "array", items: SPEC_SCHEMA } }, required: ["variants"] },
  );
  return out.variants.slice(0, n);
}

/** Render a spec into prompt text for a model (timestamps only where the model supports them). */
export function renderPrompt(spec: MusicSpec, model: string): string {
  const m = modelInfo(model);
  const parts = [
    `${cap(spec.genre)} at ${spec.bpm} BPM in ${spec.key}.`,
    `${cap(listJoin(spec.instruments))}.`,
    `${cap(listJoin(spec.mood))}.`,
  ];
  if (m.timestamps && spec.sections.length) {
    parts.push(spec.sections.map((s) => `[${s.from}-${s.to}] ${s.label}: ${s.description.trim().replace(/[.;\s]+$/, "")}.`).join(" "));
    if (!m.seconds) parts.push(`About ${spec.lengthSeconds} seconds long.`);
  } else if (spec.sections.length) {
    parts.push(`Shape: ${spec.sections.map((s) => s.description.trim().replace(/[.;\s]+$/, "")).join("; then ")}.`);
  }
  // Phrased positively where possible; the filter and the model both respond better to "keep".
  if (spec.avoid.length) parts.push(`Keep it free of ${listJoin(spec.avoid)}.`);
  if (spec.instrumental) parts.push("Instrumental only, no vocals.");
  return parts.join(" ");
}

/** RealTime wants short weighted prompts plus a config, not a paragraph. */
export function renderRealtime(spec: MusicSpec) {
  const prompts = [
    { text: spec.genre, weight: 1.0 },
    ...spec.instruments.slice(0, 3).map((t, i) => ({ text: t, weight: 0.8 - i * 0.15 })),
    ...spec.mood.slice(0, 2).map((t) => ({ text: t, weight: 0.5 })),
  ];
  return { weightedPrompts: prompts, config: { bpm: spec.bpm, density: 0.4, brightness: 0.5, guidance: 4 } };
}

export type Lint = { level: "error" | "warn" | "tip"; message: string };

const ARTIST_HINTS = /\b(in the style of|like (?:the )?[A-Z][a-z]+ [A-Z][a-z]+|sounds like|by [A-Z][a-z]+)\b/;

/** Free, instant checks before spending money: Google's guidance plus known filter triggers. */
export function lint(prompt: string, model: string, opts: { instrumental?: boolean } = {}): Lint[] {
  const out: Lint[] = [];
  const m = modelInfo(model);
  if (prompt.trim().length < 20) out.push({ level: "error", message: "Too short to steer the music. Name a genre, instruments, tempo and mood." });
  if (!/\b\d{2,3}\s*BPM\b/i.test(prompt)) out.push({ level: "tip", message: "Add a tempo, e.g. '72 BPM'." });
  if (!/\b[A-G](?:#|♯|b|♭)?\s*(major|minor)\b/i.test(prompt)) out.push({ level: "tip", message: "Add a key, e.g. 'in G major'." });
  if (ARTIST_HINTS.test(prompt)) out.push({ level: "error", message: "Looks like it references an artist or song; Google blocks those. Describe the sound instead." });
  if (opts.instrumental && !/instrumental only|no vocals/i.test(prompt)) out.push({ level: "warn", message: "This project is instrumental: add 'Instrumental only, no vocals.'" });
  if (/\[\d+:\d{2}/.test(prompt) && !m.timestamps) out.push({ level: "warn", message: `${m.name} ignores timestamps; use a model with timestamp support for timed structure.` });
  if (m.seconds === 30 && /\b([2-9]|\d{2,})[- ]minute/i.test(prompt)) out.push({ level: "warn", message: `${m.name} always makes 30 seconds.` });
  if (prompt.length > 1500) out.push({ level: "warn", message: "Very long prompt; the most important details should come first." });
  return out;
}

/** When the safety filter blocks a harmless prompt, ask Gemini for a plainer, musical-only version. */
export async function rewriteBlocked(prompt: string): Promise<string> {
  const r = await askJson<{ prompt: string }>(
    `${GUIDE}\n\nThis Lyria prompt was blocked by the safety filter for an unspecified reason, though it is meant to be harmless:\n"""${prompt}"""\n` +
      `Rewrite it using purely musical terms (genre, instruments, tempo, key, dynamics, texture). Remove similes about people, vehicles, places or events, emotional or narrative framing, and anything that could read as a real person or work. Keep the tempo, key, instrumentation and "Instrumental only, no vocals" if present.`,
    { type: "object", properties: { prompt: { type: "string" } }, required: ["prompt"] },
  );
  return r.prompt;
}

/** A cue from a preset, with its pack's rules applied. */
export function cuePrompt(pack: Pack, cue: Cue): string {
  const p = cue.prompt.trim();
  return pack.rules?.instrumental && !/instrumental only|no vocals/i.test(p) ? `${p} Instrumental only, no vocals.` : p;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function listJoin(xs: string[]) {
  return xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;
}

export type SmartResult = Awaited<ReturnType<typeof generate>> & { usedPrompt: string; usedModel: string; rewritten: boolean; notes: string[] };

/**
 * Generate with the studio's safety net: lint first (free), and if Google's filter blocks a
 * harmless prompt, rewrite it in purely musical terms and retry once, then try the fallback
 * model (a prompt can pass on one Lyria model and be blocked on another).
 */
export async function generateSmart(req: GenerateRequest, opts: { fallbackModel?: string; onProgress?: Progress } = {}): Promise<SmartResult> {
  const r = await generateSmartRaw(req, opts);
  // Deterministic measurements for every new take (key, tempo, loudness, peak, tail).
  r.assets = await Promise.all(r.assets.map((a) => analyzeAsset(a.id).catch(() => a)));
  return r;
}

async function generateSmartRaw(req: GenerateRequest, opts: { fallbackModel?: string; onProgress?: Progress } = {}): Promise<SmartResult> {
  const notes: string[] = [];
  const errors = lint(req.prompt, req.model, { instrumental: /instrumental only|no vocals/i.test(req.prompt) }).filter((l) => l.level === "error");
  if (errors.length) throw new Error(errors.map((e) => e.message).join(" "));
  const blocked = (r: { assets: unknown[]; errors: string[] }) => r.assets.length === 0 && r.errors.some((e) => /safety filter|blocked/i.test(e));
  let r = await generate(req, opts.onProgress);
  if (!blocked(r) || req.dryRun) return { ...r, usedPrompt: req.prompt, usedModel: req.model, rewritten: false, notes };
  const rewritten = await rewriteBlocked(req.prompt);
  notes.push("Google's filter blocked the prompt; rewrote it in purely musical terms and retried.");
  r = await generate({ ...req, prompt: rewritten, meta: { ...req.meta, originalPrompt: req.prompt } }, opts.onProgress);
  if (!blocked(r) || !opts.fallbackModel || opts.fallbackModel === req.model) return { ...r, usedPrompt: rewritten, usedModel: req.model, rewritten: true, notes };
  notes.push(`Still blocked on ${req.model}; tried ${opts.fallbackModel}.`);
  r = await generate({ ...req, model: opts.fallbackModel, prompt: req.prompt, meta: { ...req.meta, fallbackFrom: req.model } }, opts.onProgress);
  return { ...r, usedPrompt: req.prompt, usedModel: opts.fallbackModel, rewritten: false, notes };
}
