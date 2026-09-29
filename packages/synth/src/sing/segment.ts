// Turning a pitch track into note candidates. Notes are split on ATTACKS, not only on pitch
// changes: a voiced "l" between two "la" syllables has no silence, so the cue is an energy dip
// (rms falls, then rises again). Pitch is judged per note from a robust centre (median), so
// vibrato does not split a note and a scoop into a stable pitch belongs to its destination.
import type { PitchFrame } from "./pitch.ts";

export interface SegmentOptions {
  /** Shortest note kept; shorter fragments merge into a neighbour of similar pitch or are dropped. */
  minNoteMs?: number;
  /** A frame is a voiced seed when clarity is at least this... */
  clarityMin?: number;
  /** ...and it extends up to 3 frames into weaker frames (note onsets and tails) down to this. */
  clarityEdge?: number;
  /** Voicing gate: rms relative to the take's 95th-percentile level. */
  gateRel?: number;
  /** Unvoiced dropouts up to this long inside one pitch are bridged (no split). */
  bridgeMs?: number;
  /** Energy valley depth (dB below the lower shoulder) that counts as a re-attack. */
  dipDb?: number;
  /** How far either side of a valley the shoulders are looked for. */
  dipWindowMs?: number;
  /** A held pitch this far (semitones) from the note's centre starts a new note... */
  jumpSemitones?: number;
  /** ...if it stays there this long. */
  jumpHoldMs?: number;
  /** Start of a note ignored for the pitch centre (scoops). */
  scoopSkipMs?: number;
  /** An isolated run of frames at an octave offset from agreeing neighbours, up to this long, is folded back. */
  octaveRunMs?: number;
}

export const SEGMENT_DEFAULTS: Required<SegmentOptions> = {
  minNoteMs: 50,
  clarityMin: 0.8,
  clarityEdge: 0.5,
  gateRel: 0.05,
  bridgeMs: 30,
  dipDb: 3,
  dipWindowMs: 120,
  jumpSemitones: 0.7,
  jumpHoldMs: 40,
  scoopSkipMs: 60,
  octaveRunMs: 60,
};

export type AttackKind = "onset" | "energy" | "pitch";

export interface NoteCandidate {
  /** Seconds from the start of the take. */
  start: number;
  end: number;
  /** Robust centre as a continuous MIDI number (69 = 440 Hz), before tuning correction. */
  semitones: number;
  /** Mean clarity of the pitched frames. */
  clarity: number;
  /** Peak rms of the note (linear). */
  level: number;
  /** Spread of the pitch around the centre, in cents (standard deviation, scoop frames skipped). */
  spreadCents: number;
  /** How the note began: after silence, after an energy dip, or from a sustained pitch change. */
  attack: AttackKind;
  /** For energy attacks, how deep the dip was (dB). */
  attackDepthDb: number;
  flags: string[];
}

export const FLAG_PITCH_UNCLEAR = "pitch unclear";
export const FLAG_EXTRA_SYLLABLE = "possible extra syllable";
export const FLAG_OCTAVE = "octave?";

export const hzToSemitones = (hz: number) => 69 + 12 * Math.log2(hz / 440);

export function median(values: readonly number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function percentile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

const VOICED = 1;
const HOLE = 2; // a bridged dropout: counts as inside the note but has no pitch

interface Run {
  lo: number;
  hi: number;
}

/** Which frames belong to a sung note: confident seeds, their weak edges, and short bridged dropouts. */
function markVoicing(frames: readonly PitchFrame[], semis: Float64Array, gate: number, o: Required<SegmentOptions>, bridge: number): Uint8Array {
  const n = frames.length;
  const state = new Uint8Array(n);
  const usable = (i: number, clarity: number) => frames[i].hz !== null && frames[i].clarity >= clarity && frames[i].rms >= gate;
  for (let i = 0; i < n; i++) if (usable(i, o.clarityMin)) state[i] = VOICED;
  const seed = Uint8Array.from(state);
  // Weak edges: up to three frames next to a seed, if the pitch continues from it.
  for (let i = 1, reach = 0; i < n; i++) {
    if (seed[i - 1]) reach = 3;
    if (!state[i] && reach > 0 && state[i - 1] === VOICED && usable(i, o.clarityEdge) && Math.abs(semis[i] - semis[i - 1]) < 1.5) {
      state[i] = VOICED;
      reach--;
    } else if (!seed[i]) reach = 0;
  }
  for (let i = n - 2, reach = 0; i >= 0; i--) {
    if (seed[i + 1]) reach = 3;
    if (!state[i] && reach > 0 && state[i + 1] === VOICED && usable(i, o.clarityEdge) && Math.abs(semis[i] - semis[i + 1]) < 1.5) {
      state[i] = VOICED;
      reach--;
    } else if (!seed[i]) reach = 0;
  }
  // Short dropouts with real energy in them (a tracker glitch, not a rest) are bridged.
  for (let i = 1; i < n; ) {
    if (state[i] || !state[i - 1]) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && !state[j]) j++;
    const bridged = j < n && j - i <= bridge && state[j] === VOICED && Math.abs(semis[j] - semis[i - 1]) < 1 && frames.slice(i, j).every((f) => f.rms >= gate);
    if (bridged) for (let k = i; k < j; k++) state[k] = HOLE;
    i = j;
  }
  return state;
}

