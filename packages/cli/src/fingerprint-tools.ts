import type { Command } from "commander";
import { fingerprintAll, fingerprintAsset, fingerprintReference, identifyAudio } from "@creation-studio/analysis";
type Out = (human: string, data: unknown) => void;

export function registerFingerprintTools(program: Command, out: Out) {
  program.command("fingerprint").description("Index local audio, resumably and by content hash. Free")
    .argument("[asset-id|file]", "an audio asset id, or a reference path with --reference")
    .option("--all", "backfill every audio asset/render; skip completed content, retry failures")
    .option("--reference", "index an external reference track in place (never copy it)")
    .option("--licence <licence>", "the reference track's stated licence", "unknown")
    .action(async (ref: string | undefined, opts) => {
      if ((opts.all && (ref || opts.reference)) || (!opts.all && !ref)) throw new Error("Use fingerprint --all, fingerprint <asset-id>, or fingerprint <file> --reference.");
      const report = opts.all ? await fingerprintAll((p) => console.error(`${p.completed}/${p.total} ${p.id}: ${p.status}${p.error ? ` ${p.error}` : ""}`))
        : opts.reference ? await fingerprintReference(ref!, opts.licence) : await fingerprintAsset(ref!);
      out(JSON.stringify(report, null, 2), report);
    });
  program.command("identify").description("Find exact duplicates/re-encodes, or an excerpt's source and offset. Free, local")
    .argument("<file|asset-id>", "an audio path or library asset id")
    .option("--excerpt", "also use landmark matching for a 5–10 s excerpt")
    .action(async (ref: string, opts) => {
      const report = await identifyAudio(ref, { excerpt: Boolean(opts.excerpt) });
      out(JSON.stringify(report, null, 2), report);
    });
}
