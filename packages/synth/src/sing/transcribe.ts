// Sing → notes, end to end: pitch frames → note candidates → tuning → key → beats and grid.
// Pure and deterministic (no clocks, no randomness): the same PCM and options give the same notes.
import type { Note } from "../schema/index.ts";
import { detectKey, type KeyResult } from "./key.ts";
import { trackPitch, type PitchFrame, type PitchOptions } from "./pitch.ts";
import { quantizeSpans, roundBeat, secondsToBeats, snapToScale, type ScaleSpec } from "./quantize.ts";
import { segmentNotes, type AttackKind, type SegmentOptions } from "./segment.ts";
import { correctSemitones, estimateDrift, estimateTuning, type DriftEstimate, type TuningEstimate } from "./tuning.ts";

export interface TranscribeOptions {
  bpm: number;
  /** Song beat at which second 0 of the PCM falls (count-in, region start, clock origin). */
  originBeat?: number;
  /** Grid in beats (0.25 = sixteenth notes in 4/4). */
  grid?: number;
  /** 0 = natural timing, 1 = on the grid. */
  strength?: number;
  /** When given, every note carries `sourceSpan` pointing back at this take. */
  takeId?: string;
  /** Note ids are `${idPrefix}-${index}`. */
  idPrefix?: string;
  /** "auto" estimates a global offset; a number (cents) forces it; "off" leaves the pitches as sung. */
  tuning?: "auto" | "off" | number;
  /** Slow drift correction (a singer going flat over the phrase). Off by default. */
  drift?: boolean;
  /** Snap to a scale ("key" = the detected key). Separate from tuning; off by default. */
  snapScale?: ScaleSpec | "key" | false;
  /** "dynamic" derives velocity from each note's level; a number is used for every note. */
  velocity?: "dynamic" | number;
  pitch?: PitchOptions;
  segment?: SegmentOptions;
  /** Also return the raw pitch frames (for drawing the trace). */
  includeFrames?: boolean;
}

export interface SingNoteDiagnostic {
  id: string;
  /** 0..1, a heuristic from clarity and spread, lowered by flags. Not a probability. */
  confidence: number;
  /** "pitch unclear", "possible extra syllable", "octave?", "snapped to scale". */
  flags: string[];
  /** Raw timing in beats (before the grid) and in seconds of the take. */
  rawStart: number;
  rawDuration: number;
  rawFrom: number;
  rawTo: number;
  /** The pitch after tuning correction, as a continuous MIDI number; `pitch` is its rounding. */
  semitones: number;
  attack: AttackKind;
}

export interface SingTranscription {
  notes: Note[];
  /** Estimated (or forced) global tuning offset in cents; negative = the singer was flat. */
  tuningCents: number;
  tuning: TuningEstimate;
  drift: DriftEstimate | null;
  key: KeyResult | null;
  diagnostics: {
    notes: SingNoteDiagnostic[];
    seconds: number;
    frames?: PitchFrame[];
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Turn mono PCM of a sung melody into schema-shaped notes. */
export function transcribeSinging(pcm: Float32Array, sampleRate: number, options: TranscribeOptions): SingTranscription {
  const { bpm, originBeat = 0, grid = 0.25, strength = 0.5, takeId, idPrefix = "sing", tuning = "auto", velocity = "dynamic" } = options;
  const frames = trackPitch(pcm, sampleRate, options.pitch);
  const candidates = segmentNotes(frames, options.segment);
  const estimate = typeof tuning === "number" ? { cents: tuning, confidence: 1, used: candidates.length } : tuning === "off" ? { cents: 0, confidence: 0, used: 0 } : estimateTuning(candidates);
  const drift = options.drift ? estimateDrift(candidates, estimate.cents) : null;
  const continuous = candidates.map((c) => correctSemitones(c, estimate.cents, drift ?? undefined));
  const rounded = continuous.map((s) => clamp(Math.round(s), 0, 127));
  const key = detectKey(rounded.map((pitch, i) => ({ pitch, duration: candidates[i].end - candidates[i].start })));
  const scale = options.snapScale === "key" ? (key ? { tonic: key.best.tonic, mode: key.best.mode } : null) : options.snapScale || null;
  const raw = candidates.map((c) => ({ start: secondsToBeats(c.start, { bpm, originBeat }), end: secondsToBeats(c.end, { bpm, originBeat }) }));
  const placed = quantizeSpans(raw, grid, strength);
  const levels = candidates.map((c) => c.level).sort((a, b) => a - b);
  const reference = levels.length ? levels[Math.min(levels.length - 1, Math.floor(levels.length * 0.9))] : 1;
  const notes: Note[] = [];
  const notesDiagnostics: SingNoteDiagnostic[] = [];
  candidates.forEach((c, i) => {
    const id = `${idPrefix}-${i}`;
    const flags = [...c.flags];
    let pitch = rounded[i];
    if (scale) {
      const snapped = clamp(snapToScale(pitch, scale), 0, 127);
      if (snapped !== pitch) flags.push("snapped to scale");
      pitch = snapped;
    }
    const level = reference > 0 ? clamp(c.level / reference, 0, 1) : 1;
    const note: Note = {
      id,
      pitch,
      start: Math.max(0, placed[i].start),
      duration: placed[i].duration,
      velocity: typeof velocity === "number" ? clamp(velocity, 0, 1) : Math.round((0.35 + 0.6 * level ** 0.6) * 100) / 100,
      slide: false,
      accent: false,
    };
    if (takeId) note.sourceSpan = { take: takeId, from: Math.max(0, c.start), to: Math.max(0, c.end) };
    notes.push(note);
    const doubts = flags.filter((f) => f !== "snapped to scale").length;
    notesDiagnostics.push({
      id,
      confidence: Math.round(clamp(c.clarity - Math.min(0.3, c.spreadCents / 200) - 0.15 * doubts, 0, 1) * 100) / 100,
      flags,
      rawStart: roundBeat(raw[i].start),
      rawDuration: roundBeat(raw[i].end - raw[i].start),
      rawFrom: c.start,
      rawTo: c.end,
      semitones: continuous[i],
      attack: c.attack,
    });
  });
  const diagnostics: SingTranscription["diagnostics"] = { notes: notesDiagnostics, seconds: pcm.length / sampleRate };
  if (options.includeFrames) diagnostics.frames = frames;
  return { notes, tuningCents: estimate.cents, tuning: estimate, drift, key, diagnostics };
}
