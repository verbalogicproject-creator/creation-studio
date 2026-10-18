// The Oracle's host side on the page (Oracle C2, lane G2a): what the face reads (`OracleHost`: the grid, the play state, subscribe) and the
// seam the engine lane fills (`oracleSession`). The grid is derived from `song.oracle[channel]`; the play state is a small store the engine lane
// feeds later (it starts empty: nothing playing). Nothing here touches the engine, the server or the network.
import type { Command, Oracle, Song } from "@creation-studio/synth";
import { EMPTY_GRID, EMPTY_PLAY, type OracleActionPayload, type OracleCellView, type OracleGridView, type OracleHost, type OraclePlayView } from "@creation-studio/plugin-ui/instruments/oracle";
import { createStore, type StoreApi } from "zustand/vanilla";
import { synthStore, type SynthStore } from "./store.ts";

// ---------- the grid, derived from the song ----------

const noteOf = (cell: Oracle["cells"][number]): string | undefined => {
  const r = cell.recipe;
  if (!r) return undefined;
  const bars = r.bars ?? (cell.lengthBeats ? cell.lengthBeats / 4 : undefined);
  return bars === undefined ? r.engine : `${r.engine}, ${bars} bars`;
};

/** The grid as the face draws it: a trimmed `song.oracle[channel]` (pure). */
export function gridView(o: Oracle): OracleGridView {
  const cells: OracleCellView[] = o.cells.map((c) => {
    const note = noteOf(c), bars = c.recipe?.bars ?? (c.lengthBeats ? c.lengthBeats / 4 : undefined);
    return { id: c.id, row: c.row, col: c.col, status: c.status, view: c.view, hasStems: c.stems !== undefined, ...(note ? { note } : {}), ...(c.error ? { error: c.error } : {}), ...(bars ? { bars } : {}), ...(c.gate?.bpm == null ? {} : { bpm: c.gate.bpm }), ...(c.gate?.key == null ? {} : { key: c.gate.key }) };
  });
  return {
    rows: o.rows.map((r) => ({ id: r.id, name: r.name, role: r.role })),
    scenes: o.scenes.map((s) => ({ id: s.id, col: s.col, name: s.name })),
    cells,
    quantize: o.quantize,
    ...(o.keys ? { keysCell: o.keys.cell } : {}),
  };
}

export const oracleOf = (song: Song, channel: string): Oracle | undefined => song.oracle.find((o) => o.id === channel);

// ---------- the play state ----------

export type OraclePlayState = { byChannel: Readonly<Record<string, OraclePlayView>> };
export type OraclePlayStore = StoreApi<OraclePlayState> & {
  /** The engine lane's feed: replace one channel's play state (a new object each time it changed). */
  set(channel: string, view: OraclePlayView): void;
  /** Forget a channel (its track was removed, or the song changed). */
  clear(channel?: string): void;
};

export function createOraclePlayStore(): OraclePlayStore {
  const store = createStore<OraclePlayState>()(() => ({ byChannel: {} }));
  return Object.assign(store, {
    set: (channel: string, view: OraclePlayView) => store.setState((s) => ({ byChannel: { ...s.byChannel, [channel]: view } })),
    clear: (channel?: string) => store.setState((s) => {
      if (channel === undefined) return { byChannel: {} };
      const { [channel]: _gone, ...rest } = s.byChannel;
      return { byChannel: rest };
    }),
  });
}
/** The app's one Oracle play-state store. */
export const oraclePlay: OraclePlayStore = createOraclePlayStore();

// ---------- window visibility (the face subscribes only while mounted) ----------

const openHosts = new Map<string, number>();
const windowListeners = new Set<(channels: readonly string[]) => void>();
export const oracleOpenChannels = (): readonly string[] => [...openHosts.keys()];
export function onOracleWindows(fn: (channels: readonly string[]) => void): () => void {
  windowListeners.add(fn);
  fn(oracleOpenChannels());
  return () => { windowListeners.delete(fn); };
}
function hostWindow(channel: string, delta: number) {
  const count = (openHosts.get(channel) ?? 0) + delta;
  if (count > 0) openHosts.set(channel, count); else openHosts.delete(channel);
  for (const fn of windowListeners) fn(oracleOpenChannels());
}

// ---------- the host the face reads ----------

/**
 * The face's host for one Oracle channel. Every song edit clones the song, so an entry's identity is not enough: `grid()` returns the SAME object
 * until the trimmed grid itself changed (compared by value, only when the entry's identity moved), and `play()` the same object until the play
 * store changes it. Both are safe to read in a render or a selector. `subscribe` fires after either changed.
 */
