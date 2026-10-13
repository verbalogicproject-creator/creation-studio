// Image generation from a project's jobs (moved from parents/story/tools/gen-image.mjs,
// 2026-09-29; same behaviour, the project folder is a parameter). A project provides:
//   <root>/story/tools/jobs/<scene>.mjs   export const jobs = [{ id, title, prompt, refs, model }]
//   <root>/story/art/<scene>/             references (paths in refs are relative to it)
// Candidates go to <root>/story/art/<scene>/candidates/<job>.<stamp>.png + provenance .json,
// and each is also added to the studio library (kind "image") and the cost ledger.
// Nano Banana calls use store: false; likeness references never leave with retention.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { addAsset, billedCall, genai, imageUsd } from "@creation-studio/core";

export const MODELS = { pro: "gemini-3-pro-image", flash: "gemini-3.1-flash-image" };
/** The default size and frame (the parents story's art); `size` and `aspect` override them per run (logos: 1K, 1:1). */
const SIZE = "2K", ASPECT = "4:5";
const SIZES = ["0.5K", "1K", "2K", "4K"], ASPECTS = ["1:1", "4:5", "5:4", "3:4", "4:3", "9:16", "16:9"];
// The price depends on the size: a 2K Flash image is $0.101, not the 1K $0.067 (prices.ts).
const price = (model, size = SIZE) => imageUsd(model, size);
export const defaultRoot = process.env.STUDIO_IMAGE_ROOT ?? path.join(process.env.HOME ?? "", "projects/parents");

export async function loadJobs(scene, root = defaultRoot) {
  const file = path.join(root, "story/tools/jobs", `${scene}.mjs`);
  const { jobs } = await import(`${pathToFileURL(file).href}?t=${fs.statSync(file).mtimeMs}`);
  return jobs;
}

/** Build the request for a job (text with labelled references + the reference images). */
export function buildInput(job, artDir) {
  const refs = job.refs ?? [];
  const labels = refs.map((r, i) => `Image ${i + 1} (${r.role}): ${r.note}`).join("\n");
  const text = refs.length ? `${labels}\n\n${job.prompt}` : job.prompt;
  return [
    { type: "text", text },
    ...refs.map((r) => ({ type: "image", mime_type: "image/png", data: fs.readFileSync(path.join(artDir, r.file)).toString("base64") })),
  ];
}

export async function generateImages(scene, jobId, { root = defaultRoot, model: modelKey, n = 1, dryRun = false, size = SIZE, aspect = ASPECT, log = console.log } = {}) {
  if (!SIZES.includes(size)) throw new Error(`size must be one of ${SIZES.join(", ")}`);
  if (!ASPECTS.includes(aspect)) throw new Error(`aspect must be one of ${ASPECTS.join(", ")}`);
  const jobs = await loadJobs(scene, root);
  const job = jobs.find((j) => j.id === jobId);
  if (!job) throw new Error(`no job "${jobId}" in jobs/${scene}.mjs`);
  const artDir = path.join(root, "story/art", scene);
  const outDir = path.join(artDir, "candidates");
  const model = MODELS[modelKey ?? job.model ?? "pro"];
  const input = buildInput(job, artDir);
  if (dryRun) return { job: job.id, model, references: (job.refs ?? []).length, usd: price(model, size) === null ? null : price(model, size) * n, prompt: job.prompt };
  fs.mkdirSync(outDir, { recursive: true });
  const made = [];
  for (let k = 0; k < n; k++) {
    const started = Date.now();
    let saved;
    try {
      // The image is saved inside the billed call, so the ledger entry points at its asset.
      saved = await billedCall({ model, usd: price(model, size), note: `image ${scene}/${job.id} ${size} ${aspect}` }, async () => {
        const interaction = await genai().interactions.create({ model, input, store: false, response_format: { type: "image", aspect_ratio: aspect, image_size: size } });
        const img = interaction.output_image;
        if (!img?.data) return { empty: interaction.output_text ?? "" };
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        const base = path.join(outDir, `${job.id}.${stamp}`);
        const png = Buffer.from(img.data, "base64");
        fs.writeFileSync(`${base}.png`, png);
        const meta = { job: job.id, model, prompt: job.prompt, refs: job.refs ?? [], source_status: "model-generated", created: new Date().toISOString() };
        fs.writeFileSync(`${base}.json`, JSON.stringify(meta, null, 2));
        const asset = await addAsset({ model, kind: "image", title: `${scene} ${job.title ?? job.id}`, prompt: job.prompt, audio: png, ext: "png", mime: "image/png", project: path.basename(root), cue: `${scene}/${job.id}`, cost: price(model, size), meta: { projectFile: path.relative(root, `${base}.png`), refs: (job.refs ?? []).map((r) => r.role), sensitive: (job.refs ?? []).length > 0 } });
        return { base, asset };
      }, (r) => ({ assetId: r.asset?.id }));
    } catch (err) {
      throw new Error(`[${job.id}] ${model}: ${err.error?.error?.message ?? err.message}`);
    }
    if (!saved.asset) {
      log(`[${job.id}] no image returned ${saved.empty}`);
      continue;
    }
    const { base, asset } = saved;
    made.push({ file: `${base}.png`, asset: asset.id });
    log(`[${job.id}] ${path.relative(root, base)}.png  (${((Date.now() - started) / 1000).toFixed(0)}s)`);
  }
  return { job: job.id, model, made };
}

/** `studio image <scene> [job] [--list] [--n N] [--model pro|flash] [--size 1K] [--aspect 1:1] [--dry-run] [--root]` */
export async function imageCli(args) {
  const flag = (name, dflt) => { const i = args.indexOf(`--${name}`); return i === -1 ? dflt : args[i + 1]; };
  const [scene, jobId] = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--") && !["--list", "--dry-run"].includes(args[i - 1])));
  const root = flag("root", defaultRoot);
  if (!scene) throw new Error("usage: studio image <scene> <job-id> [--n 2] [--model flash|pro] [--dry-run] [--root <project>]");
  const jobs = await loadJobs(scene, root);
  if (args.includes("--list") || !jobId) {
    for (const j of jobs) console.log(`${j.id.padEnd(14)} ${j.title}`);
    return;
  }
  const r = await generateImages(scene, jobId, { root, model: flag("model"), n: Number(flag("n", 1)), size: flag("size", SIZE), aspect: flag("aspect", ASPECT), dryRun: args.includes("--dry-run") });
  if (r.usd !== undefined) console.log(`${r.job}: ${r.model}, ${r.references} reference image(s), $${r.usd.toFixed(2)} (dry run)`);
}
