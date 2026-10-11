// Labs: combinations of Gemini models that the docs don't describe as features.
// Each function is small and composable; LABS.md records what was tested and how it went.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  addAsset, assetPath, AUDIO_TOKENS_PER_SECOND, billedCall, cached, embeddings, embeddingUsd, makeLoop, frames, genai, geminiKey, getAsset,
  imageUsd, listAssets, muxAudioVideo, pcmToFile, probe, sceneCuts, setEmbedding, tokenUsd, usageOf, type Asset, type GenerateRequest,
} from "@creation-studio/core";
import { generateSmart, TEXT_MODEL } from "@creation-studio/prompt";
import { analyzeAsset, keyFromPitchClasses, keyMatch, loopPoints, toMidi, type Match } from "@creation-studio/analysis";
import { GoogleGenAI } from "@google/genai";

const run = promisify(execFile);
const EMBED_MODEL = "gemini-embedding-2";
const IMAGE_MODEL = "gemini-3.1-flash-image";

/** Seconds of a take that audioPart() sends (for cost estimates). */
const sentSeconds = (a: Asset, maxSeconds = 175) => Math.min(a.duration ?? maxSeconds, maxSeconds);

/** Audio as a small MP3 (Gemini understanding and embeddings take MP3/WAV; RealTime takes are FLAC). */
async function audioPart(a: Asset, maxSeconds = 175) {
  let file = assetPath(a);
  if (a.mime !== "audio/mpeg" || (a.duration ?? 0) > maxSeconds) {
    const tmp = path.join(os.tmpdir(), `lyria-${a.id}.mp3`);
    await run("ffmpeg", ["-v", "error", "-y", "-i", file, "-t", String(maxSeconds), "-ac", "2", "-b:a", "128k", tmp]);
    file = tmp;
  }
  return { mimeType: "audio/mpeg", data: fs.readFileSync(file).toString("base64") };
}

/**
 * One Gemini listening/text call, billed: reserved from a generous estimate (text + 32 audio
 * tokens per second), settled from the response's token usage. generateContent has no
 * `store: false`; see the endpoint table in LABS.md before sending sensitive audio here.
 */
async function askJson<T>(parts: object[], schema: object, bill: { note: string; audioSeconds?: number }): Promise<T> {
  const textChars = parts.reduce<number>((n, p) => n + ("text" in p ? String((p as { text: string }).text).length : 0), 0);
  const reserve = tokenUsd(TEXT_MODEL, { input: Math.ceil(textChars / 3) + (bill.audioSeconds ?? 0) * AUDIO_TOKENS_PER_SECOND + 500, output: 8000 });
  const r = await billedCall({ model: TEXT_MODEL, usd: reserve, note: bill.note }, () =>
    genai().models.generateContent({
      model: TEXT_MODEL,
      contents: [{ role: "user", parts }],
      config: { responseMimeType: "application/json", responseSchema: schema },
    } as never), (res) => {
      const u = usageOf(res);
      return { usd: u ? tokenUsd(TEXT_MODEL, u) : null };
    });
  return JSON.parse((r as { text: string }).text);
}

// ---------- 1. Gemini as judge (best-of-N) ----------

export type Scorecard = {
  id: string;
  /** Final ranking score: Gemini's quality score adjusted by measured misses. */
  score: number;
  geminiScore: number;
  fitsBrief: string;
  defects: string[];
  vocalsHeard: boolean;
  measured: { key: string | null; bpm: number | null; lufs: number | null; truePeakDb: number | null; tailSilence: number | null };
  tempo: { verdict: Match; note: string } | null;
  key: { verdict: Match; note: string } | null;
  issues: string[];
};
/** Kept for older callers. */
export type Verdict = Scorecard;

type StoredCard = { tempo: { verdict: Match; note: string } | null; key: { verdict: Match; note: string } | null; issues: string[] };

/**
 * Score takes against a brief. Numbers (key, tempo, loudness, peak, tail) are measured with DSP
 * and handed to Gemini as facts; Gemini only judges what it's good at (fit, mood, arrangement,
 * audible defects, vocals). Gemini hears audio at 16 Kbps mono, 32 tokens/s, too coarse for
 * reliable key/BPM (LABS.md §5). Best first. Never spends on Lyria.
 */
