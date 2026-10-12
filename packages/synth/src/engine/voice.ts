// On-demand voice readback. Fixed rows are reused in the engine and timestamped by
// the host; only the UI creates detached objects. No subscriber means no capture.
import { seqFrame, SEQ_RATES, type PsyfxPattern, type PsyfxSeqClock } from "./psyfxseq.ts";

export const VOICE = { HZ: 30, POINTS: 256, SLOTS: 4, ROWS: 128, COLS: 532,
  KIND: 0, ACTIVE: 1, FRAME: 2, NOTE: 3, POS1: 4, POS2: 5,
  ON: 6, STEPS: 7, RATE: 8, SWING: 9, SEED: 10,
  STEP: 11, PITCH: 12, FILTER: 13, GATE: 14, FX: 15, PROB: 16, PASSED: 17,
  READY1: 18, READY2: 19, DATA: 20 } as const;
export const VOICE_LANES = ["pitch", "filter", "gate", "fx", "prob"] as const;
export type VoiceState =
  | { kind: "wavetable"; active: boolean; songFrame: number; note: number | undefined;
      oscillators: readonly [{ position: number; cycle: Float32Array | undefined }, { position: number; cycle: Float32Array | undefined }] }
  | { kind: "psyfx"; active: boolean; songFrame: number; note: number | undefined; enabled: boolean;
      step: number; lanes: { pitch: number; filter: number; gate: number; fx: number; prob: number }; passed: boolean };
export interface VoiceFeed { read(): VoiceState | undefined; stop(): void }

/** Resample the played oscillator's mono output over one nominal carrier period.
 * FM can be aperiodic or through-zero: a carrier period is the stable time window,
 * not a claim that a modulated signal repeats. Two buffers swap at the seam.
 */
export class VoiceCycle {
  private work = new Float32Array(VOICE.POINTS);
  cycle = new Float32Array(VOICE.POINTS);
  ready = false;
  private phase = 0;
  private bin = 0;
  private previous = 0;
  private started = false;
  reset() { this.ready = false; this.started = false; this.phase = 0; this.bin = 0; }
  push(value: number, frequency: number, sampleRate: number) {
    if (!this.started) { this.started = true; this.previous = value; this.work[0] = value; this.bin = 1; return; }
    const end = this.phase + frequency / sampleRate * VOICE.POINTS;
    while (this.bin < VOICE.POINTS && this.bin <= end) {
      const mix = (this.bin - this.phase) / (end - this.phase);
      this.work[this.bin++] = this.previous + mix * (value - this.previous);
    }
    if (end >= VOICE.POINTS) {
      const swap = this.cycle; this.cycle = this.work; this.work = swap; this.ready = true;
      const mix = (VOICE.POINTS - this.phase) / (end - this.phase);
      this.work[0] = this.previous + mix * (value - this.previous); this.bin = 1;
      const remaining = end - VOICE.POINTS;
      while (this.bin <= remaining) {
        this.work[this.bin] = this.work[0]! + this.bin / remaining * (value - this.work[0]!); this.bin++;
      }
      this.phase = remaining;
    } else this.phase = end;
    this.previous = value;
  }
}

/** Decode only on the UI. Psy FX runs the engine's exact frame function at the
 * audible frame, using timestamped engine timing/lanes (including live writes).
 */
export function decodeVoice(row: Float64Array, audibleSongFrame: number, sampleRate: number, clock: PsyfxSeqClock): VoiceState | undefined {
  const active = row[VOICE.ACTIVE] === 1, note = active ? row[VOICE.NOTE]! : undefined;
  if (row[VOICE.KIND] === 1) {
    const oscillator = (o: number) => ({ position: row[VOICE.POS1 + o]!, cycle: active && row[VOICE.READY1 + o] ? Float32Array.from(row.subarray(VOICE.DATA + o * VOICE.POINTS, VOICE.DATA + (o + 1) * VOICE.POINTS)) : undefined });
    return { kind: "wavetable", active, songFrame: row[VOICE.FRAME]!, note,
      oscillators: [oscillator(0), oscillator(1)] };
  }
  if (row[VOICE.KIND] !== 2) return undefined;
  const lanes = Object.fromEntries(VOICE_LANES.map((lane, i) => [lane, Array.from(row.subarray(VOICE.DATA + i * 64, VOICE.DATA + (i + 1) * 64))])) as PsyfxPattern["lanes"];
  const pattern = { steps: row[VOICE.STEPS]!, rate: SEQ_RATES[row[VOICE.RATE]!]!, swing: row[VOICE.SWING]!, lanes };
  const { value } = seqFrame(pattern, audibleSongFrame, sampleRate, clock, row[VOICE.SEED]!);
  return { kind: "psyfx", active, songFrame: audibleSongFrame, note, enabled: row[VOICE.ON] === 1, step: value.step,
    lanes: { pitch: value.pitch, filter: value.filter, gate: value.gate, fx: value.fx, prob: value.prob }, passed: value.passed };
}
