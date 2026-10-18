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
// Stretch has two modes. "Rate", the tape mode: a pattern with `stretch.sourceBpm` plays at songBpm / sourceBpm times the
// speed, times 2^(semitones/12); the pitch moves with it. "Stretch" (INV-008): the event carries `stretch: { semitones }` and
// `rate` is the tempo ratio alone; the voice then reads its source through the Signalsmith Stretch library (stretch.ts), which
// follows the tempo and keeps the pitch (shifted by `semitones`). The library works in 128-frame blocks on its own clock (the
// absolute engine frame); the voice starts it one latency early, so the audio lands on the frame the tape voice would have
// had it, and the work happens where the engine renders, in the render-ahead Worker, never on the audio thread.
//
// Reading. 4-point Hermite on the decoded samples (mono is played on both sides), resampled to the engine rate. With
// `loop` the source wraps inside srcIn..srcOut, the neighbours too, so a periodic source has no step at the seam.
// Edges. A region fades in and out over 5 ms, unless it abuts another region of the same looping pattern (then the seam
// is left alone). A region entered in the middle fades in once. Regions that overlap on a channel sum. Each asset is decoded
// once and shared (`Program.samples`), however many regions and channels play it.
import { hermite, type SampleData } from "./sampler.ts";
import { channelsAt, giveStretcher, STRETCH_BLOCK, takeStretcher, stretchCapacityReached, Stretcher } from "./stretch.ts";

/** The click guard at every new/cut edge; clip fades may be longer but never shorter. */
export const EDGE_FADE_MS = 5;
const CURVE_TABLE_SIZE = 4096;
export type FadeCurve = "lin" | "eq" | "exp";

/**
 * The player runs on the render thread, but still handles enough voices that curve math belongs in
 * tables. `eq` is the equal-power rise and `exp` is a squared rise; fade-outs read either table
 * backwards. The interpolation is deterministic at every block size and has no per-sample pow/sin.
 */
const CURVE_TABLES: Record<FadeCurve, Float32Array> = {
  lin: Float32Array.from({ length: CURVE_TABLE_SIZE + 1 }, (_, i) => i / CURVE_TABLE_SIZE),
  eq: Float32Array.from({ length: CURVE_TABLE_SIZE + 1 }, (_, i) => Math.sin((i * Math.PI) / (2 * CURVE_TABLE_SIZE))),
  exp: Float32Array.from({ length: CURVE_TABLE_SIZE + 1 }, (_, i) => {
    const x = i / CURVE_TABLE_SIZE;
    return x * x;
  }),
};

const curveAt = (curve: FadeCurve, position: number) => {
  const x = Math.max(0, Math.min(1, position)) * CURVE_TABLE_SIZE;
  const i = Math.floor(x), f = x - i, table = CURVE_TABLES[curve];
  return table[i]! + (table[Math.min(CURVE_TABLE_SIZE, i + 1)]! - table[i]!) * f;
};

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
  /** Constant clip gain (linear); absent is unity to keep old songs sample-identical. */
  gain?: number;
  /** The block-relative envelope. An audio pattern may form several regions, but has one fade. */
  fade?: { inFrames: number; outFrames: number; inCurve: FadeCurve; outCurve: FadeCurve };
  /** Absolute song-time edges of the placement that owns `fade`, never the current repeated region. */
  blockStartFrame?: number;
  blockEndFrame?: number;
  /** Pitch-keeping stretch (INV-008): `rate` is then the tempo ratio only, and the pitch moves by `semitones` alone. */
  stretch?: { semitones: number };
};

/** Optional owner of entry/region gain, evaluated on the absolute output clock before summing.
 * null ends the voice and returns its stretcher. stop() still applies its existing cut.
 * Without this hook the ordinary audio-channel arithmetic is unchanged.
 */
export type AudioGain = (play: AudioPlay, frame: number) => number | null;

