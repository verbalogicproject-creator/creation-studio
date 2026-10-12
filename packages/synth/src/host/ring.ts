import { VOICE } from "../engine/voice.ts";
// The shared memory between the render Worker, the audio-thread player and the UI. Plain
// SharedArrayBuffers, so each side reads and writes without messages.
//
// Frames are counted with 64-bit integers (an Int32 wraps after 12.4 h at 48 kHz).
// A seek or rebuild starts a new EPOCH: the Worker writes the new epoch's first frame, the
// player drops whatever it had buffered from the old one and fades in.

export const RING = {
  // BigInt64 slots
  WRITTEN: 0, // frames written into the ring (render cursor, in ring frames)
  READ: 1, // frames the player has taken (audible cursor)
  EPOCH_START: 2, // ring frame where the current epoch's audio begins
  SONG_FRAME: 3, // song frame that EPOCH_START corresponds to
} as const;

export const FLAG = {
  // Int32 slots
  EPOCH: 0, // bumped by the Worker when it starts a new epoch
  PLAYING: 1, // 1 = the player consumes, 0 = paused (the Worker still pre-renders)
  STATE: 2, // player state: 0 idle, 1 priming, 2 playing, 3 rebuffering
  UNDERRUNS: 3, // dropouts: times the player ran dry in the middle of playing and had to rebuffer
  AHEAD_FRAMES: 4, // how far ahead the UI asks the Worker to render (short while a control is touched)
  HEARTBEAT: 5, // incremented by the Worker after every chunk
  PANIC: 6, // bumped by the UI: the player cuts to silence at once
  PLAYER_EPOCH: 7, // the epoch the player is currently playing
  PRIME_FRAMES: 8, // how much must be buffered before (re)starting; the Worker keeps it at half the floor
  FLOOR_FRAMES: 9, // written by the Worker: the adaptive ahead floor (rises after underruns, see ahead.ts)
  EFFECTIVE_FRAMES: 10, // written by the Worker: the target in use, max(AHEAD_FRAMES, FLOOR_FRAMES), within the ring
  LIVE_STATE: 11, // written by the player: 0 no live engine, 1 armed (live.ts)
  LIVE_OVERRUNS: 12, // written by the player: quanta in which the live engine was too slow or late
  LIVE_DISARMS: 13, // written by the player: times the guard disarmed the live engine by itself
  LIVE_QUANTA: 14, // written by the player: quanta rendered by the live engine
  RENDER_LOAD_PPM: 17, // Worker: short smoothed render load, millionths
  UNDERRUN_LOAD_PPM: 18, // player: render load when the latest underrun occurred
  UNDERRUN_FRAMES: 16, // player: ring depth when the latest underrun occurred
  MONITOR: 15, // written by the Worker: 1 while an armed track plays through the song's own graph (shared monitoring, render-ahead.ts `monitor`)
} as const;

/** Entries in the live note queue, 4 Int32 each, after a 2-Int32 header (head, tail). */
export const LIVE_QUEUE_ENTRIES = 256;
const LIVE_QUEUE_BYTES = (2 + 4 * LIVE_QUEUE_ENTRIES) * 4;

export type Shared = {
  data: SharedArrayBuffer; // Float32 [L × cap | R × cap]
  counters: SharedArrayBuffer; // BigInt64 × 4
  flags: SharedArrayBuffer; // Int32 × 19
  /** Parameter block: Float32 values and an Int32 "changed" sequence per slot (improvement C). */
  params: SharedArrayBuffer;
  paramSeq: SharedArrayBuffer;
  /** Post-buffer master gain (linear), applied by the player so volume moves are instant. */
  master: SharedArrayBuffer; // Float32 × 1
  /** Meter rows (see METER): Float32 [ROWS × COLS] values and BigInt64 [ROWS] ring-frame stamps. */
  meters: SharedArrayBuffer;
  meterStamps: SharedArrayBuffer;
  /** The live note queue (host/live.ts): Int32 [head, tail, entries...], written by the UI, read by the player. */
  live: SharedArrayBuffer;
  /** The analysis feed (T22): spectrum rows per slot (see SPEC_ROWS) and their ring-frame stamps. */
  spectra: SharedArrayBuffer;
  spectrumStamps: SharedArrayBuffer;
  voiceRows: SharedArrayBuffer;
  voiceStamps: SharedArrayBuffer;
  cap: number;
  paramSlots: number;
};

/** The analysis feed's shared block: SLOTS watched units, ROWS spectra each (one per 1024-frame hop: 64 rows hold 1.4 s), BANDS bands per spectrum. */
export const SPEC_ROWS = { SLOTS: 8, ROWS: 64, BANDS: 128 } as const;

export function createShared(cap: number, paramSlots = 256): Shared {
  if (cap & (cap - 1)) throw new Error("Ring capacity must be a power of two.");
  const s: Shared = {
    data: new SharedArrayBuffer(cap * 2 * 4),
    counters: new SharedArrayBuffer(4 * 8),
    flags: new SharedArrayBuffer(19 * 4),
    params: new SharedArrayBuffer(paramSlots * 4),
    paramSeq: new SharedArrayBuffer(paramSlots * 4),
    master: new SharedArrayBuffer(4),
    meters: new SharedArrayBuffer(METER.ROWS * METER.COLS * 4),
    meterStamps: new SharedArrayBuffer(METER.ROWS * 8),
    live: new SharedArrayBuffer(LIVE_QUEUE_BYTES),
    spectra: new SharedArrayBuffer(SPEC_ROWS.SLOTS * SPEC_ROWS.ROWS * SPEC_ROWS.BANDS * 4),
    spectrumStamps: new SharedArrayBuffer(SPEC_ROWS.SLOTS * SPEC_ROWS.ROWS * 8),
    voiceRows: new SharedArrayBuffer(VOICE.SLOTS * VOICE.ROWS * VOICE.COLS * 8),
    voiceStamps: new SharedArrayBuffer(VOICE.SLOTS * VOICE.ROWS * 8),
    cap,
    paramSlots,
  };
  new Float32Array(s.master)[0] = 1;
  new BigInt64Array(s.meterStamps).fill(-1n);
  new BigInt64Array(s.spectrumStamps).fill(-1n);
  new BigInt64Array(s.voiceStamps).fill(-1n);
  return s;
}

