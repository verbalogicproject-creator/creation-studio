// B19: headroom. Does the master limiter stay idle with the starter song playing, and with one new track of each kind added? The limiter is bypassed here so the
// number is what reaches it (its ceiling is -1 dBFS; a peak under about -1.5 leaves it idle). Renders 4 bars offline and prints the sample peak before the limiter.
//   flock /root/projects/.heavy.lock npx tsx apps/web/scripts/headroom.ts
// Not a test: the numbers are never pinned. The defaults they chose are DRUMS_DB (drumkit.ts), ACID_VOL_DB and HEADROOM_DB (addtrack.ts), AUDIO_TRACK_DB (designer.ts).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { psyPattern } from "../../../packages/synth/src/core/patterns/psy.ts";
import { applyCommands } from "../../../packages/synth/src/commands.ts";
import { renderSongToFile } from "../../../packages/synth/src/node/render.ts";
import type { Song } from "../../../packages/synth/src/schema/song.ts";
import { audioTrackCommands } from "../src/pages/Synth/designer.ts";
import { newTrackCommands, type Chunk } from "../src/pages/Synth/forge.ts";
import { addTrackCommands, type TrackModule } from "../src/pages/Synth/addtrack.ts";
import { DRUMS_DB, psyDrumNotes } from "../src/pages/Synth/drumkit.ts";
import { BASS_DB, KICK_DB, psyTemplate } from "../src/pages/Synth/template.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "out/headroom");
fs.mkdirSync(out, { recursive: true });
const TARGET = -1.5;
/** A new track, alone, peaks near this (the Acid rule from LABS §53). */
const ALONE_DB = -8;

function peakOf(song: Song, tag: string): number {
  const s = structuredClone(song);
  for (const n of s.master.inserts.nodes) if (n.module.id === "limiter") n.bypass = true;
  const file = path.join(out, `${tag}.wav`);
  renderSongToFile(s, file, { from: 0, to: 16, tailSeconds: 0.5, format: "f32", resolveSample: (id) => (id.startsWith("kitwav-") ? fs.readFileSync(path.join(here, "../public/kits/psy-starter", `${id.slice(7)}.wav`)) : undefined) });
  const b = fs.readFileSync(file);
  let pk = 0;
  for (let i = 44; i < b.length; i += 4) pk = Math.max(pk, Math.abs(b.readFloatLE(i)));
  fs.rmSync(file);
  return 20 * Math.log10(pk);
}
const fmt = (x: number) => x.toFixed(1).padStart(6);

// 1. The starter song alone, by the faders of kick, bass and drums (dB). The master fader sits AFTER the limiter, so only the channels can make headroom.
const withLevels = ([k, b, d]: [number, number, number]) => {
  const s = structuredClone(psyTemplate());
  s.channels.find((c) => c.id === "kick")!.volDb = k;
  s.channels.find((c) => c.id === "bass")!.volDb = b;
  s.channels.find((c) => c.id === "drums")!.volDb = d;
  return s;
};
console.log("starter song alone, master limiter bypassed (target at or under", TARGET, "dBFS)");
for (const lv of [[0, -3, -3], [0, -3, -12], [-3, -6, -15], [-4, -7, -16], [-5, -8, -17], [-6, -9, -18]] as [number, number, number][]) console.log(`  kick ${lv[0]}, bass ${lv[1]}, drums ${lv[2]}: peak ${fmt(peakOf(withLevels(lv), "starter"))}`);
/** The levels this script holds the starter at for part 2 (what template.ts and drumkit.ts carry; K, B and D in the environment try others). */
const STARTER = withLevels([Number(process.env.K ?? KICK_DB), Number(process.env.B ?? BASS_DB), Number(process.env.D ?? DRUMS_DB)]);

// 2. The starter plus one new track of each kind, at the level its creator gives it.
const KIT = (f: string) => ({ id: `kit:psy-starter/${f}`, provider: "kit", licence: "LicenseRef-Creation-Studio-Original" });
const chunk = (f: string): Chunk => ({ n: 1, name: "Chunk", asset: { id: `kit:psy-starter/${f}`, title: f }, parent: `kit:psy-starter/${f}`, start: 0, length: 0.25, division: "1/16" as never, recipe: [], root: { midi: 60, confidence: 1, pitched: true }, licence: "LicenseRef-Creation-Studio-Original" });

