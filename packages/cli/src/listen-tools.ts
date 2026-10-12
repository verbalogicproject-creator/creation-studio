// `studio listen`: the measured listening report of a take, a file or a Synth song. Free and local.
import fs from "node:fs";
import type { Command } from "commander";
import { assetPath, getAsset } from "@creation-studio/core";
import { diffToText, listen, listenDiffOf, listenRegion, regionToText, spectrogram, toText, TEXT_COLUMNS, type ListenInput } from "@creation-studio/analysis";

type Out = (human: string, data: unknown) => void;

export function inputOf(ref: string): ListenInput {
  if (/^song-/.test(ref)) return { song: ref };
  if (getAsset(ref)) return { asset: ref };
  if (fs.existsSync(ref)) return { file: ref };
  throw new Error(`No take, song or file "${ref}".`);
}

const columnsOf = (list?: string) => (list ? list.split(",").map((c) => c.trim()).filter(Boolean) : undefined);

export function registerListenTools(program: Command, out: Out) {
  const listenCmd = program.command("listen").description("Listen with numbers: a measured report of a take, a file or a Synth song (loudness, tempo, key, a per-bar timeline with bands, onsets, timing and swing, chords, key over time, repeats and events). Free, local, nothing is judged by a model")
    .argument("<id|file>", "a take id, a song id (song-…) or an audio file")
    .option("--bars", "include the per-bar timeline (bands, crest, onsets, timing, swing, chord, key, repeats)").option("--text", "the compact text form for a small model (implies --bars)")
    .option("--columns <list>", `with --text, choose the columns: ${TEXT_COLUMNS.join(",")}`)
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
      out(o.text ? toText(report, { columns: columnsOf(o.columns) }) : JSON.stringify(report, null, 2), report);
      if (o.png) {
        if ("song" in input) throw new Error("--png on a song needs its rendered file: render it with the Synth export first, then pass the WAV.");
        const file = "asset" in input ? assetPath(getAsset(input.asset)!) : input.file;
        console.error(`wrote ${await spectrogram(file, o.png, o.cqt ? "cqt" : "spectrum")}`);
      }
    });

  listenCmd.command("diff").description("Listen to two takes, files or songs and diff them by bar: the summary change and the ten biggest changes ranked (levels, bands, crest, onset density, brightness, swing, chords, key). Free, local")
    .argument("<a>", "a take id, a song id (song-…) or an audio file").argument("<b>", "the same, to compare with").option("--text", "the compact text form for a small model")
    .action(async (a: string, b: string, o) => {
      const { diff } = await listenDiffOf(inputOf(a), inputOf(b));
      // `--text` is also an option of `listen`, and the parent takes it wherever it stands.
      out(o.text || listenCmd.opts().text ? diffToText(diff) : JSON.stringify(diff, null, 2), diff);
    });

  // `studio song listen`: the region view of a Synth song, beside what was written there.
  const song = program.commands.find((c) => c.name() === "song");
  if (song) {
    song.command("listen").description("Render bars of a Synth song locally and listen: the measured report beside inspect_region's written view of the same bars ({ measured, intended }). Free")
      .argument("<id>", "a song id").option("--from-bar <n>", "first bar (1-based)", "1").option("--to-bar <n>", "last bar, inclusive (default: eight bars from --from-bar)")
      .option("--text", "the compact text form for a small model").option("--columns <list>", "with --text, choose the columns")
      .action(async (id: string, o) => {
        const from = Number(o.fromBar);
        const r = await listenRegion(id, from, o.toBar ? Number(o.toBar) : from + 7);
        out(o.text ? regionToText(r, { columns: columnsOf(o.columns) }) : JSON.stringify(r, null, 2), r);
      });
  }
}