export type Views = {
  data: Float32Array;
  counters: BigInt64Array;
  flags: Int32Array;
  params: Float32Array;
  paramSeq: Int32Array;
  master: Float32Array;
  meterVals: Float32Array;
  meterStamps: BigInt64Array;
  live: Int32Array;
  spectra: Float32Array;
  spectrumStamps: BigInt64Array;
  voiceRows: Float64Array;
  voiceStamps: BigInt64Array;
  cap: number;
};

export function views(s: Shared): Views {
  return {
    data: new Float32Array(s.data),
    counters: new BigInt64Array(s.counters),
    flags: new Int32Array(s.flags),
    params: new Float32Array(s.params),
    paramSeq: new Int32Array(s.paramSeq),
    master: new Float32Array(s.master),
    meterVals: new Float32Array(s.meters),
    meterStamps: new BigInt64Array(s.meterStamps),
    live: new Int32Array(s.live),
    spectra: new Float32Array(s.spectra),
    spectrumStamps: new BigInt64Array(s.spectrumStamps),
    voiceRows: new Float64Array(s.voiceRows),
    voiceStamps: new BigInt64Array(s.voiceStamps),
    cap: s.cap,
  };
}

export const load = (v: Views, slot: number) => Number(Atomics.load(v.counters, slot));
export const store = (v: Views, slot: number, value: number) => Atomics.store(v.counters, slot, BigInt(value));

/** UI side: set a parameter slot (the Worker picks it up at its next chunk). */
export function writeParam(v: Views, slot: number, value: number) {
  v.params[slot] = value;
  Atomics.add(v.paramSeq, slot, 1);
}

// ---------- meters ----------
// Values the Worker measures while rendering (a module's gain-reduction bargraph, the peak of each
// strip) for the page to draw. The page hears audio later than it is rendered (the ring holds up to
// about a second), so a value written at render time is early by the buffered amount. Every rendered
// chunk therefore writes one ROW of values stamped with the ring frame the chunk starts at, and the
// reader picks the newest row whose stamp is not after the frame the listener hears now. The last
// ROWS chunks are kept (256 chunks of 512 frames is 2.7 s, more than the ring can hold).
// Columns: 0..WATCH-1 are values the page asked for (`watch`), then two columns (left, right peak) for
// each of the first STRIPS strips in program order, see `RenderAhead.keys.meters`.
export const METER = { ROWS: 256, WATCH: 32, STRIPS: 48, COLS: 32 + 2 * 48 } as const;

/** The newest value of column `col` stamped at or before ring frame `atFrame`; NaN when there is none (or no value could be measured). */
export function readMeter(v: Views, col: number, atFrame: number): number {
  let best = -1, bestStamp = -1;
  for (let r = 0; r < METER.ROWS; r++) {
    const s = Number(Atomics.load(v.meterStamps, r));
    if (s >= 0 && s <= atFrame && s > bestStamp) { best = r; bestStamp = s; }
  }
  return best < 0 ? NaN : v.meterVals[best * METER.COLS + col]!;
}

// ---------- the analysis feed (T22) ----------

/**
 * The newest spectrum of `slot` stamped at or before ring frame `atFrame` (the frame the listener hears), copied into `out` (SPEC_ROWS.BANDS
 * dB values); false when there is none yet. A row is stamped -1 while the Worker writes it, so a reader never takes a half-written row.
 */
export function readSpectrum(v: Views, slot: number, atFrame: number, out: Float32Array): boolean {
  let best = -1, bestStamp = -1;
  for (let r = 0; r < SPEC_ROWS.ROWS; r++) {
    const s = Number(Atomics.load(v.spectrumStamps, slot * SPEC_ROWS.ROWS + r));
    if (s >= 0 && s <= atFrame && s > bestStamp) { best = r; bestStamp = s; }
  }
  if (best < 0) return false;
  const base = (slot * SPEC_ROWS.ROWS + best) * SPEC_ROWS.BANDS;
  out.set(v.spectra.subarray(base, base + SPEC_ROWS.BANDS));
  return Number(Atomics.load(v.spectrumStamps, slot * SPEC_ROWS.ROWS + best)) === bestStamp; // not overwritten while copying
}

/** Read a complete audible voice row. Never return a previous epoch or a future row. */
export function readVoiceRow(v: Views, slot: number, atFrame: number, out: Float64Array): boolean {
  const epoch = load(v, RING.EPOCH_START), generation = Atomics.load(v.flags, FLAG.EPOCH);
  let best = -1, stamp = -1;
  for (let r = 0; r < VOICE.ROWS; r++) {
    const s = Number(Atomics.load(v.voiceStamps, slot * VOICE.ROWS + r));
    if (s >= epoch && s <= atFrame && s > stamp) { best = r; stamp = s; }
  }
  if (best < 0) return false;
  const index = slot * VOICE.ROWS + best, base = index * VOICE.COLS;
  for (let i = 0; i < VOICE.COLS; i++) out[i] = v.voiceRows[base + i]!;
  return Number(Atomics.load(v.voiceStamps, index)) === stamp && Atomics.load(v.flags, FLAG.EPOCH) === generation && load(v, RING.EPOCH_START) === epoch;
}
