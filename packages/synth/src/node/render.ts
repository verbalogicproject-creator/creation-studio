// Continuous export in Node: one persistent EngineCore renders the song chunk by chunk and
// streams it into a WAV file, so there is never a whole-song buffer in memory and no seams
// between sections. The same engine, modules and events as playback.
import { canvasBlendBytes } from "../canvas/blend.ts";
import { prepareCanvasSong } from "./canvas-compile.ts";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compileSong, sampleAssets } from "../engine/compile.ts";
import { BLOCK, EngineCore } from "../engine/core.ts";
import { shiftEvent, songEvents } from "../engine/events.ts";
import { OUTPUT_LIMITER_KEY } from "../engine/output.ts";
import type { Song } from "../schema/song.ts";
import { secondsAt } from "../time.ts";
import { unroll } from "../unroll.ts";
import { WavSink } from "./wavsink.ts";
import { installedModules, loadModules, loadSamples, wamDir, builtinKitSample, type SampleResolver } from "./faust.ts";

/** Bump when the engine's output changes on purpose; part of every render identity. */
export const ENGINE_VERSION = "2026-10-18.fades-truepeak";

export type RenderOptions = {
  /** Freeze capture: source after instrument/inserts, before fader, pan, duck and sends. */
  channel?: string;
  onProgress?: (progress: number) => void;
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
  /**
   * Also write one WAV per channel (post-fader, post-inserts, without the sends) and per return bus (the wet return, after its inserts) into this folder, same format,
   * all the same length and sample-aligned with each other (see `StemFile`). The master mix is the main file.
   */
  stems?: { dir: string; mode?: "tracks" | "groups" | "reference" };
};

/** One stem written by `renderSongToFile`. */
export type StemFile = { kind: "channel" | "group" | "return" | "master"; id: string; name: string; file: string; peakDb: number };
/** Final true-peak guard activity, sampled at its 128-frame meter quantum during export. */
/** The export's output guard, read from the same in-graph limiter the exported file passes through. `peaks` counts runs of
 * consecutive 128-frame blocks that reduce (a song limited the whole way is one run); `maxDb` is the deepest reduction. */
export type GuardReport = { peaks: number; maxDb: number };

/** The engine sources of each native module kind, for the render identity. */
const NATIVE_SOURCES: Record<string, string[]> = {
  sampler: ["../engine/sampler.ts"],
  samplesynth: ["../engine/samplesynth.ts"],
  modulator: ["../engine/modulators.ts"],
  wavetable: ["../engine/wavetable.ts", "../engine/wt.ts"],
};

/**
 * What makes two renders identical: the musical content (not the id, title, revision or dates),
 * the exact module binaries, the engine version and the output settings. The key for caching
 * renders (improvement E).
 */
