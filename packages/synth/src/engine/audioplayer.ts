// The audio player: a native unit of the engine core for an audio channel. Audio patterns (a Lyria take, an upload) are
// placed on the playlist as blocks; `songEvents` turns each region that covers a window into one `audio` event (asset,
// where the region starts in engine frames, where it ends, where in the source it begins, the rate, the loop, the fades),
// and this unit plays them.
//
// Time. Every position is computed from the ABSOLUTE engine frame of the output frame, never accumulated:
// `source = src0 + (frame - startFrame) * rate / sampleRate` seconds. So the output is the same for any chunk size, a
// region that is entered in the middle (a seek, a loop wrap, a sample that arrived late) starts at the right place, and
// nothing drifts. The playback rate is constant within a region (the tempo at its start).
//
// Stretch, first version ("rate", the tape mode): a pattern with `stretch.sourceBpm` plays at songBpm / sourceBpm times
// the speed, times 2^(semitones/12); the pitch moves with it. Time-stretch that keeps the pitch is a later task.
//
// Reading. 4-point Hermite on the decoded samples (mono is played on both sides), resampled to the engine rate. With
// `loop` the source wraps inside srcIn..srcOut, the neighbours too, so a periodic source has no step at the seam.
// Edges. A region fades in and out over 5 ms, unless it abuts another region of the same looping pattern (then the seam
// is left alone). A region entered in the middle fades in once. Regions that overlap on a channel sum. Each asset is decoded
// once and shared (`Program.samples`), however many regions and channels play it.
import { hermite, type SampleData } from "./sampler.ts";

const FADE_MS = 5;

/** What one `audio` engine event asks the unit to play. */
export type AudioPlay = {
  /** Identity of this placement (region and loop cycle): a second event with the same id while it plays is ignored. */
  id: string;
  asset: string;
  /** Engine frame where the region begins (it may be before the event's frame: a region entered in the middle). */
  startFrame: number;
  /** Engine frame where it ends (exclusive). */
  endFrame: number;
  /** Seconds into the source at `startFrame`. */
  src0: number;
  /** Source seconds per output second (1 = as recorded). */
  rate: number;
  srcIn: number;
  srcOut?: number;
  loop: boolean;
  fadeIn: boolean;
  fadeOut: boolean;
};

/** `cut`: the engine frame from which the voice fades out over FADE_MS (its placement was moved, resized, muted or deleted). */
type Voice = { p: AudioPlay; data: SampleData; from: number; fadeIn: boolean; lo: number; hi: number; ratio: number; done: boolean; cut?: number };

const samePlay = (a: AudioPlay, b: AudioPlay) =>
  a.id === b.id && a.asset === b.asset && a.startFrame === b.startFrame && a.endFrame === b.endFrame && a.src0 === b.src0 && a.rate === b.rate &&
  a.srcIn === b.srcIn && a.srcOut === b.srcOut && a.loop === b.loop && a.fadeIn === b.fadeIn && a.fadeOut === b.fadeOut;

export class AudioPlayer {
  private voices: Voice[] = [];
  private fade: number;

  constructor(private samples: Record<string, SampleData> | undefined, readonly sampleRate: number) {
    this.fade = Math.max(1, Math.round((FADE_MS / 1000) * sampleRate));
  }

  get activeVoices(): number { return this.voices.length; }

  /** Start a placement at engine frame `frame`. Ignored when it is already playing, is over, or its asset is not loaded. */
  play(p: AudioPlay, frame: number): void {
    if (frame >= p.endFrame || this.voices.some((v) => v.cut === undefined && v.p.id === p.id)) return;
    const data = this.samples?.[p.asset];
    if (!data || data.channels.length === 0) return;
    const len = data.channels[0]!.length, dr = data.rate;
    const lo = Math.min(len, p.srcIn * dr), hi = Math.min(len, p.srcOut === undefined ? len : p.srcOut * dr);
    if (hi - lo < 1) return;
    this.voices.push({ p, data, from: Math.max(frame, p.startFrame), fadeIn: p.fadeIn || frame > p.startFrame, lo, hi, ratio: (p.rate * dr) / this.sampleRate, done: false });
  }

  panic(): void { this.voices.length = 0; }

