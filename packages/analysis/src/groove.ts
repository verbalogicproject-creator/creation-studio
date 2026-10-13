// Audio-to-grid capture. Beat zero is startSeconds; this never edits a song.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { GM_DRUM_MAP, parseMidi, type MidiFile } from "@creation-studio/synth";
import { fineOnsets } from "./listen/musical.ts";
import { stft } from "./dsp.ts";
import { toMidi } from "./python.ts";

const SR = 44100;
const run = promisify(execFile);
export type GrooveNote = { pitch: number; beat: number; velocity: number; duration?: number };
export type GrooveOptions = { part: "drums" | "bass"; bpm: number; startSeconds?: number };
const snap = (beat: number) => Math.round(beat * 4) / 4;
function check(bpm: number, startSeconds: number): void {
  if (!Number.isFinite(bpm) || bpm < 30 || bpm > 300 || !Number.isFinite(startSeconds) || startSeconds < 0) throw new Error("Capture groove with BPM between 30 and 300 and a nonnegative startSeconds.");
}

/** Mono 44.1 kHz input, as fineOnsets requires. Classifies the short attack, not the entire decay. */
export function drumGroove(signal: Float32Array, bpm: number, startSeconds = 0): { notes: GrooveNote[] } {
  check(bpm, startSeconds);
  const hits = fineOnsets(signal).filter((time) => time >= startSeconds).map((time) => {
    const start = Math.round(time * SR), window = new Float32Array(2048);
    window.set(signal.subarray(start, Math.min(signal.length, start + window.length)));
    let low = 0, mid = 0, high = 0, midBins = 0, highBins = 0, strength = 0;
    for (const sample of window) strength += sample * sample;
    stft(window, 2048, 2048, (mag) => {
      for (let k = 1; k < mag.length; k++) {
        const hz = k * SR / 2048, power = mag[k]! ** 2;
        if (hz < 250) low += power;
        else if (hz < 4500) { mid += power; midBins++; }
        else { high += power; highBins++; }
      }
    });
    const pitch = low > mid + high ? 36 : mid / Math.max(1, midBins) >= 0.65 * high / Math.max(1, highBins) ? 38 : 42;
    if (!GM_DRUM_MAP[pitch]) throw new Error(`No General MIDI drum mapping for ${pitch}. Register the drum mapping before capture.`);
    return { pitch, beat: snap((time - startSeconds) * bpm / 60), strength: Math.sqrt(strength / window.length) };
  });
  const peak = Math.max(0, ...hits.map((hit) => hit.strength));
  const notes = new Map<string, GrooveNote>();
  for (const hit of hits) {
    const note = { pitch: hit.pitch, beat: hit.beat, velocity: Math.max(0.05, Math.min(1, hit.strength / (peak || 1))) };
    const key = `${note.pitch}:${note.beat}`, old = notes.get(key);
    if (!old || old.velocity < note.velocity) notes.set(key, note);
  }
  return { notes: [...notes.values()].sort((a, b) => a.beat - b.beat || a.pitch - b.pitch) };
}

/** Basic Pitch writes MIDI in its own tempo. Integrate that tempo map before snapping at the requested BPM. */
export function bassGroove(midi: MidiFile, bpm: number, startSeconds = 0): { notes: GrooveNote[] } {
  check(bpm, startSeconds);
  const tempos = [...midi.tempos].sort((a, b) => a.beat - b.beat);
  const secondsAt = (beat: number) => {
    let at = 0, seconds = 0, tempo = 120;
    for (const change of tempos) {
      if (change.beat > beat) break;
      seconds += (change.beat - at) * 60 / tempo;
      at = change.beat; tempo = change.bpm;
    }
    return seconds + (beat - at) * 60 / tempo;
  };
  const steps = new Map<number, GrooveNote>();
  for (const source of midi.tracks.flatMap((track) => track.notes)) {
    const seconds = secondsAt(source.start), duration = (secondsAt(source.start + source.duration) - seconds) * bpm / 60;
    if (seconds < startSeconds || duration < 1 / 8) continue; // a 1/32 note = 1/8 quarter-note beat
    let pitch = source.pitch;
    while (pitch < 28) pitch += 12;
    while (pitch > 52) pitch -= 12;
    const beat = snap((seconds - startSeconds) * bpm / 60);
    const note = { pitch, beat, duration, velocity: Math.max(0.05, Math.min(1, source.velocity)) };
    const old = steps.get(beat);
    if (!old || old.velocity < note.velocity) steps.set(beat, note);
  }
  const notes = [...steps.values()].sort((a, b) => a.beat - b.beat);
  // Keep the result monophonic even when a sustained transcription reaches into the next slot.
  for (let i = 0; i + 1 < notes.length; i++) notes[i]!.duration = Math.min(notes[i]!.duration!, notes[i + 1]!.beat - notes[i]!.beat);
  return { notes };
}

async function decode(file: string): Promise<Float32Array> {
  const { stdout } = await run("ffmpeg", ["-v", "error", "-i", file, "-ac", "1", "-ar", String(SR), "-f", "f32le", "-"], { encoding: "buffer", maxBuffer: 1 << 29 });
  const bytes = Uint8Array.from(stdout);
  return new Float32Array(bytes.buffer);
}
export async function captureGroove(file: string, options: GrooveOptions, helpers = { decode, toMidi }): Promise<{ notes: GrooveNote[] }> {
  check(options.bpm, options.startSeconds ?? 0);
  if (options.part === "drums") return drumGroove(await helpers.decode(file), options.bpm, options.startSeconds);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-groove-"));
  try {
    const transcribed = await helpers.toMidi(file, dir);
    if (!transcribed) throw new Error("Basic Pitch isn't installed (see README: Python helpers).");
    return bassGroove(parseMidi(fs.readFileSync(transcribed.midi)), options.bpm, options.startSeconds);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
