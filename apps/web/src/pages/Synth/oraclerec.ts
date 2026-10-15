// Oracle take recording: the engine reports applied snapshots in absolute playback frames. This file folds those snapshots into ordinary
// audio-block launches and commits exactly one domain command when the player stops recording. It deliberately does not decide lane placement:
// `commit_oracle_take` owns that policy so live and imported takes use the same patch-bay/playlist rules.
import { beatAt, secondsAt, songPosition, type OracleCell, type Song } from "@creation-studio/synth";
import type { OraclePlaying, OracleState, Transport } from "@creation-studio/synth/browser";
import { defaultUid, synthStore, type SynthStore } from "./store.ts";
import { playbackBeat, useAudio } from "./audio.ts";

const EPSILON = 1e-9;

export type OracleTakeLaunch = {
  cell: string;
  start: number;
  length: number;
  offset: number;
  semitones: number;
};

/** Everything the pure snapshot fold needs. `endFrame` closes any region still live when record is stopped. */
export type OracleTakeContext = {
  channel: string;
  sampleRate: number;
  tempo: Song["tempo"];
  loop: Song["loop"];
  cells: readonly OracleCell[];
  endFrame?: number;
};

type OpenLaunch = { playing: OraclePlaying };
type OracleTakeStore = Pick<SynthStore, "getState">;

/** The small transport seam the session passes when it arms a take. */
export type OracleTakeTransport = Pick<Transport, "onOracleState" | "audibleFrame">;

export type OracleTakeOptions = {
  /** Injected by the session, which is the only page seam allowed to hold the transport. */
  transport?: OracleTakeTransport;
  /** Test seams; production reads the current page store and AudioContext sample rate. */
  song?: Song;
  sampleRate?: number;
  store?: OracleTakeStore;
  /** A test or host can supply the exact audible frame when recording stops. */
  endFrame?: () => number;
  idPrefix?: () => string;
};

type ActiveTake = {
  channel: string;
  context: Omit<OracleTakeContext, "endFrame">;
  states: OracleState[];
  store: OracleTakeStore;
  unsubscribe?: () => void;
  endFrame?: () => number;
  idPrefix: () => string;
};

const active = new Map<string, ActiveTake>();

const sameRegion = (left: OraclePlaying, right: OraclePlaying) =>
  left.cell === right.cell && left.view === right.view && left.fromFrame === right.fromFrame;

const modulo = (value: number, length: number | undefined): number => {
  if (!length || !(length > 0)) return Math.max(0, value);
  const result = ((value % length) + length) % length;
  return Math.abs(result) < EPSILON ? 0 : result;
};

const cellOf = (ctx: OracleTakeContext, id: string) => ctx.cells.find((cell) => cell.id === id);

/**
 * The source phase at a late entry, in the cell's musical beats. `startFrame` keeps its original quantized clock even when the render cursor
 * entered late, so frame-to-beat conversion preserves the phase that the player actually heard.
 */
const phaseOffset = (playing: OraclePlaying, ctx: OracleTakeContext): number => {
  const start = beatAt(ctx.tempo, playing.startFrame / ctx.sampleRate);
  const from = beatAt(ctx.tempo, playing.fromFrame / ctx.sampleRate);
  return modulo(from - start, cellOf(ctx, playing.cell)?.lengthBeats);
};

const append = (out: OracleTakeLaunch[], open: OpenLaunch, endFrame: number, ctx: OracleTakeContext) => {
  const end = Math.min(endFrame, open.playing.endFrame ?? Infinity);
  if (!(end > open.playing.fromFrame) || !(ctx.sampleRate > 0)) return;
  const startBeat = beatAt(ctx.tempo, open.playing.fromFrame / ctx.sampleRate);
  const endBeat = beatAt(ctx.tempo, end / ctx.sampleRate);
  if (!(endBeat > startBeat + EPSILON)) return;

  const patternLength = cellOf(ctx, open.playing.cell)?.lengthBeats;
  let from = startBeat;
  let offset = phaseOffset(open.playing, ctx);
  const add = (to: number) => {
    const length = to - from;
    if (length > EPSILON) {
      out.push({
        cell: open.playing.cell,
        start: songPosition(from, ctx.loop),
        length,
        offset,
        semitones: open.playing.semitones,
      });
      offset = modulo(offset + length, patternLength);
    }
    from = to;
  };

  if (ctx.loop.enabled && ctx.loop.end > ctx.loop.start) {
    const width = ctx.loop.end - ctx.loop.start;
    let boundary = ctx.loop.end;
    if (from >= boundary - EPSILON) boundary += Math.max(0, Math.floor((from - boundary) / width) + 1) * width;
    while (boundary < endBeat - EPSILON) {
      add(boundary);
      boundary += width;
    }
  }
  add(endBeat);
};

