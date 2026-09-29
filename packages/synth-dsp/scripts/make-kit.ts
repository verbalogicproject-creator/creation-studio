// Renders the starter drum kit "psy-starter" with plain maths: no samples from anywhere, deterministic (seeded
// noise), 48 kHz mono 16-bit WAV. The sounds are original work: LicenseRef-Creation-Studio-Original.
//   npx tsx packages/synth-dsp/scripts/make-kit.ts        writes apps/web/public/kits/psy-starter/*.wav and kit.json
// Psytrance flavour: a short snappy snare, a layered clap, tight bright hats (metallic squares plus high noise),
// a long crash and a ride, a rim and a noise zap.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeWav } from "../../synth/src/core/wav.ts";

const SR = 48000;
const KIT = "psy-starter";
const OWN = "LicenseRef-Creation-Studio-Original";
const out = join(dirname(fileURLToPath(import.meta.url)), "../../../apps/web/public/kits", KIT);
mkdirSync(out, { recursive: true });

// ---------- tools ----------
/** mulberry32: a small seeded generator, so every render is the same. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const noise = (n: number, seed: number) => { const r = rng(seed); return Float32Array.from({ length: n }, () => r() * 2 - 1); };
const frames = (s: number) => Math.round(s * SR);
/** One-pole low-pass (TPT); the high-pass is the input minus it. Applied `order` times for a steeper slope. */
function lowpass(x: Float32Array, hz: number, order = 1): Float32Array {
  let y = x;
  for (let o = 0; o < order; o++) {
    const g = Math.tan((Math.PI * hz) / SR), k = g / (1 + g);
    let s = 0;
    y = Float32Array.from(y, (v) => { const a = (v - s) * k, b = a + s; s = b + a; return b; });
  }
  return y;
}
const highpass = (x: Float32Array, hz: number, order = 1) => { const lp = lowpass(x, hz, order); return Float32Array.from(x, (v, i) => v - lp[i]!); };
const bandpass = (x: Float32Array, lo: number, hi: number) => lowpass(highpass(x, lo, 2), hi, 2);
/** exp(-t / tau) envelope reaching about -60 dB at `decay` seconds. */
const expEnv = (n: number, decay: number) => Float32Array.from({ length: n }, (_, i) => Math.exp((-6.9 * i) / (decay * SR)));
const mul = (a: Float32Array, b: Float32Array) => Float32Array.from(a, (v, i) => v * (b[i] ?? 0));
const mix = (n: number, ...parts: [Float32Array, number][]) => { const o = new Float32Array(n); for (const [p, g] of parts) for (let i = 0; i < Math.min(n, p.length); i++) o[i]! += p[i]! * g; return o; };
/** A sum of inharmonic square waves: the "metal" of a 909-style hat and cymbal. */
function metal(n: number, base: number[], seedPhase = 0): Float32Array {
  const o = new Float32Array(n);
  base.forEach((f, k) => { const inc = f / SR; let ph = ((seedPhase + k * 0.37) % 1); for (let i = 0; i < n; i++) { o[i]! += ph < 0.5 ? 1 : -1; ph += inc; if (ph >= 1) ph -= 1; } });
  return Float32Array.from(o, (v) => v / base.length);
}
const HAT_FREQS = [3080, 4530, 5490, 7820, 8430, 9460]; // ratios of the classic six-oscillator hat, scaled up for a bright, tight sound
const CYM_FREQS = [2050, 3040, 3696, 5227, 5400, 8000];
/** Finish: 0.4 ms fade-in and 2 ms fade-out so the first and last samples are zero, then peak-normalise to -1 dBFS. */
function finish(x: Float32Array, n: number): Float32Array {
  const y = new Float32Array(n);
  y.set(x.subarray(0, n));
  const f = frames(0.002), a = frames(0.0004);
  for (let i = 0; i < f; i++) y[n - 1 - i]! *= i / f;
  for (let i = 0; i < a; i++) y[i]! *= i / a; // 0.4 ms in: the first sample is zero, so a hit never starts with a step
  let pk = 0;
  for (const v of y) pk = Math.max(pk, Math.abs(v));
  const g = pk > 0 ? 0.891 / pk : 1;
  return y.map((v) => v * g);
}