/** `cut`: the engine frame from which the voice fades out over FADE_MS (its placement was moved, resized, muted or deleted). */
type Voice = { p: AudioPlay; data: SampleData; from: number; fadeIn: boolean; lo: number; hi: number; ratio: number; done: boolean; cut?: number; fallback?: StretchFallback; requested?: AudioPlay; st?: StretchVoice };

/** The state of a voice read through the stretcher: its frames are in blocks of STRETCH_BLOCK from `base`; `block` is the one in `l`, `r`. */
type StretchVoice = { s: Stretcher; base: number; block: number; l: Float32Array; r: Float32Array; lo: number; hi: number };

const samePlay = (a: AudioPlay, b: AudioPlay) =>
  a.id === b.id && a.asset === b.asset && a.startFrame === b.startFrame && a.endFrame === b.endFrame && a.src0 === b.src0 && a.rate === b.rate &&
  a.srcIn === b.srcIn && a.srcOut === b.srcOut && a.loop === b.loop && a.fadeIn === b.fadeIn && a.fadeOut === b.fadeOut && a.gain === b.gain &&
  a.fade?.inFrames === b.fade?.inFrames && a.fade?.outFrames === b.fade?.outFrames && a.fade?.inCurve === b.fade?.inCurve && a.fade?.outCurve === b.fade?.outCurve &&
  a.blockStartFrame === b.blockStartFrame && a.blockEndFrame === b.blockEndFrame && a.stretch?.semitones === b.stretch?.semitones;

/** A gain drag changes only the multiplier; source phase and fade state stay where they are. */
const samePlayExceptGain = (a: AudioPlay, b: AudioPlay) =>
  a.id === b.id && a.asset === b.asset && a.startFrame === b.startFrame && a.endFrame === b.endFrame && a.src0 === b.src0 && a.rate === b.rate &&
  a.srcIn === b.srcIn && a.srcOut === b.srcOut && a.loop === b.loop && a.fadeIn === b.fadeIn && a.fadeOut === b.fadeOut &&
  a.fade?.inFrames === b.fade?.inFrames && a.fade?.outFrames === b.fade?.outFrames && a.fade?.inCurve === b.fade?.inCurve && a.fade?.outCurve === b.fade?.outCurve &&
  a.blockStartFrame === b.blockStartFrame && a.blockEndFrame === b.blockEndFrame && a.stretch?.semitones === b.stretch?.semitones;

const mod = (x: number, m: number) => ((x % m) + m) % m;
/** Loop source for the stretcher: the slice with `pad` frames of its own tail before it and of its own head after it, so the library's window never sees the seam. */
function loopBuffer(ch: Float32Array, lo: number, hi: number, pad: number): Float32Array {
  const span = hi - lo, out = new Float32Array(span + 2 * pad);
  for (let j = 0; j < out.length; j++) out[j] = ch[lo + mod(j - pad, span)]!;
  return out;
}

export type StretchFallback = { id: string; blockId: string; reason: "capacity" | "unavailable" };
export type StretchFallbackStats = { count: number; latest: (StretchFallback & { patternId?: string })[] };

export class AudioPlayer {
  private voices: Voice[] = [];
  private fade: number;

  constructor(private samples: Record<string, SampleData> | undefined, readonly sampleRate: number, private options: { offline?: boolean } = {}) {
    this.fade = Math.max(1, Math.round((EDGE_FADE_MS / 1000) * sampleRate));
  }

  /** Current tape substitutions, cleared with the voices (never a cumulative warning). */
  get stretchFallbacks(): StretchFallback[] { return this.voices.flatMap((v) => v.fallback ? [v.fallback] : []); }

  get activeVoices(): number { return this.voices.length; }

