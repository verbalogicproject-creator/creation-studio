// `studio listen`: the measured listening report of a take, a file or a Synth song. Free and local.
import fs from "node:fs";
import type { Command } from "commander";
import { assetPath, getAsset } from "@creation-studio/core";
import { listen, spectrogram, toText, type ListenInput } from "@creation-studio/analysis";

type Out = (human: string, data: unknown) => void;

export function inputOf(ref: string): ListenInput {
  if (/^song-/.test(ref)) return { song: ref };
  if (getAsset(ref)) return { asset: ref };
  if (fs.existsSync(ref)) return { file: ref };
  throw new Error(`No take, song or file "${ref}".`);
}

export function registerListenTools(program: Command, out: Out) {
  program.command("listen").description("Listen with numbers: a measured report of a take, a file or a Synth song (loudness, tempo, key, a per-bar timeline with events). Free, local, nothing is judged by a model")
    .argument("<id|file>", "a take id, a song id (song-…) or an audio file")
    .option("--bars", "include the per-bar timeline").option("--text", "the compact text form for a small model")
    .option("--png <file>", "also write a spectrogram PNG (a song is rendered first)").option("--cqt", "make the PNG a constant-Q (note axis) snapshot instead of a spectrogram")
    .option("--from-bar <n>", "a song: first bar (1-based)").option("--to-bar <n>", "a song: last bar, inclusive")
    .action(async (ref: string, o) => {
      const input = inputOf(ref);
      if ("song" in input) {
        if (o.fromBar) input.fromBar = Number(o.fromBar);
        if (o.toBar) input.toBar = Number(o.toBar);
      }
      const wantBars = Boolean(o.bars || o.text || "song" in input && (o.fromBar || o.toBar));
      const report = await listen(input, { detail: wantBars ? "bars" : "summary" });
      out(o.text ? toText(report) : JSON.stringify(report, null, 2), report);
      if (o.png) {
        if ("song" in input) throw new Error("--png on a song needs its rendered file: render it with the Synth export first, then pass the WAV.");
        const file = "asset" in input ? assetPath(getAsset(input.asset)!) : input.file;
        console.error(`wrote ${await spectrogram(file, o.png, o.cqt ? "cqt" : "spectrum")}`);
      }
    });
}