export async function judge(ids: string[], brief: string): Promise<Scorecard[]> {
  const out: Scorecard[] = [];
  for (const id of ids) {
    let a = getAsset(id);
    if (!a) continue;
    if (!a.meta?.analysis) a = await analyzeAsset(id);
    const an = a.meta.analysis as { lufs: number | null; truePeakDb: number | null; tailSilence: number } | undefined;
    const card = (a.meta.scorecard ?? { tempo: null, key: null, issues: [] }) as StoredCard;
    const facts = [
      a.key && `key ${a.key}`,
      a.bpm && `tempo ${a.bpm} BPM (the true tempo may be half or double this)`,
      an?.lufs != null && `integrated loudness ${an.lufs} LUFS`,
      an?.truePeakDb != null && `true peak ${an.truePeakDb} dBFS`,
      an && `${an.tailSilence} s of silence at the end`,
    ].filter(Boolean).join("; ");
    // Cached by take, brief and facts: judging the same take for the same brief is paid once.
    const v = await cached([TEXT_MODEL, "judge-v1", a.id, a.file, brief, facts], async () => askJson<{ score: number; fitsBrief: string; defects: string[]; vocalsHeard: boolean }>(
      [
        {
          text: `You are a music supervisor. Listen and judge this track against the brief.\nBrief: ${brief}\n` +
            `Measured by signal analysis (treat as facts; do not re-estimate key or tempo): ${facts || "n/a"}.\n` +
            `Judge only what you hear: how well it serves the brief (score 0-10), mood, arrangement, audible defects (vocals where none were wanted, abrupt ending, harsh or muddy sound, busy midrange under a voice, an awkward loop point) and whether there are vocals.`,
        },
        { inlineData: await audioPart(a) },
      ],
      { type: "object", properties: { score: { type: "number" }, fitsBrief: { type: "string" }, defects: { type: "array", items: { type: "string" } }, vocalsHeard: { type: "boolean" } }, required: ["score", "fitsBrief", "defects", "vocalsHeard"] },
      { note: `judge ${a.id}`, audioSeconds: sentSeconds(a) },
    ));
    const penalty = (card.tempo?.verdict === "off" ? 1 : 0) + (card.key?.verdict === "off" ? 1 : 0) + 0.5 * card.issues.length;
    out.push({
      id, score: Number(Math.max(0, v.score - penalty).toFixed(1)), geminiScore: v.score, fitsBrief: v.fitsBrief, defects: v.defects, vocalsHeard: v.vocalsHeard,
      measured: { key: a.key, bpm: a.bpm, lufs: an?.lufs ?? null, truePeakDb: an?.truePeakDb ?? null, tailSilence: an?.tailSilence ?? null },
      tempo: card.tempo, key: card.key, issues: card.issues,
    });
  }
  return out.sort((x, y) => y.score - x.score);
}

/** A better prompt from the scorecards' notes. One small text call; it never generates music, the user decides that. */
export async function revisePrompt(prompt: string, brief: string, cards: Scorecard[]): Promise<{ prompt: string; why: string }> {
  const notes = cards.map((c, i) => `Take ${i + 1} (score ${c.score}): ${c.fitsBrief} Defects: ${c.defects.join("; ") || "none"}. ${c.tempo?.verdict === "off" ? `Tempo missed: ${c.tempo.note}.` : ""} ${c.key?.verdict === "off" ? `Key missed: ${c.key.note}.` : ""} ${c.issues.join("; ")}`).join("\n");
  return askJson<{ prompt: string; why: string }>(
    [{ text: `Improve this Lyria music prompt so the next takes fix the problems below while keeping what worked. Follow Google's prompt guidance (genre, instruments, BPM, key, mood, structure); no artist names; keep "Instrumental only, no vocals" if present.\nBrief: ${brief}\nPrompt: ${prompt}\nWhat the takes did:\n${notes}\nTempo and key within half/double time or a closely related key already count as correct; don't try to "fix" them. Return the new prompt and one sentence on what changed.` }],
    { type: "object", properties: { prompt: { type: "string" }, why: { type: "string" } }, required: ["prompt", "why"] },
    { note: "revise prompt" },
  );
}

