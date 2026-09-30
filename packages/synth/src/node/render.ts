// Continuous export in Node: one persistent EngineCore renders the song chunk by chunk and
// streams it into a WAV file, so there is never a whole-song buffer in memory and no seams
// between sections. The same engine, modules and events as playback.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { toInt } from "../core/wav.ts";
import { compileSong, sampleAssets } from "../engine/compile.ts";
import { EngineCore } from "../engine/core.ts";
import { shiftEvent, songEvents } from "../engine/events.ts";
import { rng } from "../rng.ts";
import type { Song } from "../schema/song.ts";
import { secondsAt } from "../time.ts";
import { unroll } from "../unroll.ts";
import { installedModules, loadModules, loadSamples, wamDir, builtinKitSample, type SampleResolver } from "./faust.ts";

/** Bump when the engine's output changes on purpose; part of every render identity. */
export const ENGINE_VERSION = "2026-09-30.1";

export type RenderOptions = {
  from?: number;
  /** End beat; defaults to the end of the last block. */
  to?: number;
  sampleRate?: number;
  format?: "f32" | "s24" | "s16";
  /** Seconds rendered after `to`, so reverb and release tails aren't cut. */
  tailSeconds?: number;
  quality?: "eco" | "hq";
  /** Bytes of the WAV for a sample asset id that is not a built-in kit sound (a library take on an audio channel, an uploaded pad). The server passes one that reads the library; it must return WAV (convert an mp3 take first). */
  resolveSample?: SampleResolver;
};

/**
 * What makes two renders identical: the musical content (not the id, title, revision or dates),
 * the exact module binaries, the engine version and the output settings. The key for caching
 * renders (improvement E).
 */
export function renderIdentity(song: Song, opts: RenderOptions = {}): string {
  const { id, title, revision, created, updated, ...music } = song;
  void id; void title; void revision; void created; void updated;
  const modules = Object.fromEntries([...installedModules().keys()].sort().map((t) => {
    const dir = path.join(wamDir, t);
    const desc = JSON.parse(fs.readFileSync(path.join(dir, "descriptor.json"), "utf8"));
    // A native module (the Drum Kit) has no binary: its code is the engine's sampler source.
    const code = desc.native ? fileURLToPath(new URL(desc.native === "modulator" ? "../engine/modulators.ts" : "../engine/sampler.ts", import.meta.url)) : path.join(dir, desc.sharedModule);
    const wasm = createHash("sha256").update(fs.readFileSync(code)).digest("hex").slice(0, 16);
    return [t, `${desc.version}:${wasm}`];
  }));
  // The samples a Drum Kit plays are part of what the render sounds like.
  const samples = Object.fromEntries(Object.entries(loadSamples(sampleAssets(song), resolverOf(opts))).sort(([x], [y]) => x.localeCompare(y)).map(([id, d]) => {
    const h = createHash("sha256").update(String(d.rate));
    for (const c of d.channels) h.update(Buffer.from(c.buffer, c.byteOffset, c.byteLength));
    return [id, h.digest("hex").slice(0, 16)];
  }));
  const settings = { from: opts.from ?? 0, to: opts.to ?? null, sampleRate: opts.sampleRate ?? 48000, format: opts.format ?? "f32", tail: opts.tailSeconds ?? 2, quality: opts.quality ?? "hq" };
  return createHash("sha256").update(JSON.stringify({ engine: ENGINE_VERSION, music, modules, ...(Object.keys(samples).length ? { samples } : {}), settings })).digest("hex");
}

/** The caller's resolver first, then the built-in kits. */
const resolverOf = (opts: RenderOptions): SampleResolver => (id) => opts.resolveSample?.(id) ?? builtinKitSample(id);

/** Render beats [from, to) (+ tail) to a WAV file. Returns what was written. */
export function renderSongToFile(song: Song, file: string, opts: RenderOptions = {}) {
  const sampleRate = opts.sampleRate ?? 48000, format = opts.format ?? "f32";
  // Export is linear: the song's loop region is for playback only.
  const linear: Song = { ...song, loop: { ...song.loop, enabled: false } };
  const u = unroll(linear);
  const from = opts.from ?? 0, to = opts.to ?? u.endBeat;
  if (!(to > from)) throw new Error("Nothing to render: the song has no blocks in that range.");
  const compiled = compileSong(linear, installedModules(), { quality: opts.quality ?? "hq" });
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types), samples: loadSamples(sampleAssets(linear), resolverOf(opts)) }, sampleRate);
  const frame = (beat: number) => Math.round(secondsAt(linear.tempo, beat) * sampleRate);
  const start = frame(from);
  const end = frame(to) + Math.round((opts.tailSeconds ?? 2) * sampleRate);
  // Paths are delayed by the compiled latency; the file starts that many samples later, so it lands on the beat.
  const lat = compiled.latency;
  core.setBayClock(start - lat);
  const frames = end - start;

  const bytes = format === "s16" ? 2 : format === "s24" ? 3 : 4;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, "w");
  const header = Buffer.alloc(44);
  const dataBytes = frames * 2 * bytes;
  header.write("RIFF", 0); header.writeUInt32LE(36 + dataBytes, 4); header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(format === "f32" ? 3 : 1, 20); header.writeUInt16LE(2, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 2 * bytes, 28); header.writeUInt16LE(2 * bytes, 32);
  header.writeUInt16LE(bytes * 8, 34); header.write("data", 36); header.writeUInt32LE(dataBytes, 40);
  fs.writeSync(fd, header);

  // Events are sent one beat-window ahead of the audio that needs them.
  const WINDOW = 4, CHUNK = 4096;
  const dither = format === "f32" ? null : rng(song.seed);
  const out = [new Float32Array(CHUNK), new Float32Array(CHUNK)];
  const pcm = Buffer.alloc(CHUNK * 2 * bytes);
  let peak = 0, sentTo = from;
  try {
    for (let at = 0; at < frames; at += CHUNK) {
      const n = Math.min(CHUNK, frames - at);
      while (sentTo < to && frame(sentTo) <= start + lat + at + n) {
        const next = Math.min(to, sentTo + WINDOW);
        core.push(songEvents(linear, compiled, sentTo, next, sampleRate, u).map((e) => shiftEvent(e, -start)));
        sentTo = next;
      }
      if (at === 0 && lat > 0) core.render(0, lat, [new Float32Array(lat), new Float32Array(lat)]);
      core.render(lat + at, n, out);
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < 2; c++) {
          const x = out[c]![i]!, o = (i * 2 + c) * bytes;
          if (Math.abs(x) > peak) peak = Math.abs(x);
          if (format === "f32") pcm.writeFloatLE(Number.isFinite(x) ? x : 0, o);
          else {
            const v = toInt(x, format === "s16" ? 16 : 24, dither!() - dither!());
            if (format === "s16") pcm.writeInt16LE(v, o);
            else pcm.writeIntLE(v, o, 3);
          }
        }
      }
      fs.writeSync(fd, pcm, 0, n * 2 * bytes);
    }
  } finally {
    fs.closeSync(fd);
  }
  return { file, frames, seconds: frames / sampleRate, sampleRate, format, peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity, latencySamples: compiled.latency, identity: renderIdentity(song, opts) };
}
