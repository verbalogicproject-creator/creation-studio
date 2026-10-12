// Run: node --import tsx apps/web/scripts/audition-sounds.ts <output-folder>
// Every factory instrument Sound, heard on its own: the psy template with a track of that instrument (added the way the page
// adds it, so it plays its starter line), the Sound applied with apply_sound, that track soloed, four bars at 145 BPM.
// The instrument's own default is rendered once as the reference. The psychedelic pack (bell-, pad-, pluck-, laser-, psy- Sounds) plays a phrase that
// fits its group in place of the starter line (see `phraseFor`). Optional second argument: only the Sounds whose id starts with it. No cloud calls.
import fs from "node:fs";
import path from "node:path";
import { applyEnvelope, Sound, type Song } from "@creation-studio/synth";
import { renderSongToFile } from "@creation-studio/synth/node";
import { psyTemplate } from "../src/pages/Synth/template.ts";
import { addTrackCommands } from "../src/pages/Synth/addtrack.ts";
import { loadSoundCommands } from "../src/pages/Synth/sounds.ts";
import { measurePsyfxWav, psyfxAudition, psyfxDifferences, psyfxPhrase } from "./audition-psyfx-phrases.ts";

const dir = process.argv[2];
if (!dir) throw new Error("Give an output folder as the first argument.");
const only = process.argv[3];
const still = process.env.AUDITION_STILL === "1";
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

// ---------- phrases for the psychedelic pack ----------
type PhraseNote = { id: string; pitch: number; start: number; duration: number; velocity: number; slide: boolean; accent: boolean };
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const mk = (list: [number, number, number, number?, boolean?, boolean?][]): PhraseNote[] => list.map(([pitch, start, duration, velocity = 0.8, slide = false, accent = false], i) => ({ id: `n${i + 1}`, pitch, start, duration, velocity, slide, accent }));
/** Where in the register a Sound sits: semitones added to its phrase (a gong is played low, water drops high). */
const SHIFT: Record<string, number> = { "laser-fall": -12, "laser-pew": -12, "laser-rise": 12, "psy-cosmic-sweep": 12, "psy-squelch-rise": -12, "laser-zap": 0, "bell-tubular": -12, "bell-ritual": -12, "bell-gong": -24, "pad-drone": -12, "pad-shimmer": 12, "psy-water-drops": 24, "psy-alien-chatter": 12, "psy-ring-drone": -12, "bell-glass": 12, "bell-music-box": 12, "laser-dive": -12, "laser-bubble": 0 };
const A_MINOR = [0, 3, 7, 12, 7, 3];
/** The group's phrase over 4 bars (16 beats), or undefined for Sounds outside the pack (they keep the starter line). */
export function phraseFor(id: string, module: string): PhraseNote[] | undefined {
  const parts = id.split("-");
  const wtGroup = parts[0] === "wt" ? parts[1] : undefined; // the Wavetable pack: wt-<lead|pad|pluck|bass|psy>-<name>
  const group = wtGroup === undefined ? parts[0] : `wt${wtGroup}`;
  const shift = SHIFT[id] ?? 0;
  const out = (n: PhraseNote[]) => n.map((x) => ({ ...x, pitch: Math.max(0, Math.min(127, x.pitch + shift)) }));
  if (group === "wtlead" || group === "wtpsy") {
    // A rolling 1/16 line with long notes (the psychedelic pack's line, higher for leads); the riser holds two long notes.
    if (id === "wt-psy-riser") return out(mk([[57, 0, 7.8, 0.85, false, true], [60, 8, 7.8, 0.85, false, true]]));
    const r = rng(145), pool = [0, 0, 0, 12, 3, 7, 1, 5, 10, 12, 0, 7], notes: [number, number, number, number?, boolean?, boolean?][] = [];
    const base = group === "wtlead" ? 62 : 57;
    for (let bar = 0; bar < 4; bar++) {
      for (let s = 0; s < 12; s++) notes.push([base + pool[Math.floor(r() * pool.length)]!, bar * 4 + s * 0.25, 0.2, 0.55 + r() * 0.45, r() < 0.15, r() < 0.2]);
      notes.push([base + [7, 12, 3, 10][bar]!, bar * 4 + 3, 1, 0.9, false, true]);
    }
    return out(mk(notes));
  }
  if (group === "wtbass") {
    // The rolling off-beat line: three 1/16 notes between the kicks (the kick plays the beats), A1 with octave and fifth jumps on some last ones.
    const r = rng(33), notes: [number, number, number, number?][] = [], root = [33, 33, 31, 29];
    for (let beat = 0; beat < 16; beat++) for (let k = 1; k <= 3; k++) notes.push([root[Math.floor(beat / 4)]! + (k === 3 && r() < 0.3 ? (r() < 0.5 ? 12 : 7) : 0), beat + k * 0.25, 0.2, k === 1 ? 0.95 : 0.8]);
    return out(mk(notes));
  }
  if (group === "wtpad") return out(mk([[57, 0, 7.5, 0.8], [60, 0, 7.5, 0.8], [64, 0, 7.5, 0.8], [69, 0, 7.5, 0.8], [55, 8, 7.5, 0.8], [60, 8, 7.5, 0.8], [62, 8, 7.5, 0.8], [67, 8, 7.5, 0.8]]));
  if (group === "bell") return out(mk([[76, 0, 3], [79, 3.5, 3], [72, 8, 3], [81, 11, 4]]));
  if (group === "pad") return out(mk([[57, 0, 7.5, 0.8], [60, 0, 7.5, 0.8], [64, 0, 7.5, 0.8], [69, 0, 7.5, 0.8], [55, 8, 7.5, 0.8], [60, 8, 7.5, 0.8], [62, 8, 7.5, 0.8], [67, 8, 7.5, 0.8]]));
  if (group === "pluck" || group === "wtpluck") {
    const bars = [0, 0, -4, -2], notes: [number, number, number, number?][] = [];
    for (let i = 0; i < 64; i++) notes.push([57 + bars[Math.floor(i / 16)]! + A_MINOR[i % 6]!, i * 0.25, 0.2, i % 4 === 0 ? 0.95 : 0.7]);
    return out(mk(notes));
  }
  if (group === "laser") {
    const pitches = [76, 72, 79, 69], notes: [number, number, number, number?, boolean?][] = [];
    // Acid's laser is its slide: every note after the first glides in across an octave or more.
    const acid = module === "acid";
    for (let i = 0; i < 16; i++) notes.push([acid ? (i % 2 === 0 ? 62 : 86) : pitches[i % 4]!, i, acid ? 0.9 : 0.5, 0.9, acid && i > 0]);
    return out(mk(notes));
  }
  if (group === "psy") {
    // A rolling 1/16 line: eleven sixteenths then a held beat in every bar, the pitches drawn from a phrygian-flavoured set with octave jumps.
    const r = rng(145), pool = [0, 0, 0, 12, 3, 7, 1, 5, 10, 12, 0, 7], notes: [number, number, number, number?, boolean?, boolean?][] = [];
    for (let bar = 0; bar < 4; bar++) {
      for (let s = 0; s < 12; s++) notes.push([57 + pool[Math.floor(r() * pool.length)]!, bar * 4 + s * 0.25, 0.2, 0.55 + r() * 0.45, r() < 0.15, r() < 0.2]);
      notes.push([57 + [7, 12, 3, 10][bar]!, bar * 4 + 3, 1, 0.9, false, true]);
    }
    return out(mk(notes));
  }
  return undefined;
}

