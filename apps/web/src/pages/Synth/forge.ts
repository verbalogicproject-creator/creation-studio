// The Forge, as pure functions: prompt -> a few seconds of chaos -> bend the whole take (the magic recipe) -> GRAB one 1/16 chunk with a sliding window
// exactly 15000 / BPM ms wide -> the chunk becomes the sample of a Sample Synth track you play. Less control over how the note is made: you play until you
// find the one. Dozens of sounds from one paid generation, and nothing here spends: the recipe runs free on the server, the grab is a free derived asset.
// No DOM here (the audio and the view are in forgeAudio.ts and parts/ForgeView.tsx).
import type { Command, Song } from "@creation-studio/synth";
import type { PadSample } from "./drumkit.ts";
import { padsOf, setPadCommand } from "./drumkit.ts";
import type { SoundDraft } from "./sounds.ts";
import type { RecipeStepJson } from "./samplesApi.ts";

// ---------- the window ----------

export type Division = "1/8" | "1/16" | "1/32";
export const DIVISIONS: readonly Division[] = ["1/8", "1/16", "1/32"];
const BEATS: Record<Division, number> = { "1/8": 0.5, "1/16": 0.25, "1/32": 0.125 };

/** The window's width in ms at a tempo: a 1/16 is exactly 15000 / BPM. */
export const windowMs = (bpm: number, division: Division = "1/16"): number => (60000 / Math.max(20, bpm)) * BEATS[division];
export const windowSeconds = (bpm: number, division: Division = "1/16"): number => windowMs(bpm, division) / 1000;
/** "1/16 · 103 ms @ 145". */
export const windowLabel = (bpm: number, division: Division = "1/16"): string => `${division} · ${Math.round(windowMs(bpm, division))} ms @ ${Math.round(bpm * 10) / 10}`;

/** Where a window may start: inside the take (a take shorter than the window starts at 0). */
export const clampStart = (start: number, window: number, total: number): number => Math.max(0, Math.min(Number.isFinite(start) ? start : 0, Math.max(0, total - window)));

/** The window as fractions of the take (a `trim` step's start and end), held to 0..1. */
export function fractions(start: number, window: number, total: number): { start: number; end: number } {
  if (!(total > 0)) return { start: 0, end: 1 };
  const s = clampStart(start, window, total);
  return { start: s / total, end: Math.min(1, (s + window) / total) };
}

/** A nudge of the start: the arrows move 10 ms, Shift with an arrow 1 ms; Left is earlier. undefined for any other key. */
export function nudgeKey(start: number, key: string, shift: boolean, window: number, total: number): number | undefined {
  const dir = key === "ArrowRight" || key === "ArrowUp" ? 1 : key === "ArrowLeft" || key === "ArrowDown" ? -1 : 0;
  if (dir === 0) return undefined;
  return clampStart(Math.round((start + dir * (shift ? 0.001 : 0.01)) * 1000) / 1000, window, total);
}

/** A typed start in ms. */
export const startFromMs = (ms: number, window: number, total: number): number => clampStart(ms / 1000, window, total);

// ---------- random, with a way back ----------