// ---------- the sounds ----------
type Sound = { name: string; label: string; pad: number; choke: number; how: string; make: () => Float32Array };
const sounds: Sound[] = [
  {
    name: "snare", label: "Snare", pad: 1, choke: 0,
    how: "A sine body sweeping 260 to 170 Hz with a 90 ms decay, plus band-passed noise (1.2 to 9 kHz) with a 110 ms decay and a 2 ms click; short and snappy",
    make() {
      const n = frames(0.26);
      let ph = 0;
      const body = Float32Array.from({ length: n }, (_, i) => { const f = 170 + 90 * Math.exp(-i / (0.018 * SR)); ph += (2 * Math.PI * f) / SR; return Math.sin(ph); });
      const snap = mul(bandpass(noise(n, 11), 1200, 9000), expEnv(n, 0.11));
      const click = mul(noise(n, 12), expEnv(n, 0.004));
      return finish(mix(n, [mul(body, expEnv(n, 0.09)), 0.7], [snap, 0.9], [click, 0.35]), n);
    },
  },
  {
    name: "clap", label: "Clap", pad: 2, choke: 0,
    how: "Noise band-passed at 900 Hz to 3.2 kHz: four bursts 11 ms apart (each 6 ms long) then a 170 ms tail",
    make() {
      const n = frames(0.32), src = bandpass(noise(n, 21), 900, 3200), env = new Float32Array(n);
      for (let b = 0; b < 4; b++) for (let i = 0; i < frames(0.006); i++) env[frames(0.011 * b) + i]! = Math.exp(-i / (0.0025 * SR));
      const tail = expEnv(n, 0.17);
      for (let i = frames(0.044); i < n; i++) env[i]! = Math.max(env[i]!, 0.8 * tail[i - frames(0.044)]!);
      return finish(mul(src, env), n);
    },
  },
  {
    name: "hat-closed", label: "Closed hat", pad: 3, choke: 1,
    how: "Six metallic square waves (3 to 9.5 kHz) plus noise high-passed at 7 kHz, 32 ms decay: a tight, bright tick",
    make() {
      const n = frames(0.12);
      const m = highpass(metal(n, HAT_FREQS), 5000, 2), h = highpass(noise(n, 31), 7000, 2);
      return finish(mul(mix(n, [m, 0.7], [h, 0.6]), expEnv(n, 0.032)), n);
    },
  },
  {
    name: "hat-open", label: "Open hat", pad: 4, choke: 1,
    how: "The same metal and noise as the closed hat with a 230 ms decay that opens up in the first 20 ms; the closed hat chokes it",
    make() {
      const n = frames(0.5);
      const m = highpass(metal(n, HAT_FREQS, 0.2), 5000, 2), h = highpass(noise(n, 32), 7000, 2);
      const env = Float32Array.from(expEnv(n, 0.23), (v, i) => v * (i < frames(0.003) ? i / frames(0.003) : 1));
      return finish(mul(mix(n, [m, 0.7], [h, 0.6]), env), n);
    },
  },
  {
    name: "crash", label: "Crash", pad: 5, choke: 0,
    how: "Eight metallic squares (2 to 8 kHz) and high-passed noise, a 1.6 s exponential decay with a fast first 200 ms, brightness falling as it decays",
    make() {
      const n = frames(2.2);
      const m = metal(n, [...CYM_FREQS, 6100, 7300], 0.1), h = highpass(noise(n, 41), 4000, 2);
      const bright = mix(n, [m, 0.6], [h, 0.7]);
      const dark = lowpass(bright, 3500, 1);
      const fade = Float32Array.from({ length: n }, (_, i) => Math.min(1, i / (0.9 * SR)));
      const both = Float32Array.from(bright, (v, i) => v * (1 - fade[i]!) + dark[i]! * fade[i]!);
      const env = Float32Array.from({ length: n }, (_, i) => (i < frames(0.002) ? i / frames(0.002) : 0.55 * Math.exp((-6.9 * i) / (1.6 * SR)) + 0.45 * Math.exp((-6.9 * i) / (0.15 * SR))));
      return finish(mul(both, env), n);
    },
  },
  {
    name: "ride", label: "Ride", pad: 6, choke: 0,
    how: "A cluster of high square waves (4 to 11 kHz) with a 1.1 s decay and a soft 1.3 kHz bell ping in the first 60 ms",
    make() {
      const n = frames(1.6);
      const m = highpass(metal(n, [4120, 5610, 6830, 8390, 9160, 10900], 0.3), 3500, 2);
      let ph = 0;
      const ping = Float32Array.from({ length: n }, (_, i) => { ph += (2 * Math.PI * 1310) / SR; return Math.sin(ph) * Math.exp(-i / (0.06 * SR)); });
      const env = Float32Array.from({ length: n }, (_, i) => (i < frames(0.001) ? i / frames(0.001) : Math.exp((-6.9 * i) / (1.1 * SR))));
      return finish(mix(n, [mul(m, env), 0.8], [ping, 0.35], [mul(highpass(noise(n, 51), 8000), expEnv(n, 0.25)), 0.15]), n);
    },
  },
  {
    name: "rim", label: "Rim", pad: 7, choke: 0,
    how: "A 1.7 kHz sine and a 2.6 kHz sine (35 ms decay) with a 3 ms noise click: a dry wooden rimshot",
    make() {
      const n = frames(0.12);
      const tone = (hz: number) => { let ph = 0; return Float32Array.from({ length: n }, () => { ph += (2 * Math.PI * hz) / SR; return Math.sin(ph); }); };
      return finish(mix(n, [mul(tone(1700), expEnv(n, 0.035)), 0.7], [mul(tone(2600), expEnv(n, 0.025)), 0.4], [mul(noise(n, 61), expEnv(n, 0.003)), 0.5]), n);
    },
  },
  {
    name: "zap", label: "Zap", pad: 8, choke: 0,
    how: "White noise through a low-pass whose cutoff falls from 12 kHz to 400 Hz in 220 ms, with a resonant pitch drop under it: a noise fx hit",
    make() {
      const n = frames(0.28), src = noise(n, 71);
      let s1 = 0, s2 = 0, ph = 0;
      const y = Float32Array.from(src, (v, i) => {
        const t = i / (0.22 * SR), fc = 400 * Math.pow(30, Math.max(0, 1 - t)), g = Math.tan((Math.PI * Math.min(fc, 20000)) / SR), r = 0.35;
        const h = 1 / (1 + 2 * r * g + g * g), hp = (v - (2 * r + g) * s1 - s2) * h, bp = g * hp + s1, lp = g * bp + s2;
        s1 = g * hp + bp; s2 = g * bp + lp;
        ph += (2 * Math.PI * (200 + 1800 * Math.max(0, 1 - t) ** 2)) / SR;
        return lp + 0.4 * Math.sin(ph) * Math.max(0, 1 - t);
      });
      return finish(mul(y, expEnv(n, 0.2)), n);
    },
  },
];