const entry_ok = (id: string) => id.startsWith(only!);
const files: string[] = [], failures: { file: string; error: string }[] = [];
const resolveSample = (id: string) => (id.startsWith("kitwav-") ? fs.readFileSync(new URL(`../public/kits/psy-starter/${id.slice(7)}.wav`, import.meta.url)) : undefined);
/** The song with only `channel` (and, for the Wavetable basses, the kick under it) soloed. */
const soloing = (song: Song, ...on: string[]): Song => { const x = structuredClone(song); for (const c of x.channels) c.solo = on.includes(c.id); return x; };
function render(song: Song, file: string) {
  try {
    renderSongToFile(song, path.join(dir, file), { from: 0, to: 16, tailSeconds: 2, format: "s24", resolveSample });
    files.push(file); console.log(file);
  } catch (e) { failures.push({ file, error: String(e) }); console.error(`${file}: ${e}`); }
}

/** A Psy FX render at its own length, as float so the peak is measured as it is. */
function renderFx(song: Song, file: string, to: number, tailSeconds: number) {
  try {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    renderSongToFile(song, path.join(dir, file), { from: 0, to, tailSeconds, format: "f32", resolveSample });
    files.push(file); console.log(file);
  } catch (e) { failures.push({ file, error: String(e) }); console.error(`${file}: ${e}`); }
}