/** A number in [0, 1) that depends only on the take and the counter (mulberry32 over a hash of the take id), so the same take gives the same sequence. */
export function seededUnit(takeId: string, counter: number): number {
  let h = 2166136261;
  for (let i = 0; i < takeId.length; i++) h = Math.imul(h ^ takeId.charCodeAt(i), 16777619);
  let a = (h + Math.imul(counter + 1, 0x9e3779b9)) >>> 0;
  a = (a + 0x6d2b79f5) >>> 0;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export type Picks = { counter: number; history: number[] };
export const freshPicks = (): Picks => ({ counter: 0, history: [] });

/** The Random key: a start from the seed, and the picks with where it came from kept for Back. */
export function randomPick(picks: Picks, takeId: string, current: number, window: number, total: number): { start: number; picks: Picks } {
  const start = clampStart(seededUnit(takeId, picks.counter) * Math.max(0, total - window), window, total);
  return { start, picks: { counter: picks.counter + 1, history: [...picks.history, current] } };
}

/** The Back key: the start before the last Random, and the picks without it (the counter stays, so the next Random is new). */
export function backPick(picks: Picks): { start: number; picks: Picks } | undefined {
  const start = picks.history.at(-1);
  return start === undefined ? undefined : { start, picks: { counter: picks.counter, history: picks.history.slice(0, -1) } };
}

// ---------- onsets ----------

/**
 * Transients, in seconds, found cheaply: the energy (RMS of 5 ms frames) rises sharply against the frame before. A rise counts when it is at least a
 * tenth of the biggest rise, at least 40 % louder than the frame before (a steady tone ripples by a few percent, a transient by far more) and a local peak,
 * and not within `minGapMs` of the last one. The time is the start of the rising frame.
 */
export function detectOnsets(pcm: Float32Array, rate: number, o: { frameMs?: number; minGapMs?: number } = {}): number[] {
  const frame = Math.max(8, Math.round(((o.frameMs ?? 5) / 1000) * rate));
  const n = Math.floor(pcm.length / frame);
  if (n < 3) return [];
  const rms = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let k = i * frame; k < (i + 1) * frame; k++) e += pcm[k]! * pcm[k]!;
    rms[i] = Math.sqrt(e / frame);
  }
  const rise = new Float32Array(n);
  let top = 0;
  for (let i = 1; i < n; i++) {
    rise[i] = Math.max(0, rms[i]! - rms[i - 1]!);
    top = Math.max(top, rise[i]!);
  }
  if (top < 1e-4) return [];
  const floor = Math.max(top * 0.1, 1e-4);
  const gap = Math.round((o.minGapMs ?? 30) / (o.frameMs ?? 5));
  const out: number[] = [];
  let last = -Infinity;
  for (let i = 1; i < n; i++) {
    const r = rise[i]!;
    if (r >= floor && rms[i]! > 1.4 * Math.max(rms[i - 1]!, 1e-4) && r >= rise[i - 1]! && r >= (rise[i + 1] ?? 0) && i - last >= gap) {
      out.push((i * frame) / rate);
      last = i;
    }
  }
  return out;
}

/** The onset nearest to `t`, or undefined when there are none. */
export function nearestOnset(onsets: readonly number[], t: number): number | undefined {
  let best: number | undefined;
  for (const o of onsets) if (best === undefined || Math.abs(o - t) < Math.abs(best - t)) best = o;
  return best;
}

// ---------- drawing the take ----------

/**
 * The peaks as they are drawn: scaled so the loudest reaches the top (a quiet take is still a visible shape), never below a hairline so a flat take still shows a line.
 * `silent` says the take has nothing in it (its loudest peak is under -60 dB), which the view tells the user instead of drawing a flat line as if it were a sound.
 */
export function displayPeaks(peaks: readonly number[]): { peaks: number[]; silent: boolean } {
  const top = peaks.reduce((m, p) => Math.max(m, p), 0);
  if (top < 0.001) return { peaks: peaks.map(() => 0.02), silent: true };
  return { peaks: peaks.map((p) => Math.max(0.02, Math.min(1, p / top))), silent: false };
}

/** The waveform as an SVG path in a 240 x 60 box: one vertical stroke per peak, mirrored around the middle. */
export function wavePath(peaks: readonly number[]): string {
  return peaks.map((p, i) => `M${i},${(30 - p * 30).toFixed(2)} V${(30 + p * 30).toFixed(2)}`).join(" ");
}

// ---------- hearing the window ----------

