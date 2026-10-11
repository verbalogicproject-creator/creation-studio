// Clip and Pro generation through the Interactions API, with budget checks, the ledger,
// retries and a small concurrency limit (preview models have tight rate limits).
import fs from "node:fs";
import { GoogleGenAI } from "@google/genai";
import { budget, geminiKey } from "./config.ts";
import { assertBudget, billedCall, estimate } from "./ledger.ts";
import { addAsset, type Asset } from "./library.ts";
import { modelInfo } from "./models.ts";

let client: GoogleGenAI | undefined;
export const genai = () => (client ??= new GoogleGenAI({ apiKey: geminiKey() }));

export type ImageRef = { path?: string; data?: string; mimeType?: string };

export type GenerateRequest = {
  model: string;
  prompt: string;
  takes?: number;
  images?: ImageRef[];
  format?: "mp3" | "wav";
  title?: string;
  brief?: string;
  project?: string;
  preset?: string;
  cue?: string;
  tags?: string[];
  parentId?: string;
  meta?: Record<string, unknown>;
  /** Required when the estimate is above budget.confirmAboveUsd. */
  confirmed?: boolean;
  dryRun?: boolean;
};

export type Progress = (e: { type: "start" | "take" | "error" | "done"; take?: number; asset?: Asset; message?: string }) => void;

function imagePart(img: ImageRef) {
  if (img.data) return { type: "image" as const, mime_type: img.mimeType ?? "image/jpeg", data: img.data };
  if (!img.path) throw new Error("image needs a path or data");
  const ext = img.path.split(".").pop()!.toLowerCase();
  const mime = img.mimeType ?? (ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg");
  return { type: "image" as const, mime_type: mime, data: fs.readFileSync(img.path).toString("base64") };
}

async function once(req: GenerateRequest) {
  const m = modelInfo(req.model);
  const input = req.images?.length
    ? [{ type: "text" as const, text: req.prompt }, ...req.images.slice(0, m.images).map(imagePart)]
    : req.prompt;
  const response_format = req.format === "wav" && m.formats.includes("wav") ? { type: "audio", mime_type: "audio/wav" } : undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  // store: false keeps prompts, reference images and results off Google's side (as for images).
  const interaction: any = await genai().interactions.create({ model: m.id, input, store: false, ...(response_format ? { response_format } : {}) } as never);
  const audio = interaction.output_audio;
  if (!audio?.data) throw new Error(`No audio returned${interaction.output_text ? `: ${interaction.output_text.slice(0, 200)}` : ""}`);
  // Text blocks hold lyrics and/or a JSON description of the structure.
  const texts: string[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type !== "model_output") continue;
    for (const c of step.content ?? []) if (c.type === "text" && c.text) texts.push(c.text);
  }
  let structure: unknown = null;
  const lyrics: string[] = [];
  for (const t of texts) {
    try {
      structure = JSON.parse(t);
    } catch {
      lyrics.push(t);
    }
  }
  const mime: string = audio.mime_type ?? "audio/mpeg";
  const ext = mime.includes("wav") ? "wav" : "mp3";
  return { audio: Buffer.from(audio.data, "base64"), mime, ext: ext as "mp3" | "wav", lyrics: lyrics.join("\n").trim() || null, structure };
}

async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      const e = err as { status?: number; message?: string };
      const retryable = !e.status || e.status === 429 || e.status >= 500;
      if (i >= tries || !retryable) throw err;
      await new Promise((r) => setTimeout(r, 2500 * i * i));
    }
  }
}

export function explainError(err: unknown): string {
  const e = err as { status?: number; message?: string; error?: { error?: { message?: string } } };
  const msg = e.error?.error?.message ?? e.message ?? String(err);
  if (/safety|blocked|prohibited/i.test(msg)) return `The prompt was blocked by Google's safety filters (for example an artist name or copyrighted lyrics). ${msg}`;
  if (e.status === 429) return `Rate limited by the API (preview models have tight limits). Wait a minute and try again. ${msg}`;
  return msg;
}

/** Generate `takes` takes, one at a time. Every success is stored and ledgered immediately. */
export async function generate(req: GenerateRequest, onProgress: Progress = () => {}): Promise<{ estimate: ReturnType<typeof estimate>; assets: Asset[]; errors: string[] }> {
  const m = modelInfo(req.model);
  if (m.kind === "realtime") throw new Error("RealTime streams live; use the RealTime studio or `lyria realtime record`.");
  const takes = Math.max(1, Math.min(req.takes ?? 1, 8));
  const est = estimate(m.id, takes);
  if (req.dryRun) return { estimate: est, assets: [], errors: [] };
  assertBudget(est);
  if (est.usd > budget.confirmAboveUsd && !req.confirmed) {
    throw new Error(`This costs $${est.usd.toFixed(2)} (over the $${budget.confirmAboveUsd.toFixed(2)} confirmation threshold). Confirm to continue.`);
  }
  onProgress({ type: "start", message: `${takes} × ${m.name}` });
  const assets: Asset[] = [];
  const errors: string[] = [];
  for (let t = 1; t <= takes; t++) {
    try {
      // Each attempt is its own ledger entry: a retried server error may still have been billed.
      const asset = await withRetry(() => billedCall({ model: m.id, usd: m.usdPerCall, note: req.cue ?? req.preset ?? undefined }, async () => {
        const out = await once(req);
        return addAsset({
          source: "lyria",
          model: m.id, kind: m.kind, title: req.title ?? req.prompt.slice(0, 60), prompt: req.prompt, audio: out.audio, ext: out.ext, mime: out.mime,
          project: req.project, preset: req.preset, cue: req.cue, brief: req.brief, lyrics: out.lyrics, structure: out.structure,
          tags: req.tags, parentId: req.parentId, cost: m.usdPerCall ?? 0,
          meta: { ...req.meta, take: t, images: req.images?.length ?? 0 },
        });
      }, (a) => ({ assetId: a.id })));
      assets.push(asset);
      onProgress({ type: "take", take: t, asset });
    } catch (err) {
      const message = explainError(err);
      errors.push(message);
      onProgress({ type: "error", take: t, message });
    }
  }
  onProgress({ type: "done" });
  return { estimate: est, assets, errors };
}