// ---------- write ----------
const pads = sounds.map((s) => {
  const x = s.make();
  const bytes = encodeWav([x], SR, { format: "s16" });
  writeFileSync(join(out, `${s.name}.wav`), bytes);
  const limit = s.name === "crash" || s.name === "ride" ? 1_000_000 : 300_000;
  if (bytes.length > limit) throw new Error(`${s.name}.wav is ${bytes.length} bytes, over ${limit}`);
  return {
    pad: s.pad, note: 35 + s.pad, name: s.label, file: `${s.name}.wav`, asset: { id: `kit:${KIT}/${s.name}`, provider: "creation-studio", licence: OWN },
    choke: s.choke, seconds: Math.round((x.length / SR) * 1000) / 1000, bytes: bytes.length, made: s.how,
  };
});
writeFileSync(join(out, "kit.json"), JSON.stringify({
  name: "Psy Starter", id: KIT, description: "A tight psytrance starter kit, synthesised by scripts/make-kit.ts with plain maths and seeded noise", sampleRate: SR, format: "PCM 16-bit mono",
  licence: OWN, licenceNote: "Original work made by this project's own code; no third-party samples.", pads,
}, null, 2) + "\n");
console.log(pads.map((p) => `${String(p.pad).padStart(2)} ${p.name.padEnd(11)} ${p.file.padEnd(16)} ${p.seconds}s ${p.bytes} bytes choke ${p.choke}`).join("\n"));