function runsOf(state: Uint8Array): Run[] {
  const runs: Run[] = [];
  for (let i = 0; i < state.length; i++) {
    if (!state[i]) continue;
    let j = i;
    while (j + 1 < state.length && state[j + 1]) j++;
    runs.push({ lo: i, hi: j });
    i = j;
  }
  return runs;
}

/**
 * Fold isolated octave flips back. Consecutive frames within 5 semitones form a stable stretch; a
 * short stretch sitting an octave (or two) from neighbours that agree with each other is a tracker
 * error. Long stretches are left alone: a real octave leap is sustained.
 */
function fixOctaves(semis: Float64Array, run: Run, maxFrames: number, flagged: Uint8Array): void {
  const stretches: { a: number; b: number; count: number; med: number }[] = [];
  let a = -1;
  let last = -1;
  const close = () => {
    if (a < 0) return;
    const values: number[] = [];
    for (let i = a; i <= last; i++) if (!Number.isNaN(semis[i])) values.push(semis[i]);
    stretches.push({ a, b: last, count: values.length, med: median(values) });
  };
  for (let i = run.lo; i <= run.hi; i++) {
    if (Number.isNaN(semis[i])) continue;
    if (a >= 0 && Math.abs(semis[i] - semis[last]) > 5) {
      close();
      a = i;
    } else if (a < 0) a = i;
    last = i;
  }
  close();
  for (let k = 0; k < stretches.length; k++) {
    const s = stretches[k];
    if (s.count > maxFrames) continue;
    const before = k > 0 ? stretches[k - 1].med : NaN;
    const after = k + 1 < stretches.length ? stretches[k + 1].med : NaN;
    let ref = NaN;
    if (!Number.isNaN(before) && !Number.isNaN(after)) ref = Math.abs(before - after) < 2 ? (before + after) / 2 : NaN;
    else ref = Number.isNaN(before) ? after : before;
    if (Number.isNaN(ref)) continue;
    const octaves = Math.round((s.med - ref) / 12);
    if (octaves === 0 || Math.abs(s.med - ref - 12 * octaves) > 1.5) continue;
    for (let i = s.a; i <= s.b; i++) {
      if (Number.isNaN(semis[i])) continue;
      semis[i] -= 12 * octaves;
      flagged[i] = 1;
    }
    s.med -= 12 * octaves;
  }
}

interface Boundary {
  index: number;
  kind: AttackKind;
  depth: number;
}

/** Re-attacks inside a run: local energy valleys deep enough relative to both shoulders. */
function energyBoundaries(db: Float64Array, run: Run, win: number, dipDb: number, minGap: number): Boundary[] {
  const out: Boundary[] = [];
  for (let v = run.lo + 1; v < run.hi; v++) {
    let isMin = true;
    for (let j = Math.max(run.lo, v - 3); j <= Math.min(run.hi, v + 3) && isMin; j++) {
      if (j < v && db[j] <= db[v]) isMin = false;
      if (j > v && db[j] < db[v]) isMin = false;
    }
    if (!isMin) continue;
    let left = -Infinity;
    let right = -Infinity;
    for (let j = Math.max(run.lo, v - win); j <= v; j++) left = Math.max(left, db[j]);
    for (let j = v; j <= Math.min(run.hi, v + win); j++) right = Math.max(right, db[j]);
    const depth = Math.min(left, right) - db[v];
    const previous = out[out.length - 1];
    if (depth >= dipDb && (!previous || v - previous.index >= minGap)) out.push({ index: v, kind: "energy", depth });
  }
  return out;
}