  /**
   * The song changed under the playing voices: `keep` is what the new song places over engine frame `frame` (every placement that
   * covers it). A sounding voice that is not among them, or whose placement differs (moved, resized, other rate or fades), fades
   * out over 5 ms from `frame`; a placement of `keep` without a voice starts now, mid-way, with its fade-in. A voice that matches
   * is left alone, so an edit that does not touch audio changes nothing.
   */
  reconcile(keep: AudioPlay[], frame: number): void {
    for (const v of this.voices) {
      if (v.cut !== undefined) continue;
      const k = keep.find((p) => p.id === v.p.id);
      if (!k || !samePlay(k, v.p)) v.cut = frame;
    }
    for (const p of keep) this.play(p, frame);
  }

  /** Add engine frames [first, first + (next - pos)) of every voice into the buffers at `oL + k`, `oR + k`, k in [pos, next). */
  render(f32: Float32Array, oL: number, oR: number, pos: number, next: number, first: number): void {
    if (this.voices.length === 0) return;
    const F = this.fade, end = first + (next - pos);
    for (const v of this.voices) {
      const { p, data, lo, hi, ratio } = v;
      const ch0 = data.channels[0]!, ch1 = data.channels[1] ?? ch0, stereo = ch1 !== ch0;
      const loI = Math.round(lo), hiI = Math.round(hi), span = hi - lo, spanI = Math.max(1, hiI - loI), last = hiI - 1;
      const at = (j: number) => (p.loop ? (j >= hiI ? loI + ((j - loI) % spanI) : j < loI ? loI + ((((j - loI) % spanI) + spanI) % spanI) : j) : j < 0 ? 0 : j > last ? last : j);
      for (let k = pos; k < next; k++) {
        const fr = first + (k - pos);
        if (fr < v.from) continue;
        if (fr >= p.endFrame) { v.done = true; break; }
        let idx = p.src0 * data.rate + (fr - p.startFrame) * ratio;
        if (idx >= hi) {
          if (!p.loop) { v.done = true; break; }
          idx = lo + ((idx - lo) % span);
        }
        const i = Math.floor(idx), f = idx - i, i0 = at(i - 1), i1 = at(i), i2 = at(i + 1), i3 = at(i + 2);
        let g = 1;
        if (v.fadeIn) { const d = fr - v.from; if (d < F) g *= (d + 1) / (F + 1); }
        if (p.fadeOut) { const d = p.endFrame - 1 - fr; if (d < F) g *= (d + 1) / (F + 1); }
        if (v.cut !== undefined && fr >= v.cut) { const d = v.cut + F - fr; if (d <= 0) { v.done = true; break; } g *= d / (F + 1); }
        const yl = hermite(ch0[i0]!, ch0[i1]!, ch0[i2]!, ch0[i3]!, f);
        f32[oL + k] += yl * g;
        f32[oR + k] += (stereo ? hermite(ch1[i0]!, ch1[i1]!, ch1[i2]!, ch1[i3]!, f) : yl) * g;
      }
      if (end >= p.endFrame || (v.cut !== undefined && end >= v.cut + F)) v.done = true;
    }
    this.voices = this.voices.filter((v) => !v.done);
  }
}

type Loop = { enabled: boolean; start: number; end: number };
/**
 * The stretches of the song a window [from, to) of playback time covers (the scheduler's rule: playback runs on through
 * the loop). `play` is the playback beat where the stretch begins.
 */
export function loopSegments(loop: Loop, from: number, to: number): { from: number; to: number; play: number }[] {
  if (!loop.enabled || !(loop.end > loop.start)) return [{ from, to, play: from }];
  const out: { from: number; to: number; play: number }[] = [];
  if (from < loop.end) out.push({ from, to: Math.min(to, loop.end), play: from });
  const span = loop.end - loop.start;
  for (let c = Math.max(0, Math.floor((from - loop.end) / span)); loop.end + c * span < to; c++) {
    const cycleStart = loop.end + c * span, cycleEnd = loop.end + (c + 1) * span;
    const a = Math.max(from, cycleStart), b = Math.min(to, cycleEnd);
    if (!(b > a)) continue;
    out.push({ from: loop.start + (a - cycleStart), to: b === cycleEnd ? loop.end : loop.start + (b - cycleStart), play: a });
  }
  return out;
}
