// The audio-thread side of render-ahead: pure copying and bookkeeping, no DSP, so it stays
// tiny and can never miss the audio deadline because of synthesis work.
import { FLAG, RING, load, store, type Views } from "./ring.ts";

export type PlayerState = { fade: number; lastPanic: number };
const FADE = 128;

/**
 * One audio quantum on the player side. Pure copying and bookkeeping: take `n` frames from the
 * ring when enough is buffered, otherwise leave silence and wait (rebuffer). Fades in after a
 * start, seek or dropout; applies the master gain after the buffer, so volume moves are instant.
 */
export function playerQuantum(v: Views, out: Float32Array[], n: number, st: PlayerState) {
  const cap = v.cap, flags = v.flags;
  out[0]!.fill(0, 0, n);
  out[1]?.fill(0, 0, n);
  const panic = Atomics.load(flags, FLAG.PANIC);
  if (panic !== st.lastPanic) {
    st.lastPanic = panic;
    store(v, RING.READ, load(v, RING.WRITTEN));
    Atomics.store(flags, FLAG.STATE, 0);
    return;
  }
  const epoch = Atomics.load(flags, FLAG.EPOCH);
  if (epoch !== Atomics.load(flags, FLAG.PLAYER_EPOCH)) {
    // A seek: skip whatever was buffered before the new epoch began.
    Atomics.store(flags, FLAG.PLAYER_EPOCH, epoch);
    store(v, RING.READ, Math.max(load(v, RING.READ), load(v, RING.EPOCH_START)));
    Atomics.store(flags, FLAG.STATE, 1);
    st.fade = 0;
  }
  if (!Atomics.load(flags, FLAG.PLAYING)) { Atomics.store(flags, FLAG.STATE, 0); return; }
  const read = load(v, RING.READ), avail = load(v, RING.WRITTEN) - read;
  const state = Atomics.load(flags, FLAG.STATE);
  const prime = Atomics.load(flags, FLAG.PRIME_FRAMES) || n * 4;
  if (state !== 2) {
    // Idle, priming or rebuffering: start only with a real cushion, never on the last few frames.
    // After a dropout the same cushion applies: the Worker just fell behind, so restarting on a
    // thin buffer would run dry again at once. The Worker keeps `prime` at half its ahead floor.
    if (avail < prime) {
      if (state === 0) Atomics.store(flags, FLAG.STATE, 1);
      return;
    }
    Atomics.store(flags, FLAG.STATE, 2);
    st.fade = 0;
  }
  if (avail < n) {
    Atomics.store(flags, FLAG.UNDERRUN_FRAMES, Math.max(0, avail));
    Atomics.store(flags, FLAG.UNDERRUN_LOAD_PPM, Atomics.load(flags, FLAG.RENDER_LOAD_PPM));
    Atomics.add(flags, FLAG.UNDERRUNS, 1);
    Atomics.store(flags, FLAG.STATE, 3);
    return;
  }
  const at = read & (cap - 1), first = Math.min(n, cap - at), g = v.master[0]!;
  for (let c = 0; c < 2; c++) {
    const o = out[c] ?? out[0]!, base = c * cap;
    o.set(v.data.subarray(base + at, base + at + first));
    if (first < n) o.set(v.data.subarray(base, base + n - first), first);
  }
  const L = out[0]!, R = out[1];
  for (let i = 0; i < n; i++) {
    const f = st.fade < FADE ? ++st.fade / FADE : 1;
    L[i] = L[i]! * g * f;
    if (R) R[i] = R[i]! * g * f;
  }
  store(v, RING.READ, read + n);
}

/** The song frame the listener hears now (before output latency). */
export function audibleFrame(v: Views): number {
  return load(v, RING.SONG_FRAME) + Math.max(0, load(v, RING.READ) - load(v, RING.EPOCH_START));
}
