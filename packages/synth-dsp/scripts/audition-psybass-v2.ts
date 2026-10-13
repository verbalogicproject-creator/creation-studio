// Psy Bass 0.4.0 Sounds: each new factory Sound soloed over a kick at 145 BPM (four bars: kick on the beat, bass on the three sixteenths between),
// measured against the default Rolling (link) bass on the same line. Writes auditions/psybass/*.wav (git-ignored) and prints a table.
// Usage: npx tsx packages/synth-dsp/scripts/audition-psybass-v2.ts [--fit]   (--fit: also prints the level that matches the Rolling bass's LUFS)
// No cloud calls. Loudness is BS.1770 integrated, mono, of the bass alone (the kick is only the groove).
import fs from "node:fs";
import path from "node:path";
import { cleanup, lufs, peak, renderNotes, SAMPLE_RATE, toDb, writeWav, BEAT } from "./audition-lib.ts";
import { renderPsybass, wamPsybass, type Note } from "./psybass-render.ts";

const fit = process.argv.includes("--fit");
const soundsDir = path.resolve(import.meta.dirname, "../../../apps/web/public/sounds/psybass");
const out = path.resolve(import.meta.dirname, "../../../auditions/psybass");
type SoundFile = { id: string; name: string; module: { version: string }; params: Record<string, number> };
const read = (id: string) => JSON.parse(fs.readFileSync(path.join(soundsDir, `${id}.json`), "utf8")) as SoundFile;
const BARS = 4, SECONDS = BARS * 4 * BEAT + 0.4, step = BEAT / 4;
// The line: the three sixteenths after each beat, a low root with an octave jump and a fifth now and then.
const pitches = [31, 31, 43, 31, 31, 38, 31, 43, 31, 34, 31, 31];
const notes: Note[] = [];
for (let beat = 0; beat < BARS * 4; beat++) for (let k = 1; k <= 3; k++) notes.push({ start: beat * BEAT + k * step, duration: step * 0.95, pitch: pitches[(beat * 3 + k - 1) % pitches.length]! });
const kick = Array.from({ length: BARS * 4 }, (_, beat) => ({ start: beat * BEAT, duration: 0.2, pitch: 36, velocity: 1 }));

const mono = (c: Float32Array[]) => { const m = new Float32Array(c[0]!.length); for (let i = 0; i < m.length; i++) m[i] = (c[0]![i]! + (c[1]?.[i] ?? c[0]![i]!)) / 2; return m; };
async function bass(params: Record<string, number>) { return mono(await renderPsybass(wamPsybass, notes, SECONDS, params)); }
const mixed = (a: Float32Array, b: Float32Array) => { const m = new Float32Array(Math.min(a.length, b.length)); for (let i = 0; i < m.length; i++) m[i] = a[i]! + b[i]!; return m; };

const kickMono = mono(await renderNotes("kick", kick, SECONDS));
const target = lufs(await bass(read("bass-rolling-link").params));
console.log(`Rolling (link) reference: ${target.toFixed(2)} LUFS`);
fs.mkdirSync(out, { recursive: true });
const rows: string[] = ["| Sound | level (dB) | LUFS | vs Rolling (LU) | sample peak (dBFS) |", "|---|---|---|---|---|"];
for (const id of ["bass-rolling-link", "bass-rolling-mid", "bass-super-roll", "bass-square-super-mids", "bass-growl-layer"]) {
  const s = read(id);
  let level = s.params.level ?? -6, x = await bass(s.params), l = lufs(x);
  if (fit && id !== "bass-rolling-link") for (let i = 0; i < 3; i++) { level = Math.round((level + target - l) * 10) / 10; x = await bass({ ...s.params, level }); l = lufs(x); }
  writeWav(path.join(out, `${id}-solo.wav`), [x], "f32");
  writeWav(path.join(out, `${id}-kick.wav`), [mixed(x, kickMono)], "f32");
  rows.push(`| ${s.name} | ${level} | ${l.toFixed(2)} | ${(l - target).toFixed(2)} | ${toDb(peak(x)).toFixed(1)} |`);
}
console.log(rows.join("\n"));
void SAMPLE_RATE;
cleanup();
