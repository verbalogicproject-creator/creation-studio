// Optional Python helpers (installed with uv; see README). Each returns null when the tool
// isn't installed, so callers fall back to the JS paths.
//   PyMusicLooper: finds loop points by how similar candidate start/end points sound.
//   Basic Pitch (ONNX, no TensorFlow): audio → MIDI.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const home = os.homedir();
const LOOPER = process.env.STUDIO_PYMUSICLOOPER ?? path.join(home, ".local/bin/pymusiclooper");
const BP_VENV = process.env.STUDIO_BASIC_PITCH_VENV ?? path.join(home, ".local/share/basic-pitch-venv");
const BP_BIN = path.join(BP_VENV, "bin/basic-pitch");

export type LoopPoint = { start: number; end: number; score: number };

export const hasLooper = () => fs.existsSync(LOOPER);
export const hasBasicPitch = () => fs.existsSync(BP_BIN);

/** Top loop candidates (seconds), best first. Slow on a phone (~2 min for 30 s of audio). */
export async function loopPoints(file: string, top = 5): Promise<LoopPoint[] | null> {
  if (!hasLooper()) return null;
  const { stdout } = await run(LOOPER, ["export-points", "--path", file, "--alt-export-top", String(top), "--fmt", "seconds"], { cwd: os.tmpdir(), maxBuffer: 1 << 24, timeout: 15 * 60_000 });
  // Each line: start end note_distance loudness_difference score
  return stdout.trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number)).filter((c) => c.length >= 5 && c.every(Number.isFinite))
    .map((c) => ({ start: c[0], end: c[1], score: Number(c[4].toFixed(3)) }))
    .sort((a, b) => b.score - a.score);
}

/**
 * Transcribe to a MIDI file; returns its path and a pitch-class histogram. Each run writes into
 * its own job folder, so two transcriptions in the same folder can't pick up each other's
 * result; the MIDI is then moved to `<outDir>/<input name>.basic-pitch.mid`. Pass `signal` to cancel.
 */
export async function toMidi(file: string, outDir: string, opts: { signal?: AbortSignal } = {}): Promise<{ midi: string; notes: number; pitchClasses: Record<string, number> } | null> {
  if (!hasBasicPitch()) return null;
  const job = path.join(outDir, `.basic-pitch-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  fs.mkdirSync(job, { recursive: true });
  const midi = path.join(outDir, `${path.basename(file).replace(/\.[^.]+$/, "")}.basic-pitch.mid`);
  try {
    const model = fs.readdirSync(path.join(BP_VENV, "lib")).map((p) => path.join(BP_VENV, "lib", p, "site-packages/basic_pitch/saved_models/icassp_2022/nmp.onnx")).find((p) => fs.existsSync(p));
    await run(BP_BIN, [job, file, ...(model ? ["--model-path", model] : [])], { maxBuffer: 1 << 24, timeout: 15 * 60_000, signal: opts.signal });
    const made = fs.readdirSync(job).filter((f) => f.endsWith(".mid"));
    if (made.length !== 1) throw new Error(`Basic Pitch wrote ${made.length} MIDI files for ${path.basename(file)}; expected one.`);
    fs.renameSync(path.join(job, made[0]!), midi);
  } finally {
    fs.rmSync(job, { recursive: true, force: true });
  }
  const { stdout } = await run(path.join(BP_VENV, "bin/python"), ["-c", `
import pretty_midi, json, collections, sys
m = pretty_midi.PrettyMIDI(sys.argv[1])
notes = [n for i in m.instruments for n in i.notes]
pc = collections.Counter(pretty_midi.note_number_to_name(n.pitch)[:-1] for n in notes)
print(json.dumps({"notes": len(notes), "pitchClasses": dict(pc)}))`, midi], { maxBuffer: 1 << 20 });
  return { midi, ...JSON.parse(stdout.trim().split("\n").at(-1)!) };
}

// Major/minor key profiles (Krumhansl–Kessler) for a MIDI-based second opinion on the key.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Key from a pitch-class histogram (weighted note counts), by profile correlation. */
export function keyFromPitchClasses(pc: Record<string, number>): string {
  const h = NAMES.map((n) => pc[n] ?? 0);
  const corr = (p: number[], shift: number) => {
    const x = h, y = NAMES.map((_, i) => p[(i - shift + 12) % 12]);
    const mx = x.reduce((a, b) => a + b) / 12, my = y.reduce((a, b) => a + b) / 12;
    let num = 0, dx = 0, dy = 0;
    for (let i = 0; i < 12; i++) { num += (x[i] - mx) * (y[i] - my); dx += (x[i] - mx) ** 2; dy += (y[i] - my) ** 2; }
    return num / Math.sqrt(dx * dy || 1);
  };
  let best = { score: -2, key: "" };
  for (let s = 0; s < 12; s++) {
    for (const [p, mode] of [[MAJOR, "major"], [MINOR, "minor"]] as const) {
      const c = corr(p as unknown as number[], s);
      if (c > best.score) best = { score: c, key: `${NAMES[s]} ${mode}` };
    }
  }
  return best.key;
}