export function oracleHost(channel: string, deps: { store?: SynthStore; play?: OraclePlayStore } = {}): OracleHost {
  const store = deps.store ?? synthStore, play = deps.play ?? oraclePlay;
  let entry: Oracle | undefined, grid: OracleGridView = EMPTY_GRID, text = JSON.stringify(EMPTY_GRID);
  const read = (): OracleGridView => {
    const now = oracleOf(store.getState().song, channel);
    if (now !== entry) {
      entry = now;
      const next = now ? gridView(now) : EMPTY_GRID, nextText = JSON.stringify(next);
      if (nextText !== text) { grid = next; text = nextText; }
    }
    return grid;
  };
  read();
  return {
    grid: read,
    play: () => play.getState().byChannel[channel] ?? EMPTY_PLAY,
    subscribe(fn) {
      hostWindow(channel, 1);
      const offSong = store.subscribe((s, p) => { if (oracleOf(s.song, channel) !== oracleOf(p.song, channel)) { const before = grid; if (read() !== before) fn(); } });
      const offPlay = play.subscribe((s, p) => { if (s.byChannel[channel] !== p.byChannel[channel]) fn(); });
      let closed = false;
      return () => { if (closed) return; closed = true; offSong(); offPlay(); hostWindow(channel, -1); };
    },
  };
}

const hosts = new Map<string, OracleHost>();
/** The app's host for one Oracle channel (one per channel, so a face re-render reads the same memoised grid). */
export function oracleHostFor(channel: string): OracleHost {
  let host = hosts.get(channel);
  if (!host) { host = oracleHost(channel); hosts.set(channel, host); }
  return host;
}

// ---------- the seam the engine and server lane fills ----------

/**
 * What the actions that need the engine or the server call. Each takes the Oracle's channel id and returns whether the request was accepted (true) or
 * refused (false: the face then says "That change was not accepted."); a Promise is awaited by the face. The defaults accept nothing.
 */
export type OracleSession = {
  /** Launch a ready cell at the grid's quantise boundary. */
  launch(channel: string, cell: string): boolean | Promise<boolean>;
  /** Stop the row's playing cell. */
  stop(channel: string, row: string): boolean | Promise<boolean>;
  /** Launch a whole column; `scene` is the scene header's id when it has one. */
  scene(channel: string, col: number, scene?: string): boolean | Promise<boolean>;
  /** The keys mode changed (the grid's `keys` is already updated): `cell` is the cell the keyboard plays, or null when the mode is off. */
  keys(channel: string, cell: string | null): boolean | Promise<boolean>;
  /** Record arm. */
  arm(channel: string, armed: boolean): boolean | Promise<boolean>;
  /** The Warm up button: fill the grid (see `planWarmUp` in oracleplan.ts). */
  warmUp(channel: string): boolean | Promise<boolean>;
  /** Generate the selected cell again with local ACE, never a paid provider. */
  reroll(channel: string, cell: string): boolean | Promise<boolean>;
};
export const NO_ORACLE_SESSION: OracleSession = {
  launch: () => false, stop: () => false, scene: () => false, keys: () => false, arm: () => false, warmUp: () => false, reroll: () => false,
};
let session: OracleSession = NO_ORACLE_SESSION;
/** The current session (the typed no-op defaults until the engine lane sets one). */
export const oracleSession: OracleSession = {
  launch: (c, cell) => session.launch(c, cell),
  stop: (c, row) => session.stop(c, row),
  scene: (c, col, scene) => session.scene(c, col, scene),
  keys: (c, cell) => session.keys(c, cell),
  arm: (c, armed) => session.arm(c, armed),
  warmUp: (c) => session.warmUp(c),
  reroll: (c, cell) => session.reroll(c, cell),
};
/** The engine lane installs its implementation here; pass nothing to go back to the defaults. Returns the previous one. */
export function setOracleSession(impl: Partial<OracleSession> = {}): OracleSession {
  const previous = session;
  session = { ...NO_ORACLE_SESSION, ...impl };
  return previous;
}

// ---------- the actions that edit the song ----------

/** The song edit an Oracle action makes, as commands (pure; undefined when the action is not a song edit or its payload is wrong). */
export function oracleEditCommands(song: Song, channel: string, name: "oracle-view" | "oracle-quantize" | "oracle-keys", payload: unknown): { label: string; commands: Command[] } | undefined {
  const o = oracleOf(song, channel);
  if (!o || typeof payload !== "object" || payload === null) return undefined;
  if (name === "oracle-quantize") {
    const q = (payload as OracleActionPayload["oracle-quantize"]).quantize;
    return ["immediate", "beat", "bar", "2bars", "4bars"].includes(q) ? { label: "Oracle launch quantise", commands: [{ op: "update", coll: "oracle", id: channel, patch: { quantize: q } }] } : undefined;
  }
  if (name === "oracle-view") {
    const { cell, view } = payload as OracleActionPayload["oracle-view"];
    const c = o.cells.find((x) => x.id === cell);
    if (!c || !["full", "drums", "bass", "other", "vocals", "nodrums"].includes(view) || (view !== "full" && !c.stems)) return undefined;
    return { label: "Oracle stem", commands: [{ op: "update", coll: `oracle/${channel}/cells`, id: cell, patch: { view } }] };
  }
  const cell = (payload as OracleActionPayload["oracle-keys"]).cell;
  if (cell === null) return o.keys ? { label: "Oracle keys off", commands: [{ op: "update", coll: "oracle", id: channel, patch: { keys: null } }] } : { label: "Oracle keys off", commands: [] };
  if (typeof cell !== "string" || !o.cells.some((x) => x.id === cell && x.status === "ready")) return undefined;
  return { label: "Oracle keys", commands: [{ op: "update", coll: "oracle", id: channel, patch: { keys: { cell } } }] };
}