/** The window's samples with a short fade at both ends (2 ms), so a loop of it does not click. */
export function windowSlice(channels: readonly Float32Array[], rate: number, start: number, length: number, fadeMs = 2): Float32Array[] {
  const from = Math.max(0, Math.round(start * rate));
  const len = Math.max(1, Math.round(length * rate));
  const fade = Math.min(Math.round((fadeMs / 1000) * rate), Math.floor(len / 2));
  return channels.map((ch) => {
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const v = ch[from + i] ?? 0;
      const g = fade === 0 ? 1 : Math.min(1, (i + 1) / fade, (len - i) / fade);
      out[i] = v * g;
    }
    return out;
  });
}

// ---------- grabbing ----------

/** A chunk's name in the asset list: "Take · 1/16 @ 2.340 s". */
export const chunkTitle = (take: string, division: Division, start: number): string => `${take} · ${division} @ ${start.toFixed(3)} s`;

export type Chunk = {
  /** 1, 2, 3 in the strip. */
  n: number;
  name: string;
  /** The library asset the grab made (a WAV). */
  asset: { id: string; title: string };
  /** The original take, and the window on the PROCESSED take that was cut. */
  parent: string;
  start: number;
  length: number;
  division: Division;
  recipe: RecipeStepJson[];
  root: { midi: number; confidence: number; pitched: boolean };
  licence?: string;
};

/** The body of the grab: the recipe as it is, then a trim to the window (fractions of what the steps before leave) and a 2 ms fade at both ends. */
export function grabBody(o: { source: string; takeTitle: string; recipe: RecipeStepJson[]; start: number; window: number; total: number; division: Division; bpm: number }) {
  const f = fractions(o.start, o.window, o.total);
  const start = clampStart(o.start, o.window, o.total);
  return {
    source: o.source,
    recipe: [...o.recipe, { step: "trim", start: f.start, end: f.end }, { step: "fade", inMs: 2, outMs: 2 }] as RecipeStepJson[],
    save: true,
    title: chunkTitle(o.takeTitle, o.division, start),
    meta: { chunk: { start, length: o.window, division: o.division, bpm: o.bpm, total: o.total } },
  };
}

// ---------- what a chunk becomes ----------

