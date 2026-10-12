// Run: node --import tsx apps/web/scripts/audition-sounds.ts <output-folder>
// Every factory instrument Sound, heard on its own: the psy template with a track of that instrument (added the way the page
// adds it, so it plays its starter line), the Sound applied with apply_sound, that track soloed, four bars at 145 BPM.
// The instrument's own default is rendered once as the reference. No cloud calls.
import fs from "node:fs";
import path from "node:path";
import { applyEnvelope, Sound, type Song } from "@creation-studio/synth";
import { renderSongToFile } from "@creation-studio/synth/node";
import { psyTemplate } from "../src/pages/Synth/template.ts";
import { addTrackCommands } from "../src/pages/Synth/addtrack.ts";

const dir = process.argv[2];
if (!dir) throw new Error("Give an output folder as the first argument.");
fs.mkdirSync(dir, { recursive: true });
const root = new URL("../public/sounds/", import.meta.url);
const index = JSON.parse(fs.readFileSync(new URL("index.json", root), "utf8")) as { sounds: { id: string; module: string; file: string }[] };
const IN_TEMPLATE: Record<string, string> = { kick: "kick", psybass: "bass", drumkit: "drums" };
let key = 0;
const apply = (song: Song, commands: unknown[], label: string) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `audition-sound-${++key}-${label}`.slice(0, 80), commands: commands as never }).song;

/** The template with a track of `module` (the template's own for kick, bass and drums), soloed. Returns the song and the channel. */
function setup(module: string): { song: Song; channel: string } | undefined {
  let song = psyTemplate(() => "2026-10-12");
  song.loop.end = 16;
  song.lanes[0]!.blocks[0]!.length = 16;
  let channel = IN_TEMPLATE[module];
  if (channel === undefined) {
    if (module === "samplesynth") return undefined; // its Sounds carry their own sample; handled below
    const cmds = addTrackCommands(song, module as never);
    if (!cmds) return undefined;
    const before = new Set(song.channels.map((c) => c.id));
    song = apply(song, cmds, `add-${module}`);
    channel = song.channels.find((c) => !before.has(c.id))!.id;
  }
  song = structuredClone(song);
  for (const c of song.channels) c.solo = c.id === channel;
  return { song, channel };
}

const files: string[] = [], failures: { file: string; error: string }[] = [];
const resolveSample = (id: string) => (id.startsWith("kitwav-") ? fs.readFileSync(new URL(`../public/kits/psy-starter/${id.slice(7)}.wav`, import.meta.url)) : undefined);
function render(song: Song, file: string) {
  try {
    renderSongToFile(song, path.join(dir, file), { from: 0, to: 16, tailSeconds: 2, format: "s24", resolveSample });
    files.push(file); console.log(file);
  } catch (e) { failures.push({ file, error: String(e) }); console.error(`${file}: ${e}`); }
}

for (const module of [...new Set(index.sounds.map((s) => s.module))]) {
  const base = setup(module === "samplesynth" ? "litesynth" : module);
  if (!base) continue;
  if (module !== "samplesynth") render(base.song, `${module}-0-default.wav`);
  for (const entry of index.sounds.filter((s) => s.module === module)) {
    const sound = Sound.parse(JSON.parse(fs.readFileSync(new URL(entry.file, root), "utf8")));
    try {
      // The Sample Synth has no starter track of its own here: its Sound replaces the Lite Synth track's instrument.
      const song = apply(base.song, [{ op: "apply_sound", channel: base.channel, sound }], entry.id);
      render(song, `${module}-${entry.id}.wav`);
    } catch (e) { failures.push({ file: `${module}-${entry.id}.wav`, error: String(e) }); }
  }
}
fs.writeFileSync(path.join(dir, "manifest.json"), `${JSON.stringify({ bars: 4, bpm: 145, files, failures }, null, 2)}\n`);
console.log(`${files.length} WAVs; ${failures.length} failures.`);