  /** Start a placement at engine frame `frame`. Ignored when it is already playing, is over, or its asset is not loaded. */
  play(p: AudioPlay, frame: number): void {
    if (frame >= p.endFrame || this.voices.some((v) => v.cut === undefined && v.p.id === p.id)) return;
    const data = this.samples?.[p.asset];
    if (!data || data.channels.length === 0) return;
    const len = data.channels[0]!.length, dr = data.rate;
    const lo = Math.min(len, p.srcIn * dr), hi = Math.min(len, p.srcOut === undefined ? len : p.srcOut * dr);
    if (hi - lo < 1) return;
    const from = Math.max(frame, p.startFrame), fadeIn = p.fadeIn || frame > p.startFrame;
    const requested = p;
    let fallback: StretchFallback | undefined;
    if (p.stretch) {
      const st = this.startStretch(p, data, from);
      if (st) { this.voices.push({ p, data, from, fadeIn, lo, hi, ratio: (p.rate * dr) / this.sampleRate, done: false, st }); return; }
      const reason = !this.options.offline && stretchCapacityReached() ? "capacity" : "unavailable";
      const blockId = p.id.split("@")[0]!;
      if (this.options.offline) throw new Error(`Cannot stretch block "${blockId}" (${p.id}): stretch library unavailable${Stretcher.reason ? `: ${Stretcher.reason}` : "."}`);
      fallback = { id: p.id, blockId, reason };
      // No stretcher (the library cannot run here, or too many voices stretch): play as tape, the pitch following the speed.
      p = { ...p, rate: p.rate * 2 ** (p.stretch.semitones / 12) };
      delete p.stretch;
    }
    this.voices.push({ p, data, from, fadeIn, lo, hi, ratio: (p.rate * dr) / this.sampleRate, done: false, fallback, requested });
  }

  /** Hand a stretched voice its stretcher, started one library latency before `from` so its output is settled when the voice is heard. */
  private startStretch(p: AudioPlay, data: SampleData, from: number): StretchVoice | undefined {
    const sr = this.sampleRate, s = takeStretcher(sr, this.options.offline);
    if (!s) return undefined;
    const ch = channelsAt(data, sr), len = ch[0]!.length;
    const lo = Math.min(len, Math.round(p.srcIn * sr)), hi = Math.min(len, p.srcOut === undefined ? len : Math.round(p.srcOut * sr));
    if (hi - lo < 1) { giveStretcher(s); return undefined; }
    const base = from - Math.ceil(s.latencyFrames / STRETCH_BLOCK) * STRETCH_BLOCK;
    const pos = p.src0 * sr + (base - p.startFrame) * p.rate - lo; // input frames into the slice at `base`
    const c0 = ch[0]!, c1 = ch[1] ?? c0;
    if (p.loop) {
      const span = hi - lo, pad = s.latencyFrames * 2 + 1024;
      const l = loopBuffer(c0, lo, hi, pad), r = c1 === c0 ? l : loopBuffer(c1, lo, hi, pad);
      s.start(l, r, base / sr, (pad + mod(pos, span)) / sr, p.rate, p.stretch!.semitones, { start: pad / sr, end: (pad + span) / sr });
    } else {
      s.start(c0.subarray(lo, hi), c1.subarray(lo, hi), base / sr, pos / sr, p.rate, p.stretch!.semitones);
    }
    return { s, base, block: -1, l: new Float32Array(0), r: new Float32Array(0), lo, hi };
  }

  private release(v: Voice): void {
    if (v.st) { giveStretcher(v.st.s); v.st = undefined; }
  }

  panic(): void { for (const v of this.voices) this.release(v); this.voices.length = 0; }