type Maker = { name: string; make: (song: Song) => ReturnType<typeof addTrackCommands>; id: (song: Song) => string };
const lastChannel = (song: Song) => song.channels[song.channels.length - 1]!.id;
const makers: Maker[] = [
  ...(["litesynth", "psybass", "acid", "kick", "drumkit"] as TrackModule["id"][]).map((m) => ({ name: m, make: (song: Song) => addTrackCommands(song, m), id: lastChannel })),
  ...["zap", "snare", "crash"].map((f) => ({ name: `samplesynth (${f})`, make: (song: Song) => addTrackCommands(song, "samplesynth", { sample: KIT(f) }), id: lastChannel })),
  ...["zap", "snare"].map((f) => ({ name: `forge track (${f})`, make: (song: Song) => newTrackCommands(song, chunk(f)), id: lastChannel })),
  ...["zap", "crash"].map((f) => ({ name: `audio track (${f})`, make: (song: Song) => audioTrackCommands(song, { id: `kitwav-${f}`, title: f, model: "lyria", duration: 4 }), id: lastChannel })),
];
console.log("\nthe starter song plus one new track of each kind, at its default fader; then the fader that reaches the target");
for (const m of makers) {
  const base = STARTER;
  const cmds = m.make(base);
  if (cmds === undefined) continue;
  let song = applyCommands(base, cmds).song;
  const id = m.id(song);
  // Add track makes only the Lite Synth and the Acid with notes; the others start silent. Give them a representative bar (what a user writes first), as a test rig.
  const ch = song.channels.find((c) => c.id === id)!;
  const hasNotes = song.patterns.some((q) => q.kind === "midi" && (q.notes[id]?.length ?? 0) > 0);
  const module = ch.instrument?.nodes[0]?.module.id;
  if (!hasNotes && module !== undefined) {
    const roll = psyPattern({ root: "G1", bars: 1, style: "roll", idPrefix: "h" });
    const notes = module === "psybass" ? roll.bass : module === "kick" ? roll.kick : module === "drumkit" ? psyDrumNotes(4) : Array.from({ length: 16 }, (_, i) => ({ id: `n${i + 1}`, pitch: 60, start: i * 0.25, duration: 0.25, velocity: 0.8, slide: false }));
    song = applyCommands(song, [
      { op: "add", coll: "patterns", item: { id: "hp", kind: "midi", name: "h", lengthBeats: 4, notes: { [id]: notes } } },
      { op: "add", coll: "lanes", item: { id: "HL", name: "h", blocks: [] } },
      { op: "add", coll: "lanes/HL/blocks", item: { id: "hb", pattern: "hp", start: 0, length: 64 } },
    ]).song;
  }
  const at = (db: number | undefined) => {
    const s = structuredClone(song);
    if (db !== undefined) s.channels.find((c) => c.id === id)!.volDb = db;
    return peakOf(s, `new-${m.name.replace(/\W+/g, "-")}`);
  };
  const own = song.channels.find((c) => c.id === id)!.volDb;
  // The new track ALONE (every other channel muted), and then with the starter playing. The rule: alone it peaks near ALONE_DB, so a few tracks fit before the limiter.
  const alone = (db: number | undefined) => {
    const s = structuredClone(song);
    for (const c of s.channels) c.mute = c.id !== id;
    if (db !== undefined) s.channels.find((c) => c.id === id)!.volDb = db;
    return peakOf(s, `alone-${m.name.replace(/\W+/g, "-")}`);
  };
  const a0 = alone(0);
  const need = Math.round(ALONE_DB - a0);
  const withStarter = at(need);
  const line = `  ${m.name.padEnd(24)} alone at 0 dB: ${fmt(a0)}  -> fader ${String(need).padStart(4)} dB (now ${String(own).padStart(3)}): alone ${fmt(alone(need))}, with the starter ${fmt(withStarter)}`;
  console.log(line);
}
