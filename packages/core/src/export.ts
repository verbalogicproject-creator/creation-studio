// Export a library asset into a project (e.g. the story repo), processed by an export profile,
// with a provenance file beside it so the project always knows where the music came from.
import fs from "node:fs";
import path from "node:path";
import { exportAudio, PROFILES, probe, loudness } from "./ffmpeg.ts";
import { assetPath, getAsset } from "./library.ts";

export async function exportAsset(id: string, opts: { to: string; profile?: string; loop?: number; name?: string; sourceFile?: string; note?: string }) {
  const a = getAsset(id);
  if (!a) throw new Error(`No asset ${id}`);
  const profile = PROFILES[opts.profile ?? "web"];
  if (!profile) throw new Error(`No export profile "${opts.profile}". Profiles: ${Object.keys(PROFILES).join(", ")}`);
  const dest = path.extname(opts.to) ? opts.to : path.join(opts.to, `${opts.name ?? a.cue ?? a.id}${opts.loop ? ".loop" : ""}.${profile.format}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  await exportAudio(opts.sourceFile ?? assetPath(a), dest, profile, { loopCrossfade: opts.sourceFile ? undefined : opts.loop });
  const p = await probe(dest);
  const lufs = await loudness(dest).catch(() => null);
  const provenance = {
    asset: a.id, model: a.model, prompt: a.prompt, brief: a.brief, preset: a.preset, created: a.created,
    exported: new Date().toISOString(), profile: profile.id, loopCrossfade: opts.loop ?? null, derived: opts.note ?? null,
    duration: p.duration, sampleRate: p.sampleRate, channels: p.channels, lufs,
    source_status: "model-generated", credit: "Music generated with Google Lyria", watermark: "SynthID (Google)",
  };
  fs.writeFileSync(`${dest}.json`, JSON.stringify(provenance, null, 2));
  return { file: dest, ...provenance };
}