// ---------- 2. Describe, then regenerate (a text bridge for audio conditioning) ----------

/** `key` and `bpm` are DSP measurements; null when the analysis found none (never Gemini's guess). */
export type Description = { summary: string; genre: string; instruments: string[]; bpm: number | null; key: string | null; structure: string; texture: string; prompt: string };

/** Gemini listens and writes a Lyria-ready prompt that recreates the piece's musical DNA. */
export async function describe(id: string): Promise<Description> {
  let a = getAsset(id);
  if (!a) throw new Error(`No take ${id}`);
  if (!a.meta?.analysis) a = await analyzeAsset(id);
  // Key and tempo come from DSP, not Gemini's ears (16 Kbps mono; unreliable for numbers), so
  // Gemini is given the measurements and told to leave out what wasn't measured.
  const measured = `Measured by signal analysis: key ${a.key ?? "unknown"}, tempo ${a.bpm ? `${a.bpm} BPM` : "unknown"}.`;
  const d = await cached([TEXT_MODEL, "describe-v2", a.id, a.file, a.key, a.bpm], async () => askJson<Omit<Description, "key" | "bpm">>(
    [
      { text: `Listen closely and describe this music in precise production terms: genre, every instrument and its role, harmonic movement, rhythm feel, texture, dynamics and structure with approximate times. ${measured} Then write a Lyria prompt (genre, instruments, mood, structure; no artist names) that would recreate its musical identity. In the prompt, use only the measured key and tempo; if one is unknown, leave it out rather than guessing.` },
      { inlineData: await audioPart(a) },
    ],
    { type: "object", properties: { summary: { type: "string" }, genre: { type: "string" }, instruments: { type: "array", items: { type: "string" } }, structure: { type: "string" }, texture: { type: "string" }, prompt: { type: "string" } }, required: ["summary", "genre", "instruments", "structure", "texture", "prompt"] },
    { note: `describe ${a.id}`, audioSeconds: sentSeconds(a) },
  ));
  return { ...d, key: a.key, bpm: a.bpm };
}

/** Variation / extension of a take: describe it, then ask Lyria for a new piece with the same DNA. */
export async function vary(id: string, how: string, opts: { model?: string; confirmed?: boolean } = {}) {
  const d = await describe(id);
  const parent = getAsset(id)!;
  const prompt = `${d.prompt} ${how}`.trim();
  const req: GenerateRequest = { model: opts.model ?? "lyria-3.5", prompt, title: `${parent.title} (${how.slice(0, 30) || "variation"})`, project: parent.project ?? undefined, cue: parent.cue ?? undefined, parentId: id, confirmed: opts.confirmed, meta: { lab: "describe-regenerate", description: d } };
  return { description: d, result: await generateSmart(req, { fallbackModel: "lyria-3-clip-preview" }) };
}

// ---------- 3. Cross-modal library search (gemini-embedding-2) ----------

async function embed(part: object, input: { textTokens?: number; images?: number; audioSeconds?: number }, note: string): Promise<number[]> {
  const r = await billedCall({ model: EMBED_MODEL, usd: embeddingUsd(EMBED_MODEL, input), note }, () =>
    genai().models.embedContent({ model: EMBED_MODEL, contents: [{ parts: [part] }], config: { outputDimensionality: 768 } } as never));
  return (r as { embeddings: { values: number[] }[] }).embeddings[0].values;
}

const unindexed = () => listAssets({ limit: 5000 }).filter((a) => !a.hasEmbedding && a.mime.startsWith("audio/"));

/** What indexing the not-yet-embedded takes would cost, so the caller can ask first. */
export function pendingIndex(): { takes: number; usd: number } {
  const todo = unindexed();
  const usd = todo.reduce((sum, a) => sum + (embeddingUsd(EMBED_MODEL, { audioSeconds: sentSeconds(a) }) ?? 0), 0);
  return { takes: todo.length, usd: Number(usd.toFixed(4)) };
}