const free = (prefix: string, taken: readonly string[]) => {
  let n = 1;
  while (taken.includes(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
};

const sampleRef = (c: Chunk) => ({ id: c.asset.id, provider: "magic", ...(c.licence === undefined ? {} : { licence: c.licence }), parentAsset: c.parent, sensitive: false, retention: "keep" });

/** The Sample Synth data of a chunk: the sample, its root (and how sure that is), the recipe and where the chunk was cut from, so it can be grabbed again. */
export function chunkData(c: Chunk): Record<string, unknown> {
  return {
    sample: sampleRef(c),
    root: Math.max(0, Math.min(127, Math.round(c.root.midi))),
    rootConfidence: c.root.confidence,
    pitched: c.root.pitched,
    loop: "off",
    recipe: c.recipe,
    source: { asset: { id: c.parent, provider: "library", sensitive: false, retention: "keep" }, start: c.start, length: c.length },
  };
}

/** The tempo-locked bass values of the template: one 1/16 step long, attack 1 ms, hold 25 ms. */
export const FORGE_PARAMS: Record<string, number> = { sync: 1, hold: 0.025 };
/** A new Sample Synth track from the Forge starts at -6 dB (headroom rule: apps/web/scripts/headroom.ts; a chunk is as loud as its sample, the kit sounds peak near -2 dB alone). */
export const FORGE_TRACK_DB = -6;

/**
 * "New Sample Synth track": a channel with a samplesynth node (the chunk as its sample, sync on, hold 0.025), an EQ insert, the sends off, and a 1-bar
 * pattern of sixteenth notes on the root note on a lane of its own, so it is heard at once. ONE envelope: one undo.
 */
export function newTrackCommands(song: Song, c: Chunk): Command[] {
  const channelId = free("forge", song.channels.map((x) => x.id));
  const patternId = free("forge", song.patterns.map((p) => p.id));
  const laneId = free("F", song.lanes.map((l) => l.id));
  const blockId = free("fb", song.lanes.flatMap((l) => l.blocks.map((b) => b.id)));
  const eqVersion = song.channels.flatMap((ch) => ch.inserts.nodes).find((n) => n.module.id === "eq3")?.module.version ?? "0.1.0";
  const root = Math.max(0, Math.min(127, Math.round(c.root.midi)));
  const notes = Array.from({ length: 16 }, (_, i) => ({ id: `n${i + 1}`, pitch: root, start: i * 0.25, duration: 0.25, velocity: 0.8, slide: false }));
  return [
    {
      op: "add",
      coll: "channels",
      item: {
        id: channelId,
        name: c.name,
        kind: "instrument",
        volDb: FORGE_TRACK_DB,
        instrument: { nodes: [{ id: "inst", module: { id: "samplesynth", version: "0.1.0" }, state: { params: { ...FORGE_PARAMS }, data: chunkData(c) } }], macros: [] },
        inserts: { nodes: [{ id: "eq", module: { id: "eq3", version: eqVersion }, state: { params: {}, data: {} }, bypass: false }], edges: [], macros: [] },
        sends: song.buses.map((b) => ({ bus: b.id, levelDb: -12, pre: false, on: false })),
      },
    },
    { op: "add", coll: "patterns", item: { id: patternId, kind: "midi", name: c.name, lengthBeats: 4, notes: { [channelId]: notes } } },
    { op: "add", coll: "lanes", item: { id: laneId, name: c.name, blocks: [] } },
    { op: "add", coll: `lanes/${laneId}/blocks`, item: { id: blockId, pattern: patternId, start: 0, length: 64 } },
  ];
}

/** "Replace this track's sample": the chunk becomes the sample of a Sample Synth track, its sound (parameters) and everything else kept. ONE command. */
export function replaceSampleCommand(song: Song, channelId: string, c: Chunk): Command | undefined {
  const channel = song.channels.find((x) => x.id === channelId);
  const node = channel?.instrument?.nodes[0];
  if (channel?.instrument === undefined || node === undefined || node.module.id !== "samplesynth") return undefined;
  const instrument = structuredClone(channel.instrument);
  instrument.nodes[0]!.state = { ...instrument.nodes[0]!.state, data: { ...instrument.nodes[0]!.state.data, ...chunkData(c) } };
  return { op: "update", coll: "channels", id: channelId, patch: { instrument } };
}

/** "Add to the Drum Kit pad N": the chunk on the pad, with its recipe and the take it came from. ONE command. */
export function padCommand(song: Song, channelId: string, pad: number, c: Chunk): Command | undefined {
  const current = padsOf(song, channelId)[pad - 1];
  const sample: PadSample = { asset: { id: c.asset.id, provider: "magic", ...(c.licence === undefined ? {} : { licence: c.licence }), parentAsset: c.parent }, name: current?.name ?? c.name, recipe: c.recipe };
  return setPadCommand(song, channelId, pad, sample);
}

/** "Save as Sound": a Sample Synth Sound of the chunk (the same sync and hold a new track gets). */
export function chunkSoundDraft(c: Chunk): SoundDraft {
  return {
    name: c.name,
    module: { id: "samplesynth", version: "0.1.0" },
    params: { ...FORGE_PARAMS },
    data: chunkData(c),
    tags: ["forge", "chunk"],
    ...(c.licence === undefined ? {} : { licence: c.licence }),
    description: `${c.name}, cut from ${c.parent} (${c.division} @ ${c.start.toFixed(3)} s).`,
  };
}

/** The root note for a chunk's strip row: "A2 · 80 % sure", or "unpitched" (the root is then a guess). */
export function rootLine(c: Pick<Chunk, "root">, name: (midi: number) => string): string {
  return c.root.pitched ? `${name(c.root.midi)} · ${Math.round(c.root.confidence * 100)} % sure` : "unpitched";
}
