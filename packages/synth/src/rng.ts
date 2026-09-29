// Seeded randomness. Everything random in a song (humanise, random arp, dither) draws from a
// stream forked off the song seed by a stable key, so a render is the same every time and
// editing one channel does not reshuffle the others.

/** FNV-1a: a string to a 32-bit seed. */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: fast, 32-bit state, good enough for audio and music decisions. Returns [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An independent stream for `key` (e.g. "channel:bass/humanise"). */
export function fork(seed: number, key: string): () => number {
  return rng(hashSeed(`${seed >>> 0}:${key}`));
}