/** Embed every audio take that has no embedding yet (up to 175 s each). Paid: call it only after the user agreed. */
export async function indexLibrary(): Promise<number> {
  let n = 0;
  for (const a of unindexed()) {
    setEmbedding(a.id, await embed({ inlineData: await audioPart(a) }, { audioSeconds: sentSeconds(a) }, `embed ${a.id}`));
    n++;
  }
  return n;
}

const cos = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na * nb) || 1);
};

/** Search by words, by an image file, or by another take ("more like this"). */
export async function semanticSearch(q: { text?: string; image?: string; like?: string }, limit = 10) {
  let vec: number[];
  if (q.text) vec = await embed({ text: q.text }, { textTokens: Math.ceil(q.text.length / 3) + 10 }, "search text");
  else if (q.image) vec = await embed({ inlineData: { mimeType: q.image.endsWith(".png") ? "image/png" : "image/jpeg", data: fs.readFileSync(q.image).toString("base64") } }, { images: 1 }, "search image");
  else if (q.like) {
    const own = embeddings().find((e) => e.id === q.like);
    if (!own) throw new Error(`Take ${q.like} isn't indexed yet; run indexLibrary first.`);
    vec = [...own.vec];
  } else throw new Error("Give text, image or like.");
  return embeddings()
    .filter((e) => e.id !== q.like)
    .map((e) => ({ id: e.id, score: cos(vec, e.vec) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => ({ ...r, asset: getAsset(r.id) }));
}

// ---------- 4. Score a video to its cuts ----------

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** Timestamped Lyria prompt aligned to the video's scene cuts, keyframes as images; then mux. */
export async function scoreVideo(video: string, brief: string, opts: { model?: string; confirmed?: boolean; out?: string } = {}) {
  const { duration } = await probe(video);
  const cuts = (await sceneCuts(video)).filter((t) => t > 1 && t < duration - 1);
  const bounds = [0, ...cuts, duration];
  const keyTimes = bounds.slice(0, -1).map((t, i) => (t + bounds[i + 1]) / 2).slice(0, 10);
  const imgs = await frames(video, keyTimes, path.join(os.tmpdir(), `lyria-frames-${Date.now()}`));
  const sections = bounds.slice(0, -1).map((t, i) => `[${mmss(t)}-${mmss(bounds[i + 1])}] section ${i + 1}: follow picture ${Math.min(i, imgs.length - 1) + 1}`);
  const prompt = `${brief} Music for a ${Math.round(duration)}-second video, changing exactly at its cuts. ${sections.join(". ")}. End cleanly at ${mmss(duration)}. Instrumental only, no vocals.`;
  const r = await generateSmart({ model: opts.model ?? "lyria-3.5", prompt, images: imgs.map((p) => ({ path: p })), title: `Score: ${path.basename(video)}`, confirmed: opts.confirmed, meta: { lab: "video-score", video, cuts } });
  const take = r.assets[0];
  let muxed: string | null = null;
  if (take) {
    // Lyria may ignore short target lengths (lyria-3.5 wrote ~116 s for a 12 s video), so the
    // music is always cut to the picture with a short fade-out before muxing.
    const fitted = path.join(os.tmpdir(), `lyria-fit-${take.id}.m4a`);
    const fade = Math.min(1.5, duration / 4);
    await run("ffmpeg", ["-v", "error", "-y", "-i", assetPath(take), "-t", String(duration), "-af", `afade=t=out:st=${duration - fade}:d=${fade}`, "-c:a", "aac", fitted]);
    muxed = await muxAudioVideo(video, fitted, opts.out ?? video.replace(/\.[a-z0-9]+$/i, ".scored.mp4"));
  }
  return { cuts, prompt, take, muxed, notes: r.notes, errors: r.errors };
}

// ---------- 5. Headless RealTime renders, and pseudo-stems ----------

/** `confirmed` is required: RealTime has no published price, so every render needs explicit consent. */
export type RtRender = { prompts: { text: string; weight: number }[]; config?: Record<string, unknown>; seconds: number; title?: string; project?: string; confirmed?: boolean };

/** Longest headless RealTime render, in seconds (STUDIO_REALTIME_MAX_S). */
export const REALTIME_MAX_SECONDS = Number(process.env.STUDIO_REALTIME_MAX_S ?? 120);

/** Render N seconds of Lyria RealTime without a browser and store it as a take (FLAC). */
export async function renderRealtime(r: RtRender): Promise<Asset> {
  if (!r.confirmed) throw new Error("Lyria RealTime has no published price, so each render needs explicit confirmation (confirm: true).");
  if (!(r.seconds > 0 && r.seconds <= REALTIME_MAX_SECONDS)) throw new Error(`RealTime renders are limited to ${REALTIME_MAX_SECONDS} s (STUDIO_REALTIME_MAX_S).`);
  return billedCall({ model: "lyria-realtime-exp", usd: null, allowUnknownPrice: true, note: `RealTime ${r.seconds} s` }, () => renderRealtimeNow(r), (a) => ({ assetId: a.id }));
}

async function renderRealtimeNow(r: RtRender): Promise<Asset> {
  const ai = new GoogleGenAI({ apiKey: geminiKey(), apiVersion: "v1alpha" });
  const chunks: Buffer[] = [];
  let bytes = 0;
  const target = r.seconds * 48000 * 4;
  await new Promise<void>(async (resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("RealTime render timed out")), (r.seconds + 60) * 1000);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const session: any = await ai.live.music.connect({
      model: "models/lyria-realtime-exp",
      callbacks: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        onmessage: (m: any) => {
          for (const c of m.serverContent?.audioChunks ?? []) {
            const b = Buffer.from(c.data, "base64");
            chunks.push(b);
            bytes += b.length;
          }
          if (bytes >= target) {
            clearTimeout(timer);
            try { session.stop(); session.close(); } catch { /* closing */ }
            resolve();
          }
        },
        onerror: (e: ErrorEvent) => reject(new Error(e.message ?? "RealTime error")),
      },
    }).catch(reject);
    await session.setWeightedPrompts({ weightedPrompts: r.prompts });
    if (r.config) await session.setMusicGenerationConfig({ musicGenerationConfig: r.config });
    session.play();
  });
  const tmp = path.join(os.tmpdir(), `lyria-rt-${Date.now()}.pcm`);
  fs.writeFileSync(tmp, Buffer.concat(chunks).subarray(0, target));
  const flac = tmp.replace(/\.pcm$/, ".flac");
  await pcmToFile(tmp, flac);
  const asset = await addAsset({ source: "realtime", model: "lyria-realtime-exp", kind: "realtime", title: r.title ?? r.prompts.map((p) => p.text).join(" + "), prompt: JSON.stringify(r.prompts), audio: fs.readFileSync(flac), ext: "flac", mime: "audio/flac", project: r.project, meta: { config: r.config, lab: "headless-realtime" } });
  fs.rmSync(tmp, { force: true });
  fs.rmSync(flac, { force: true });
  return asset;
}