/**
 * Fold engine snapshots into playlist launches. Per row, a cell/view/fromFrame change closes the previous audible region and opens the new one.
 * A reset deliberately closes at its reported frame, the final frame known on the old clock, rather than creating a region on the rebuilt one.
 */
export function foldOracleTake(states: readonly OracleState[], ctx: OracleTakeContext): OracleTakeLaunch[] {
  if (!(ctx.sampleRate > 0)) return [];
  const launches: OracleTakeLaunch[] = [];
  const open = new Map<string, OpenLaunch>();

  for (const state of states) {
    if (state.oracle !== ctx.channel) continue;
    if (state.kind === "reset") {
      const end = state.heardFrame ?? state.frame; // a seek's reset ends the take where it was last heard
      for (const launch of open.values()) append(launches, launch, end, ctx);
      open.clear();
      continue;
    }

    const next = new Map<string, OraclePlaying>();
    for (const playing of state.playing) next.set(playing.row, playing);
    for (const [row, launch] of open) {
      const following = next.get(row);
      if (!following || !sameRegion(launch.playing, following)) {
        append(launches, launch, state.frame, ctx);
        open.delete(row);
      }
    }
    for (const [row, playing] of next) if (!open.has(row)) open.set(row, { playing });
  }

  if (ctx.endFrame !== undefined) for (const launch of open.values()) append(launches, launch, ctx.endFrame, ctx);
  return launches;
}

/** Feed a transport state into every currently armed take. The session may use this with its shared Oracle-state subscription. */
export function recordOracleState(state: OracleState): void {
  const take = active.get(state.oracle);
  if (take) take.states.push(state);
}

/**
 * Arm one Oracle take. The session supplies its transport so this module owns the per-take `onOracleState` subscription; tests can feed states
 * through `recordOracleState` instead. Re-arming an already active channel is intentionally a no-op, not a second take.
 */
export function startOracleTake(channel: string, options: OracleTakeOptions = {}): boolean {
  if (active.has(channel)) return true;
  const store = options.store ?? synthStore;
  const song = options.song ?? store.getState().song;
  const sampleRate = options.sampleRate ?? useAudio.getState().sampleRate;
  if (sampleRate === undefined || !(sampleRate > 0)) return false;
  const context: Omit<OracleTakeContext, "endFrame"> = {
    channel,
    sampleRate,
    tempo: song.tempo,
    loop: song.loop,
    cells: song.oracle.find((oracle) => oracle.id === channel)?.cells ?? [],
  };
  const take: ActiveTake = {
    channel,
    context,
    states: [],
    store,
    endFrame: options.endFrame ?? options.transport?.audibleFrame,
    idPrefix: options.idPrefix ?? (() => `oracle-take-${defaultUid()}`),
  };
  active.set(channel, take);
  if (options.transport) take.unsubscribe = options.transport.onOracleState(recordOracleState);
  return true;
}

/** Stop one armed Oracle take and write its single `commit_oracle_take` envelope, if it contains an audible launch. */
export function stopOracleTake(channel: string): boolean {
  const take = active.get(channel);
  if (!take) return false;
  active.delete(channel);
  take.unsubscribe?.();
  const endFrame = take.endFrame?.() ?? Math.round(secondsAt(take.context.tempo, playbackBeat()) * take.context.sampleRate);
  const launches = foldOracleTake(take.states, { ...take.context, endFrame });
  if (!launches.length) return false;
  return take.store.getState().edit("Record Oracle take", [{ op: "commit_oracle_take", oracle: channel, idPrefix: take.idPrefix(), launches }]);
}

/** Drop every armed take without an edit: the song or the transport it was recorded against is gone (a song switch, audio teardown). */
export function discardOracleTakes(): void {
  for (const take of active.values()) take.unsubscribe?.();
  active.clear();
}
