// INV-036 offline: render one bar of the song's kick and bass strips (as the stems are, post-fader and post-inserts) in memory and
// measure how the bass sits under the kick's tail. Deterministic: the same song gives the same numbers.
import { compileSong, sampleAssets } from "../engine/compile.ts";
import { EngineCore } from "../engine/core.ts";
import { shiftEvent, songEvents } from "../engine/events.ts";
import { fitBar, fitChannels, measureFit, type Fit } from "../fit.ts";
import type { Song } from "../schema/song.ts";
import { secondsAt } from "../time.ts";
import { unroll } from "../unroll.ts";
import { installedModules, loadModules, loadSamples, builtinKitSample, type SampleResolver } from "./faust.ts";

export type FitReport = { kick: string; bass: string; fromBeat: number; fit: Fit };
export type FitOptions = { kick?: string; bass?: string; /** Beat to start the bar at; default: the first bar where a bass note follows a kick. */ fromBeat?: number; sampleRate?: number; resolveSample?: SampleResolver };

/** The fit of a song's kick and bass over one bar, or a plain-words error when the song has no such pair. */
export function renderFit(song: Song, opts: FitOptions = {}): FitReport | { error: string } {
  const found = fitChannels(song), kick = opts.kick ?? found.kick, bass = opts.bass ?? found.bass;
  if (kick === undefined || bass === undefined) return { error: "The song needs a kick track and a bass track to check how they fit." };
  for (const id of [kick, bass]) if (!song.channels.some((c) => c.id === id)) return { error: `There is no track ${id}.` };
  const sampleRate = opts.sampleRate ?? 48000;
  const linear: Song = { ...song, loop: { ...song.loop, enabled: false } };
  const u = unroll(linear);
  const fromBeat = opts.fromBeat ?? fitBar(linear, kick, bass), to = fromBeat + 4;
  const compiled = compileSong(linear, installedModules(), { quality: "hq" });
  const resolver: SampleResolver = (id) => opts.resolveSample?.(id) ?? builtinKitSample(id);
  const core = new EngineCore({ ...compiled.program, modules: loadModules(compiled.types), samples: loadSamples(sampleAssets(linear), resolver) }, sampleRate, { offline: true });
  const frame = (beat: number) => Math.round(secondsAt(linear.tempo, beat) * sampleRate);
  const start = frame(fromBeat), frames = frame(to) - start + Math.round(0.4 * sampleRate);
  const lat = compiled.latency, skip = lat - compiled.masterLatency;
  core.setBayClock(start - lat);
  const keys = { kick: compiled.channels[kick]?.strip, bass: compiled.channels[bass]?.strip };
  if (keys.kick === undefined || keys.bass === undefined) return { error: "Those tracks have no strips to measure." };
  const sig = { kick: new Float32Array(frames), bass: new Float32Array(frames) };
  const filled = { kick: 0, bass: 0 };
  core.tapStrips([keys.kick, keys.bass], (key, l, r, at) => {
    const which = key === keys.kick ? "kick" : "bass", from = Math.max(0, skip - at);
    for (let i = from; i < l.length && filled[which] < frames; i++) sig[which][filled[which]++] = (l[i]! + r[i]!) * 0.5;
  });
  const CHUNK = 4096, WINDOW = 4, out = [new Float32Array(CHUNK), new Float32Array(CHUNK)];
  let sentTo = fromBeat;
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
    }
  } finally { core.releaseAudio(); } // offline stretchers go back at once, also when the render throws (Grok, 2026-10-14)
  return { kick, bass, fromBeat, fit: measureFit(sig.kick, sig.bass, sampleRate, 0) };
}