for (const module of [...new Set(index.sounds.map((s) => s.module))]) {
  const base = setup(module === "samplesynth" ? "litesynth" : module);
  if (!base) continue;
  if (module !== "samplesynth" && !only) render(base.song, `${module}-0-default.wav`);
  if (module === "wavetable" && (!only || "wt-".startsWith(only) || only.startsWith("wt-"))) {
    // The bypass reference of the Wavetable pack: the bare init patch on each group's phrase (a lead, pad, pluck, bass and psychedelic line).
    for (const g of ["lead", "pad", "pluck", "bass", "psy"]) {
      const id = `wt-${g}-ref`;
      let song = structuredClone(base.song);
      const pat = song.patterns.find((p) => p.kind === "midi" && p.notes[base.channel] !== undefined && p.id !== "roll")!;
      pat.lengthBeats = 16; pat.notes[base.channel] = phraseFor(id, module)!;
      render(g === "bass" ? soloing(song, base.channel, "kick") : song, `ref-${id}.wav`);
    }
  }
  for (const entry of index.sounds.filter((s) => s.module === module)) {
    let sound = Sound.parse(JSON.parse(fs.readFileSync(new URL(entry.file, root), "utf8")));
    // AUDITION_STILL=1 renders each Sound without its movement (matrix depths 0, no modulators or cables) as `<file>-still.wav`: the difference from the
    // normal render is how much the movement is heard (a Sound whose movement points at nothing shows no difference).
    if (still) {
      const { modulators: _m, connections: _c, ...rest } = sound;
      sound = Sound.parse({ ...rest, params: Object.fromEntries(Object.entries(sound.params).map(([k, v]) => [k, /^mod\d_depth$/.test(k) ? 0 : v])) });
    }
    try {
      // The Sample Synth has no starter track of its own here: its Sound replaces the Lite Synth track's instrument.
      if (only && !entry.id.startsWith(only)) continue;
      const commands = loadSoundCommands(base.song, base.channel, sound) ?? [{ op: "apply_sound", channel: base.channel, sound }];
      let song = apply(base.song, commands, entry.id);
      if (module === "psyfx" && entry.id.startsWith("fx-")) {
        // Psy FX: its own length-matched phrase with the quiet kick marker; the init reference (the bare instrument) plays the same notes beside it.
        const fx = psyfxPhrase(sound), name = `${module}-${entry.id}`;
        fs.mkdirSync(path.join(dir, "solo"), { recursive: true });
        renderFx(psyfxAudition(song, base.channel, sound, false), `solo/${name}.wav`, fx.endBeat, fx.tailSeconds);
        renderFx(psyfxAudition(song, base.channel, sound), `${name}.wav`, fx.endBeat, fx.tailSeconds);
        renderFx(psyfxAudition(base.song, base.channel, sound), `${name}-init.wav`, fx.endBeat, fx.tailSeconds);
        continue;
      }
      const phrase = phraseFor(entry.id, module);
      if (phrase) {
        song = structuredClone(song);
        const pat = song.patterns.find((p) => p.kind === "midi" && p.notes[base.channel] !== undefined && p.id !== "roll")!;
        pat.lengthBeats = 16;
        pat.notes[base.channel] = phrase;
      }
      if (entry.id.startsWith("wt-bass-")) {
        render(soloing(song, base.channel, "kick"), `${module}-${entry.id}${still ? "-still" : ""}.wav`); // heard under the kick
        render(soloing(song, base.channel), `${module}-${entry.id}${still ? "-still" : ""}-only.wav`); // the bass alone, which is what is measured
      } else render(song, `${module}-${entry.id}${still ? "-still" : ""}.wav`);
    } catch (e) { failures.push({ file: `${module}-${entry.id}.wav`, error: String(e) }); }
  }
}
// Psy FX measurements: the solo WAVs by group, with the difference from the group (a pair that became nearly identical is flagged).
{
  const groups = new Map<string, ReturnType<typeof measurePsyfxWav>[]>();
  for (const entry of index.sounds.filter((s) => s.module === "psyfx" && s.id.startsWith("fx-") && (!only || entry_ok(s.id)))) {
    const file = path.join(dir, "solo", `psyfx-${entry.id}.wav`);
    if (!fs.existsSync(file)) continue;
    const sound = Sound.parse(JSON.parse(fs.readFileSync(new URL(entry.file, root), "utf8")));
    const group = psyfxPhrase(sound).group;
    groups.set(group, [...(groups.get(group) ?? []), measurePsyfxWav(file)]);
  }
  const measured = [...groups].flatMap(([group, rows]) => psyfxDifferences(rows).map((r) => ({ group, ...r })));
  if (measured.length) fs.writeFileSync(path.join(dir, "measurements.json"), `${JSON.stringify(measured, null, 2)}\n`);
}
fs.writeFileSync(path.join(dir, "manifest.json"), `${JSON.stringify({ bars: 4, bpm: 145, files, failures }, null, 2)}\n`);
console.log(`${files.length} WAVs; ${failures.length} failures.`);