/**
 * Sustained pitch changes inside [lo, hi]. The note's centre is the median of its recent frames
 * (scoop frames at the start skipped); a frame more than `jump` away only starts a new note if the
 * following `hold` frames sit together at a different pitch, so vibrato and glitches do not split.
 */
function pitchBoundaries(semis: Float64Array, lo: number, hi: number, jump: number, hold: number, skip: number): Boundary[] {
  const out: Boundary[] = [];
  let a = lo;
  for (let i = lo; i <= hi; i++) {
    if (Number.isNaN(semis[i])) continue;
    const recent: number[] = [];
    const from = Math.max(a, i - 20);
    for (let j = from; j < i; j++) if (!Number.isNaN(semis[j]) && (j >= a + skip || i - a <= skip + 2)) recent.push(semis[j]);
    if (recent.length < 2) continue;
    const centre = median(recent);
    if (Math.abs(semis[i] - centre) <= jump) continue;
    const ahead: number[] = [];
    for (let j = i; j < Math.min(hi + 1, i + hold); j++) if (!Number.isNaN(semis[j])) ahead.push(semis[j]);
    if (ahead.length < Math.min(hold, hi + 1 - i) * 0.75 || ahead.length < 3) continue;
    const m = median(ahead);
    if (Math.abs(m - centre) <= jump || ahead.some((p) => Math.abs(p - m) > 0.6)) continue;
    out.push({ index: i, kind: "pitch", depth: 0 });
    a = i;
    i += hold - 1;
  }
  return out;
}

/** Split a take's pitch frames into note candidates (seconds, continuous pitch, flags). */
export function segmentNotes(frames: readonly PitchFrame[], options: SegmentOptions = {}): NoteCandidate[] {
  const o = { ...SEGMENT_DEFAULTS, ...options };
  const n = frames.length;
  if (n < 3) return [];
  const hop = frames[1].t - frames[0].t;
  const inFrames = (ms: number) => Math.max(1, Math.round(ms / 1000 / hop));
  const gate = Math.max(1e-3, o.gateRel * percentile(frames.map((f) => f.rms), 0.95));
  const semis = new Float64Array(n).fill(NaN);
  frames.forEach((f, i) => {
    if (f.hz !== null) semis[i] = hzToSemitones(f.hz);
  });
  const state = markVoicing(frames, semis, gate, o, inFrames(o.bridgeMs));
  for (let i = 0; i < n; i++) if (state[i] !== VOICED) semis[i] = NaN; // holes and rejects carry no pitch
  const runs = runsOf(state);
  const octaveFlagged = new Uint8Array(n);
  for (const run of runs) fixOctaves(semis, run, inFrames(o.octaveRunMs), octaveFlagged);
  // Energy in dB, lightly smoothed over three frames.
  const db = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const e = (frames[Math.max(0, i - 1)].rms + frames[i].rms + frames[Math.min(n - 1, i + 1)].rms) / 3;
    db[i] = 20 * Math.log10(Math.max(e, 1e-6));
  }
  const skip = inFrames(o.scoopSkipMs);
  const hold = inFrames(o.jumpHoldMs);
  const minFrames = inFrames(o.minNoteMs);
  let notes: NoteCandidate[] = [];
  for (const run of runs) {
    const cuts: Boundary[] = [{ index: run.lo, kind: "onset", depth: 0 }];
    const energy = energyBoundaries(db, run, inFrames(o.dipWindowMs), o.dipDb, Math.max(2, minFrames >> 1));
    const marks = [run.lo, ...energy.map((b) => b.index), run.hi + 1];
    for (let s = 0; s + 1 < marks.length; s++) {
      if (s > 0) cuts.push(energy[s - 1]);
      for (const p of pitchBoundaries(semis, marks[s], marks[s + 1] - 1, o.jumpSemitones, hold, skip)) cuts.push(p);
    }
    cuts.sort((x, y) => x.index - y.index);
    for (let c = 0; c < cuts.length; c++) {
      const a = cuts[c].index;
      const b = c + 1 < cuts.length ? cuts[c + 1].index - 1 : run.hi;
      const note = buildNote(frames, semis, octaveFlagged, cuts[c], a, b, run, hop, skip, gate);
      if (note) notes.push(note);
    }
  }
  notes = absorbShort(notes, o.minNoteMs / 1000, hop);
  flagNotes(notes, o);
  return notes;
}