/**
 * Hypothesis: with the same seed and prompts, RealTime renders the same music, so passes with
 * bass/drums muted or isolated line up as stems. Renders three passes and measures how well the
 * "full" pass correlates with (music-only + bass-and-drums-only) to report whether it worked.
 */
export async function pseudoStems(prompts: RtRender["prompts"], seconds = 20, seed = 424242, opts: { confirmed?: boolean } = {}) {
  const base = { seed, bpm: 90, temperature: 0.8 };
  const confirmed = opts.confirmed;
  const full = await renderRealtime({ prompts, seconds, config: base, title: "stem: full", confirmed });
  const music = await renderRealtime({ prompts, seconds, config: { ...base, muteBass: true, muteDrums: true }, title: "stem: no bass, no drums", confirmed });
  const rhythm = await renderRealtime({ prompts, seconds, config: { ...base, onlyBassAndDrums: true }, title: "stem: bass and drums", confirmed });
  const pcm = async (a: Asset) => {
    const { stdout } = await run("ffmpeg", ["-v", "error", "-i", assetPath(a), "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
    const b = stdout as unknown as Buffer;
    return Int16Array.from({ length: b.length / 2 }, (_, i) => b.readInt16LE(i * 2));
  };
  const [f, m, r] = await Promise.all([pcm(full), pcm(music), pcm(rhythm)]);
  const n = Math.min(f.length, m.length, r.length);
  const sum = Float32Array.from({ length: n }, (_, i) => m[i] + r[i]);
  const corr = cos(f.subarray(0, n), sum);
  return { full, music, rhythm, correlation: Number(corr.toFixed(3)), works: corr > 0.6 };
}

// ---------- 6. Cover art ----------

/** A small square cover image for a take, from its prompt (Nano Banana, ~$0.07). */
export async function coverArt(id: string): Promise<string> {
  const a = getAsset(id);
  if (!a) throw new Error(`No take ${id}`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const i: any = await billedCall({ model: IMAGE_MODEL, usd: imageUsd(IMAGE_MODEL, "1K"), assetId: id, note: "cover art" }, () =>
    genai().interactions.create({
      model: IMAGE_MODEL,
      input: `An abstract album cover, no text or lettering, flat printmaking style, evoking this music: ${a.prompt.slice(0, 600)}`,
      store: false,
      response_format: { type: "image", aspect_ratio: "1:1", image_size: "1K" },
    } as never));
  if (!i.output_image?.data) throw new Error("No image returned");
  const out = path.join(path.dirname(assetPath(a)), "cover.png");
  fs.writeFileSync(out, Buffer.from(i.output_image.data, "base64"));
  return out;
}

// ---------- 7. Loops cut where the music repeats ----------

/**
 * A loop between two points where the music sounds alike (PyMusicLooper), snapped to the nearest
 * beats (essentia), with a very short seam crossfade. Falls back to the end-to-start crossfade.
 * Returns the candidates so the UI can preview them; exports the chosen one as a WAV.
 */
export async function sectionLoop(id: string, opts: { pick?: number; seam?: number } = {}) {
  let a = getAsset(id);
  if (!a) throw new Error(`No take ${id}`);
  if (!a.meta?.analysis) a = await analyzeAsset(id);
  const file = assetPath(a);
  const candidates = await loopPoints(file, 5);
  const dir = path.dirname(file);
  if (!candidates?.length) {
    return { method: "crossfade" as const, candidates: [], file: await makeLoop(file, 2) };
  }
  // Snap to beats when a beat is within 60 ms (keeps the cut on the pulse).
  const beats = ((a.meta.analysis as { firstBeats?: number[] })?.firstBeats ?? []) as number[];
  const snap = (t: number) => {
    const b = beats.reduce((best, x) => (Math.abs(x - t) < Math.abs(best - t) ? x : best), Number.POSITIVE_INFINITY);
    return Math.abs(b - t) <= 0.06 ? b : t;
  };
  const chosen = candidates[Math.min(opts.pick ?? 0, candidates.length - 1)];
  const start = snap(chosen.start);
  const end = snap(chosen.end);
  const cut = path.join(dir, `section-${start.toFixed(2)}-${end.toFixed(2)}.wav`);
  await run("ffmpeg", ["-v", "error", "-y", "-i", file, "-ss", String(start), "-to", String(end), "-c:a", "pcm_s16le", cut]);
  // A 30 ms seam crossfade hides any click where the end meets the start.
  const loop = await makeLoop(cut, opts.seam ?? 0.03);
  return { method: "section" as const, candidates, chosen: { ...chosen, start, end }, file: loop, seconds: Number((end - start).toFixed(2)) };
}

/** MIDI transcription of a take, plus a MIDI-based key as a second opinion. */
export async function transcribe(id: string) {
  const a = getAsset(id);
  if (!a) throw new Error(`No take ${id}`);
  const r = await toMidi(assetPath(a), path.dirname(assetPath(a)));
  if (!r) throw new Error("Basic Pitch isn't installed (see README: Python helpers).");
  const midiKey = keyFromPitchClasses(r.pitchClasses);
  return { ...r, midiKey, dspKey: a.key, agree: a.key ? keyMatch(midiKey, a.key).verdict !== "off" : null };
}