  /** Stop this placement from `frame`, using the existing 5 ms cut; other voices keep their phase. */
  stop(id: string, frame: number): void {
    for (const v of this.voices) if (v.p.id === id) v.cut = Math.min(v.cut ?? Infinity, frame);
  }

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
      const active = v.requested ?? v.p;
      if (!k) v.cut = frame;
      else if (!samePlay(k, active)) {
        if (samePlayExceptGain(k, active)) {
          v.p = { ...v.p, ...(k.gain === undefined ? {} : { gain: k.gain }) };
          if (k.gain === undefined) delete v.p.gain;
          v.requested = { ...active, ...(k.gain === undefined ? {} : { gain: k.gain }) };
          if (k.gain === undefined) delete v.requested.gain;
        } else v.cut = frame;
      }
    }
    for (const p of keep) this.play(p, frame);
  }

  /** Add engine frames [first, first + (next - pos)) of every voice into the buffers at `oL + k`, `oR + k`, k in [pos, next). */
  render(f32: Float32Array, oL: number, oR: number, pos: number, next: number, first: number, gain?: AudioGain): void {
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
        let yl: number, yr: number;
        if (v.st) {
          const st = v.st;
          if (!p.loop && p.src0 * this.sampleRate + (fr - p.startFrame) * p.rate >= st.hi) { v.done = true; break; }
          const j = Math.floor((fr - st.base) / STRETCH_BLOCK);
          while (st.block < j) { st.block++; [st.l, st.r] = st.s.block((st.base + st.block * STRETCH_BLOCK) / this.sampleRate); }
          const o = fr - st.base - j * STRETCH_BLOCK;
          yl = st.l[o] ?? 0; yr = st.r[o] ?? 0;
        } else {
          let idx = p.src0 * data.rate + (fr - p.startFrame) * ratio;
          if (idx >= hi) {
            if (!p.loop) { v.done = true; break; }
            idx = lo + ((idx - lo) % span);
          }
          const i = Math.floor(idx), f = idx - i, i0 = at(i - 1), i1 = at(i), i2 = at(i + 1), i3 = at(i + 2);
          yl = hermite(ch0[i0]!, ch0[i1]!, ch0[i2]!, ch0[i3]!, f);
          yr = stereo ? hermite(ch1[i0]!, ch1[i1]!, ch1[i2]!, ch1[i3]!, f) : yl;
        }
        let g = p.gain ?? 1;
        if (gain) {
          const value = gain(p, fr);
          if (value === null) { v.done = true; break; }
          g = Number.isFinite(value) ? value : 0;
        } else {
          // The 5 ms click ramp guards an edge with no musical fade. Where a clip fade already covers the edge (the voice starts
          // at the clip's start, or ends at its end), the fade alone shapes it: both would multiply (Grok, pre-G06 review).
          const fadedIn = (p.fade?.inFrames ?? 0) > 0 && v.from === p.blockStartFrame, fadedOut = (p.fade?.outFrames ?? 0) > 0 && p.endFrame === p.blockEndFrame;
          if (v.fadeIn && !fadedIn) { const d = fr - v.from; if (d < F) g *= (d + 1) / (F + 1); }
          if (p.fadeOut && !fadedOut) { const d = p.endFrame - 1 - fr; if (d < F) g *= (d + 1) / (F + 1); }
        }
        if (p.fade && p.blockStartFrame !== undefined && p.blockEndFrame !== undefined) {
          const f = p.fade;
          if (f.inFrames > 0 && fr < p.blockStartFrame + f.inFrames) g *= curveAt(f.inCurve, (fr - p.blockStartFrame + 1) / (f.inFrames + 1));
          if (f.outFrames > 0 && fr >= p.blockEndFrame - f.outFrames) g *= curveAt(f.outCurve, (p.blockEndFrame - fr) / (f.outFrames + 1));
        }
        if (v.cut !== undefined && fr >= v.cut) { const d = v.cut + F - fr; if (d <= 0) { v.done = true; break; } g *= d / (F + 1); }
        f32[oL + k] += yl * g;
        f32[oR + k] += yr * g;
      }
      if (end >= p.endFrame || (v.cut !== undefined && end >= v.cut + F)) v.done = true;
    }
    for (const v of this.voices) if (v.done) this.release(v);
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