function buildNote(frames: readonly PitchFrame[], semis: Float64Array, octave: Uint8Array, cut: Boundary, a: number, b: number, run: Run, hop: number, skip: number, gate: number): NoteCandidate | null {
  const pitched: number[] = [];
  let clarity = 0;
  let level = 0;
  let octaves = 0;
  for (let i = a; i <= b; i++) {
    level = Math.max(level, frames[i].rms);
    if (Number.isNaN(semis[i])) continue;
    pitched.push(semis[i]);
    clarity += frames[i].clarity;
    octaves += octave[i];
  }
  if (pitched.length === 0) return null;
  const settled = pitched.slice(Math.min(skip, Math.floor(pitched.length / 3)));
  const centre = median(settled);
  const spread = Math.sqrt(settled.reduce((s, p) => s + (p - centre) ** 2, 0) / settled.length) * 100;
  let start = frames[a].t;
  if (a === run.lo) {
    // The first voiced frame trails the true onset: walk back while the level is still substantial.
    let peak = 0;
    for (let i = a; i <= Math.min(b, a + 10); i++) peak = Math.max(peak, frames[i].rms);
    let j = a;
    while (j > 0 && a - j < 6 && frames[j - 1].rms >= Math.max(gate, 0.3 * peak)) j--;
    start = frames[j].t;
  }
  const end = b === run.hi ? frames[b].t + hop / 2 : frames[b + 1].t;
  const flags: string[] = [];
  if (octaves > pitched.length * 0.3) flags.push(FLAG_OCTAVE);
  return { start, end, semitones: centre, clarity: clarity / pitched.length, level, spreadCents: spread, attack: cut.kind, attackDepthDb: cut.depth, flags };
}

/** Fragments shorter than the minimum join a contiguous neighbour of similar pitch, or vanish. */
function absorbShort(notes: NoteCandidate[], minSec: number, hop: number): NoteCandidate[] {
  const list = [...notes];
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < list.length; i++) {
      const note = list[i];
      if (note.end - note.start >= minSec) continue;
      const prev = list[i - 1];
      const next = list[i + 1];
      const near = (other: NoteCandidate | undefined, touching: number) => (other && touching <= hop * 1.5 && Math.abs(other.semitones - note.semitones) < 1.5 ? other : undefined);
      const before = near(prev, prev ? note.start - prev.end : Infinity);
      const after = near(next, next ? next.start - note.end : Infinity);
      if (before && (!after || Math.abs(before.semitones - note.semitones) <= Math.abs(after.semitones - note.semitones))) before.end = note.end;
      else if (after) after.start = note.start;
      list.splice(i, 1);
      changed = true;
      break;
    }
  }
  return list;
}

/** Human-readable doubts: what the UI shows as "pitch unclear", "possible extra syllable", "octave?". */
function flagNotes(notes: NoteCandidate[], o: Required<SegmentOptions>): void {
  const centre = median(notes.map((n) => n.semitones));
  notes.forEach((note, i) => {
    const length = note.end - note.start;
    if (note.clarity < 0.85 || note.spreadCents > 60) note.flags.push(FLAG_PITCH_UNCLEAR);
    const prev = notes[i - 1];
    const sameAsNeighbour = [prev, notes[i + 1]].some((m) => m && Math.abs(m.semitones - note.semitones) < 0.7);
    if (note.attack === "energy" && (note.attackDepthDb < o.dipDb + 3 || (length < 0.09 && sameAsNeighbour))) note.flags.push(FLAG_EXTRA_SYLLABLE);
    if (!note.flags.includes(FLAG_OCTAVE) && Math.abs(note.semitones - centre) > 14) note.flags.push(FLAG_OCTAVE);
  });
}