export function renderIdentity(song: Song, opts: RenderOptions = {}): string {
  const { id, title, revision, created, updated, ...music } = song;
  void id; void title; void revision; void created; void updated;
  const canvasControl = createHash("sha256").update(canvasBlendBytes()).digest("hex");
  const modules = Object.fromEntries([...installedModules().keys()].sort().map((t) => {
    const dir = path.join(wamDir, t);
    const desc = JSON.parse(fs.readFileSync(path.join(dir, "descriptor.json"), "utf8"));
    // A native module has no binary: its code is the engine source that runs it (every file, so a change to any of them
    // changes the identity).
    const code: string[] = desc.native ? (NATIVE_SOURCES[desc.native as string] ?? ["../engine/sampler.ts"]).map((f) => fileURLToPath(new URL(f, import.meta.url))) : [path.join(dir, desc.sharedModule)];
    const h = createHash("sha256");
    for (const c of code) h.update(fs.readFileSync(c));
    const wasm = h.digest("hex").slice(0, 16);
    return [t, `${desc.version}:${wasm}`];
  }));
  // The samples a Drum Kit plays are part of what the render sounds like.
  const samples = Object.fromEntries(Object.entries(loadSamples(sampleAssets(song), resolverOf(opts))).sort(([x], [y]) => x.localeCompare(y)).map(([id, d]) => {
    const h = createHash("sha256").update(String(d.rate));
    for (const c of d.channels) h.update(Buffer.from(c.buffer, c.byteOffset, c.byteLength));
    return [id, h.digest("hex").slice(0, 16)];
  }));
  const settings = { from: opts.from ?? 0, to: opts.to ?? null, sampleRate: opts.sampleRate ?? 48000, format: opts.format ?? "f32", tail: opts.tailSeconds ?? 2, quality: opts.quality ?? "hq", channel: opts.channel };
  return createHash("sha256").update(JSON.stringify({ engine: ENGINE_VERSION, canvasControl, music, modules, ...(Object.keys(samples).length ? { samples } : {}), settings })).digest("hex");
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
  const compiled = compileSong(linear, installedModules(), { quality: opts.quality ?? "hq", outputGuard: true });
  if (opts.channel) {
    const strip = compiled.program.units.find((u) => u.kind === "strip" && u.key === `${opts.channel}/strip`);
    if (!strip || strip.kind !== "strip") throw new Error(`There is no channel ${opts.channel} to freeze.`);
    // Freeze reads this channel's own input latency, before routing compensation and mix controls.
    compiled.program.output = strip.in;
    compiled.latency = compiled.stripLatencies?.[`${opts.channel}/strip`] ?? compiled.channels[opts.channel]!.latency;
    compiled.masterLatency = 0;
  }
  // A read-only unity tap after all master feeds and before the master graph.
  // The compiler starts with one clear per bus followed by the master input clear.
  const sumKeys: string[] = [];
  const inputKey = "export/master-input";
  const masterInputLatency = compiled.latency - compiled.masterLatency;
  if (opts.stems?.mode === "groups") {
    const units = compiled.program.units;
    const initialClears = units.slice(0, linear.buses.length + 1);
    const input = initialClears.at(-1);
    if (!input || initialClears.some((u) => u.kind !== "clear") || input.kind !== "clear") throw new Error("Cannot locate the master input for the stem sum check.");
    const selected = new Set([...linear.channels, ...linear.buses].filter((c) => !c.output).map((c) => `${c.id}/strip`));
    let lastFeed = -1;
    for (let i = 0; i < units.length; i++) {
      const u = units[i]!;
      if (u.kind === "strip" && u.out === input.buf) {
        if (selected.has(u.key.replace(/\/pdc-sum$/, ""))) sumKeys.push(u.key);
        lastFeed = i;
      }
    }
    const tapBuffer = compiled.program.buffers++;
    units.splice(lastFeed < 0 ? initialClears.length : lastFeed + 1, 0,
      { kind: "clear", buf: tapBuffer },
      { kind: "strip", key: inputKey, in: input.buf, out: tapBuffer, gainDb: 0 });
  }
  let sumResidual = 0;
  const sumL = new Float64Array(BLOCK), sumR = new Float64Array(BLOCK);
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types), samples: loadSamples(sampleAssets(linear), resolverOf(opts)) }, sampleRate, { offline: true });
  const frame = (beat: number) => Math.round(secondsAt(linear.tempo, beat) * sampleRate);
  const start = frame(from);
  const end = frame(to) + Math.round((opts.tailSeconds ?? 2) * sampleRate);
  // Paths are delayed by the compiled latency; the file starts that many samples later, so it lands on the beat.
  const lat = compiled.latency;
  core.setBayClock(start - lat);
  const frames = end - start;

  const sinks = new WavSink(file, frames, sampleRate, format, song.seed);
  // Strip taps precede destination compensation and downstream buses. Skip each tap's own
  // latency so channel, return and master files all start on the same song frame.
  const stems: { stem: StemFile; sink: WavSink; skip: number; key: string }[] = [];
  if (opts.stems) {
    const dir = opts.stems.dir, used = new Set<string>();
    const fileName = (name: string, id: string) => {
      let base = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || id;
      while (used.has(base)) base += "-2";
      used.add(base);
      return `${base}.wav`;
    };
    const add = (kind: StemFile["kind"], id: string, name: string, key: string, skip: number) => {
      const f = path.join(dir, kind === "return" ? `${opts.stems?.mode === "groups" ? "fx" : "return"}-${fileName(name, id)}` : fileName(name, id));
      const stem: StemFile = { kind, id, name, file: f, peakDb: -Infinity };
      stems.push({ stem, sink: new WavSink(f, frames, sampleRate, format, song.seed), skip, key });
    };
    const skipPre = lat - compiled.masterLatency;
    const mode = opts.stems.mode ?? "tracks";
    if (mode !== "reference") {
      for (const c of linear.channels) {
        const k = compiled.channels[c.id];
        if (k && (mode === "tracks" || !c.output)) add("channel", c.id, c.name, k.strip, compiled.stripLatencies?.[k.strip] ?? skipPre);
      }
      for (const b of linear.buses) {
        const k = compiled.buses[b.id];
        if (k && (mode === "groups" ? !b.output : b.kind === "return")) add(b.kind, b.id, b.name, k.strip, compiled.stripLatencies?.[k.strip] ?? skipPre);
      }
    }
    if (mode !== "groups") add("master", "master", "master", compiled.master, lat);
    core.tapStrips([...new Set([...stems.map((x) => x.key), ...sumKeys, ...(mode === "groups" ? [inputKey] : [])])], (key, l, r, at) => {
      if (sumKeys.includes(key)) for (let i = 0; i < l.length; i++) { sumL[i] += l[i]!; sumR[i] += r[i]!; }
      if (key === inputKey) {
        for (let i = 0; i < l.length; i++) {
          if (at + i >= masterInputLatency && at + i < masterInputLatency + frames) sumResidual = Math.max(sumResidual, Math.abs(sumL[i]! - l[i]!), Math.abs(sumR[i]! - r[i]!));
          sumL[i] = 0; sumR[i] = 0;
        }
      }
      for (const x of stems) {
        if (x.key !== key) continue;
        const from = Math.max(0, x.skip - at);
        if (from >= l.length) continue;
        x.sink.write(l.subarray(from), r.subarray(from), l.length - from);
      }
    });
  }

  // Events are sent one beat-window ahead of the audio that needs them.
  const WINDOW = 4, CHUNK = 4096, METER_CHUNK = 128;
  const out = [new Float32Array(METER_CHUNK), new Float32Array(METER_CHUNK)];
  let sentTo = from;
  const guard: GuardReport = { peaks: 0, maxDb: 0 };
  let guardEngaged = false;
  try {
    for (let at = 0; at < frames; at += CHUNK) {
      const n = Math.min(CHUNK, frames - at);
      while (sentTo < to && frame(sentTo) <= start + lat + at + n) {
        const next = Math.min(to, sentTo + WINDOW);
        core.push(songEvents(linear, compiled, sentTo, next, sampleRate, u).map((e) => shiftEvent(e, -start)));
        sentTo = next;
      }
      if (at === 0 && lat > 0) core.render(0, lat, [new Float32Array(lat), new Float32Array(lat)]);
      for (let offset = 0; offset < n; offset += METER_CHUNK) {
        const count = Math.min(METER_CHUNK, n - offset);
        core.render(lat + at + offset, count, out);
        sinks.write(out[0]!, out[1]!, count);
        const reduction = core.readParam(OUTPUT_LIMITER_KEY, "reduction") ?? 0;
        if (reduction > 0.00001) {
          if (!guardEngaged) guard.peaks++;
          guardEngaged = true;
          guard.maxDb = Math.max(guard.maxDb, -20 * Math.log10(Math.max(1e-9, 1 - reduction)));
        } else guardEngaged = false;
      }
      opts.onProgress?.((at + n) / frames);
    }
  } finally {
    core.releaseAudio();
    sinks.close();
    for (const x of stems) { x.sink.close(); x.stem.peakDb = x.sink.peakDb; }
  }
  return { file, frames, seconds: frames / sampleRate, sampleRate, format, peakDb: sinks.peakDb, latencySamples: compiled.latency, identity: renderIdentity(song, opts), guard, outputGuard: { enabled: compiled.program.units.some((u) => u.kind === "effect" && u.key === OUTPUT_LIMITER_KEY), module: "limiter", params: compiled.program.params?.[OUTPUT_LIMITER_KEY] ?? {}, position: "after master inserts and fader" }, stems: stems.map((x) => x.stem), ...(opts.stems?.mode === "groups" ? { stemSum: { residualPeak: sumResidual, residualPeakDb: sumResidual > 0 ? 20 * Math.log10(sumResidual) : -Infinity } } : {}) };
}

/** Prepare only tight loops asynchronously; the synchronous renderer below
 * remains available to callers which already prepared their song. */
export async function renderPreparedSongToFile(song: Song, file: string, opts: RenderOptions = {}) {
  return renderSongToFile(await prepareCanvasSong(song), file, opts);
}
