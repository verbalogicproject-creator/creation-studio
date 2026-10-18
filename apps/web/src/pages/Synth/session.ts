// The song session (P2.1, DK2 lane C; `docs/reviews/how-it-works-2026-10-11.md` §7.9): the ONE narrow interface the
// desk, the Project window and other pages use to reach the open song, its engine and its transport. Windows are views:
// they never start or dispose the engine, never call `audio.ts` or `sync.ts` directly, and never hold song data.
//
// Lifetime: `open()` once per page load (safe to call again). The engine lives until `close()` (the page is hidden for
// good, or the user chooses "Stop audio"), so leaving the Synth page no longer stops playback. Starting audio needs a
// tap (Chrome), so `startAudio()` must be called from a click handler.
//
// Lane C owns this file. Lanes A and B call it; if you need something it does not offer, say so in your report.
import type { StretchFallbackStats } from "@creation-studio/synth/browser";
import { useSyncExternalStore } from "react";
import { freezeStatus, type Song, type ConnectionSource } from "@creation-studio/synth";
import { setTouched, sendMidi, sendNode, holdNode, liveParam, holdParam, disposeAudio, ackLost, panic, pause, play, positionBeat, seek, snapshot, startAudio, stop, armSelected, togglePlay, useAudio, type AudioStatus } from "./audio.ts";
import { saveBadge, synthStore, type SaveBadge } from "./store.ts";
import { currentSongId, newSongSync, openSongSync, refreshSync, startSync } from "./sync.ts";
import { PLAYER_PLAY_EVENT, useSessionLamp } from "../../sessionLamp.ts";

/** What views may read about the session. Primitives only: select one field at a time (zustand rule, React error 185). */
export type SessionView = {
  audio: AudioStatus;
  playing: boolean;
  sampleRate: number | undefined;
  /** Underruns not yet acknowledged by the user. */
  lost: number;
  songId: string | undefined;
  title: string;
  revision: number;
  bpm: number;
  save: SaveBadge["kind"];
  saveText: string;
  /** A plain notice about the song (reloaded elsewhere, offline copy), or undefined. */
  notice: string | undefined;
};

export interface Session {
  /** Open the last song (or make the first one) and keep it in step with the server. Idempotent. */
  open(): Promise<void>;
  /** Open another song by id. Rejects in words while edits are unsaved. */
  openSong(id: string): Promise<void>;
  /** File → New: a new song from the psy template, opened at once (refused in words while edits are unsaved). Resolves to its id. */
  newSong(title?: string): Promise<string>;
  /** Look for changes made elsewhere (an agent, another tab). */
  refresh(): Promise<void>;
  /** Start the engine. Call from a tap; resolves false with the reason in `useAudio().issue`. */
  startAudio(): Promise<boolean>;
  play(): void;
  pause(): void;
  /** Pause and return to the start (or the loop start). */
  stop(): void;
  /** Silence now; never refused. */
  panic(): void;
  /** Play or pause; the first call starts the engine (so it too must come from a tap). */
  togglePlay(): Promise<void>;
  /** Move the playhead. Refused in words before the engine has started (there is no playhead yet). */
  seek(beat: number): void;
  /** The beat the listener hears now; read it in a requestAnimationFrame loop, never store it in state. */
  position(): number;
  /** Output latency and buffer state for the status bar, read on demand. */
  stats(): { cpu: ReturnType<typeof snapshot>["cpu"]; budget: number | undefined; latencyMs: number | undefined; aheadMs: number | undefined; underruns: number; state: string };
  stretchFallbacks(): StretchFallbackStats;
  ackLost(): void;
  /** Send one Oracle message (the armed keys' note on/off) to the running engine; nothing while the sound is off. */
  oracle(message: import("@creation-studio/synth/browser").OracleMessage): void;
  /** The desk's selected track: armed now, and what stays armed when a view lets its own track go (task L, LABS §124). */
  armSelected(channelId: string): void;
  undo(): boolean;
  redo(): boolean;
  /**
   * Called with the song whenever it changes (an edit, an undo, a reload, another song opened), and once now. For views
   * that keep their own state about the song's parts (the desk's windows, pruned when their subject goes). Returns an
   * unsubscribe. The song is read-only: edits go through commands.
   */
  onSong(fn: (song: Song, songId: string | undefined) => void): () => void;
  /** Tear the engine down (the page is closing, or the user's "Stop audio"). The next Play starts from a tap again. */
  controllerMidi(values: Record<string, number>): void;
  controllerParam: typeof liveParam;
  controllerHold: typeof holdParam;
  controllerTouch(on: boolean): void;
  controllerSource(source: ConnectionSource, value: number): void;
  controllerSourceHold(source: ConnectionSource, on: boolean): void;
  close(): void;
}

export const session: Session = {
  open: () => startSync(),
  openSong: (id) => openSongSync(id),
  newSong: (title) => newSongSync(title),
  refresh: () => refreshSync(),
  startAudio: () => startAudio(),
  play,
  pause,
  stop,
  panic,
  togglePlay,
  seek,
  position: positionBeat,
  stats() {
    const s = snapshot();
    return { cpu: s.cpu, budget: s.budget, latencyMs: s.latencyMs, aheadMs: s.aheadMs, underruns: s.underruns, state: s.state };
  },
  stretchFallbacks: () => snapshot().stretchFallbacks,
  ackLost,
  oracle: (message) => oracleKey(message),
  armSelected: (channelId) => armSelected(channelId),
  undo: () => synthStore.getState().undo(),
  redo: () => synthStore.getState().redo(),
  onSong(fn) {
    fn(synthStore.getState().song, currentSongId());
    return synthStore.subscribe((s, prev) => { if (s.song !== prev.song) fn(s.song, currentSongId()); });
  },
  controllerMidi: sendMidi,
  controllerParam: liveParam,
  controllerHold: holdParam,
  controllerTouch: setTouched,
  controllerSource: sendNode,
  controllerSourceHold: holdNode,
  close: () => disposeAudio(),
};

let cachedInputs: readonly unknown[] | undefined;
let cachedView: SessionView | undefined;

/** A stable snapshot lets every field reader share one object until a field it exposes changes. */
export function read(): SessionView {
  const a = useAudio.getState(), s = synthStore.getState();
  const songId = s.sync === "server" ? currentSongId() : undefined;
  const inputs = [
    a.status, a.playing, a.sampleRate, a.underruns, a.acked,
    songId, s.song.title, s.song.revision, s.song.tempo[0]?.bpm ?? 120,
    s.savedRevision, s.saving, s.saveFailed, s.notice,
  ];
  if (cachedView !== undefined && cachedInputs !== undefined && inputs.length === cachedInputs.length && inputs.every((input, index) => input === cachedInputs![index])) return cachedView;
  const badge = saveBadge(s);
  cachedInputs = inputs;
  cachedView = {
    audio: a.status, playing: a.playing, sampleRate: a.sampleRate, lost: Math.max(0, a.underruns - a.acked),
    songId,
    title: s.song.title, revision: s.song.revision, bpm: s.song.tempo[0]?.bpm ?? 120,
    save: badge.kind, saveText: badge.text, notice: s.notice,
  };
  return cachedView;
}

const subscribe = (fn: () => void) => {
  const a = useAudio.subscribe(fn), b = synthStore.subscribe(fn);
  return () => { a(); b(); };
};

// Song edits and reloads announce stale freezes even when the Rack/Mixer is closed.
synthStore.subscribe((s, previous) => {
  if (s.song === previous.song) return;
  const stale = s.song.channels.filter((c) => freezeStatus(s.song, c.id) === "stale").map((c) => c.name);
  if (stale.length) s.setNotice(`Freeze stale: ${stale.join(", ")}. Live processing is playing. Choose Refreeze in the track menu.`);
  else if (s.notice?.startsWith("Freeze stale:")) s.setNotice(undefined);
});

/** One field of the session for a React view: `useSession("playing")`. */
export function useSession<K extends keyof SessionView>(key: K): SessionView[K] {
  return useSyncExternalStore(subscribe, () => read()[key]);
}

// ---------- coexistence with the rest of the app (§7.9) ----------

// The dock's lamp follows the transport, and its Stop key stops the session from any page.
useAudio.subscribe((a, prev) => {
  if (a.playing !== prev.playing) useSessionLamp.setState({ playing: a.playing, stop: a.playing ? () => session.stop() : undefined });
});
// The Library's mini player starting quiets the session (one source at a time, as the Synth page quiets the player).
if (typeof window !== "undefined") window.addEventListener(PLAYER_PLAY_EVENT, () => { if (useAudio.getState().playing) pause(); });

// ---------- Oracle (lane O1 of DAW Wave 1 owns this block, 2026-10-14) ----------
import type { OracleMessage, OracleState, Transport } from "@creation-studio/synth/browser";
import { barsAt, beatAt, bpmAt, songPosition } from "@creation-studio/synth";
import { EMPTY_PLAY, type OraclePlayView } from "@creation-studio/plugin-ui/instruments/oracle";
import { onAudioStop, onTransport, releaseArm, wantArm } from "./audio.ts";
import { oracleOf, oracleOpenChannels, oraclePlay, onOracleWindows, setOracleSession } from "./oracle.ts";
import { oracleApi, type OracleSubmission } from "./oracleApi.ts";
import { planCommands, planWarmUp } from "./oracleplan.ts";
import { createOracleRefill } from "./oraclerefill.ts";
import { createOracleReroll } from "./oraclereroll.ts";
import { discardOracleTakes, recordOracleState, startOracleTake, stopOracleTake } from "./oraclerec.ts";

export type OracleTransport = Pick<Transport, "oracle" | "onOracleState" | "monitorOracle" | "audibleFrame" | "appliedValue">;
let oracleTransport: OracleTransport | undefined, oracleRate = 48000;
let oracleOff: (() => void) | undefined, oracleTimer: ReturnType<typeof setInterval> | undefined;
const oracleStates = new Map<string, OracleState>();
const oracleChance = new Map<string, { frame: number; value?: number }>();
const oraclePending: OracleState[] = [];
type OracleWarmFlight = { batch?: OracleSubmission };
const oracleWarm = new Map<string, OracleWarmFlight>();
const oracleArmed = new Set<string>();
const oracleStateListeners = new Set<(state: OracleState) => void>();
/** O2 recorder feed: original engine frame stamps, before the face waits for audible playback. */
export function onOracleState(listener: (state: OracleState) => void): () => void {
  oracleStateListeners.add(listener);
  return () => { oracleStateListeners.delete(listener); };
}
export function oracleClock(): { frame: number; sampleRate: number } {
  return { frame: Math.max(0, oracleTransport?.audibleFrame() ?? 0), sampleRate: oracleRate };
}
const oracleRefills = new Map<string, ReturnType<typeof createOracleRefill>>();
const oracleEnabled = new Set<string>();
const oracleNotice = (e: unknown) => synthStore.getState().setNotice(e instanceof Error ? e.message : String(e));

/** Coordinator attachment point: audio.ts owns the private transport and must call this after creation and with undefined at teardown. */
export function setOracleTransport(transport?: OracleTransport, sampleRate = 48000): void {
  oracleOff?.(); oracleOff = undefined;
  if (oracleTimer !== undefined) clearInterval(oracleTimer);
  oracleTimer = undefined;
  oracleTransport?.monitorOracle(null);
  oraclePending.length = 0; oracleStates.clear(); oracleChance.clear(); oraclePlay.clear();
  for (const refill of oracleRefills.values()) refill.stop();
  oracleTransport = transport; oracleRate = sampleRate;
  if (!transport) { discardOracleTakes(); oracleArmed.clear(); return; }
  oracleOff = transport.onOracleState((state) => {
    for (const listener of oracleStateListeners) listener(state);
    if (!useAudio.getState().playing && state.kind !== "reset") return;
    if (state.kind === "reset") {
      // A seek changes clock epochs. Old queued frames cannot become new lights.
      for (let i = oraclePending.length - 1; i >= 0; i--) if (oraclePending[i]!.oracle === state.oracle) oraclePending.splice(i, 1);
      oracleChance.delete(state.oracle);
    }
    oraclePending.push(state);
    oraclePending.sort((a, b) => a.frame - b.frame);
    oracleTick();
  });
  transport.monitorOracle(oracleOpenChannels().at(-1) ?? null);
  oracleTimer = setInterval(oracleTick, 20);
}

/** Wait for the normal song sync, because the server reads saved rows/tempo/key rather than caller JSON. */
function oracleSaved(songId: string): Promise<void> {
  const check = () => {
    const s = synthStore.getState();
    if (s.song.id !== songId) throw new Error("The song changed before Oracle could submit its cells.");
    if (s.sync !== "server") throw new Error("Save this song to the studio server before warming up Oracle.");
    if (s.saveFailed) throw new Error("The song could not be saved. Retry saving before warming up Oracle.");
    return s.savedRevision === s.song.revision && s.pending.length === 0;
  };
  return new Promise<void>((resolve, reject) => {
    let off = () => {};
    const timer = setTimeout(() => { off(); reject(new Error("Oracle is waiting for the song to finish saving. Try Warm up again.")); }, 10000);
    const read = () => {
      let saved: boolean;
      try { saved = check(); } catch (e) { clearTimeout(timer); off(); reject(e); return; }
      if (saved) { clearTimeout(timer); off(); resolve(); }
    };
    off = synthStore.subscribe(read);
    read();
  });
}

function oracleRefill(channel: string) {
  let refill = oracleRefills.get(channel);
  if (!refill) {
    refill = createOracleRefill(channel, {
      launch: (cell) => { if (!oracleTransport || !useAudio.getState().playing) return false; oracleTransport.oracle({ oracle: channel, kind: "launch", cell }); return true; },
      beforeSubmit: () => oracleSaved(synthStore.getState().song.id), onError: oracleNotice,
    });
    oracleRefills.set(channel, refill);
  }
  return refill;
}

function oracleTick() {
  const t = oracleTransport;
  if (!t) return;
  const frame = Math.max(0, t.audibleFrame()), song = synthStore.getState().song;
  while (oraclePending[0] && oraclePending[0].frame <= frame) {
    const state = oraclePending.shift()!;
    if (oracleOf(song, state.oracle)) oracleStates.set(state.oracle, state);
  }
  const open = new Set(oracleOpenChannels()), running = useAudio.getState().playing;
  const beat = beatAt(song.tempo, frame / oracleRate), position = songPosition(beat, song.loop);
  const pass = song.loop.enabled && song.loop.end > song.loop.start && beat >= song.loop.end ? Math.floor((beat - song.loop.start) / (song.loop.end - song.loop.start)) : 0;
  for (const grid of song.oracle) {
    const state = oracleStates.get(grid.id);
    const view: OraclePlayView = {
      playing: (state?.playing ?? []).filter((p) => p.endFrame === null || frame < p.endFrame).map((p) => {
        const duration = (p.srcOut - p.srcIn) / p.rate * oracleRate;
        const elapsed = Math.max(0, frame - p.startFrame);
        return { row: p.row, cell: p.cell, progress: duration > 0 ? p.endFrame === null ? (elapsed % duration) / duration : Math.min(1, elapsed / duration) : 0 };
      }),
      pending: oraclePending.filter((s) => s.oracle === grid.id).flatMap((s) => s.playing.filter((p) => p.fromFrame === s.frame).map((p) => p.cell)),
      generating: grid.cells.some((c) => c.status === "generating"),
      warming: oracleWarm.has(grid.id), armed: oracleArmed.has(grid.id),
    };
    const previous = oraclePlay.getState().byChannel[grid.id];
    if (JSON.stringify(previous) !== JSON.stringify(view)) oraclePlay.set(grid.id, view);
    if (oracleEnabled.has(grid.id) && open.has(grid.id) && running) {
      const count = grid.quantize === "2bars" ? 2 : grid.quantize === "4bars" ? 4 : 1;
      const boundary = grid.quantize === "immediate" ? frame : `${pass}/${grid.quantize === "beat" ? Math.floor(position) : Math.floor(barsAt(song.meter, position).index / count)}`;
      // Use the engine's applied value so cabled controls/macros also govern refill probability.
      // This read-back is ahead of audible playback; sample it at 250 ms, not on every face frame.
      let chance = oracleChance.get(grid.id);
      if (state && (!chance || frame < chance.frame || frame - chance.frame >= oracleRate / 4)) {
        const sample = { frame, value: chance?.value };
        oracleChance.set(grid.id, sample); chance = sample;
        void t.appliedValue(state.key, "chance").then((value) => {
          if (oracleTransport !== t || synthStore.getState().song.id !== song.id || oracleChance.get(grid.id) !== sample) return;
          if (value === undefined || !Number.isFinite(value)) {
            oracleNotice(new Error("The running Oracle did not provide its refill chance value."));
            return;
          }
          sample.value = value;
        }, oracleNotice);
      }
      if (chance?.value !== undefined) oracleRefill(grid.id).tick({ open: true, running, play: view, boundary, chance: chance.value });
    }
  }
}

onOracleWindows((channels) => {
  oracleTransport?.monitorOracle(channels.at(-1) ?? null);
  for (const channel of oracleEnabled) if (!channels.includes(channel)) {
    oracleRefills.get(channel)?.stop(); oracleEnabled.delete(channel);
    oracleWarm.get(channel)?.batch?.cancel(); oracleWarm.delete(channel);
  }
});
onAudioStop(() => {
  for (const refill of oracleRefills.values()) refill.stop();
  oracleEnabled.clear(); oracleStates.clear(); oracleChance.clear(); oraclePending.length = 0; oraclePlay.clear();
});
useAudio.subscribe((a, previous) => {
  if (a.status !== previous.status && a.status !== "ready") setOracleTransport();
  if (!a.playing && previous.playing) {
    for (const refill of oracleRefills.values()) refill.stop();
    oracleEnabled.clear(); oracleStates.clear(); oracleChance.clear(); oraclePending.length = 0; oraclePlay.clear();
  }
});
synthStore.subscribe((s, previous) => {
  if (s.song.id !== previous.song.id) {
    discardOracleTakes(); // a take armed on the old song must never be committed to this one
    for (const job of oracleWarm.values()) job.batch?.cancel();
    oracleWarm.clear(); oracleEnabled.clear();
    for (const refill of oracleRefills.values()) refill.stop();
    oracleRefills.clear(); oracleStates.clear(); oracleChance.clear(); oraclePending.length = 0; oracleArmed.clear(); oraclePlay.clear();
  } else if (s.song !== previous.song && oracleTransport) {
    for (const old of previous.song.oracle) if (!oracleOf(s.song, old.id)) {
      oracleWarm.get(old.id)?.batch?.cancel(); oracleWarm.delete(old.id);
      oracleEnabled.delete(old.id); oracleRefills.get(old.id)?.stop(); oracleRefills.delete(old.id);
      oracleStates.delete(old.id); oracleChance.delete(old.id); oracleArmed.delete(old.id); oraclePlay.clear(old.id);
    }
    for (const grid of s.song.oracle) for (const cell of grid.cells) {
      const before = oracleOf(previous.song, grid.id)?.cells.find((c) => c.id === cell.id);
      if (before && before.view !== cell.view) oracleTransport.oracle({ oracle: grid.id, kind: "view", cell: cell.id, view: cell.view });
    }
  }
});

async function oracleSend(msg: OracleMessage): Promise<boolean> {
  const grid = oracleOf(synthStore.getState().song, msg.oracle);
  if (!grid) return false;
  if (msg.kind === "launch" && !grid.cells.some((c) => c.id === msg.cell && c.status === "ready")) return false;
  if (msg.kind === "stop" && msg.row !== undefined && !grid.rows.some((r) => r.id === msg.row)) return false;
  if (msg.kind === "scene" && !grid.cells.some((c) => c.col === msg.col && c.status === "ready")) return false;
  const songId = synthStore.getState().song.id;
  if (useAudio.getState().status !== "ready" && !(await startAudio())) return false;
  if (synthStore.getState().song.id !== songId) return false; // the song changed while the engine started
  if (!oracleTransport) throw new Error("Oracle transport attachment is missing: audio.ts must call setOracleTransport after creating its transport.");
  if (msg.kind !== "stop" && !useAudio.getState().playing) play();
  oracleTransport.oracle(msg);
  return true;
}

const oracleReroll = createOracleReroll({ beforeSubmit: oracleSaved });
setOracleSession({
  reroll: (channel, cell) => {
    if (oracleArmed.has(channel)) throw new Error("Stop recording before re-rolling a cell.");
    return oracleReroll(channel, cell);
  },
  launch: (oracle, cell) => oracleSend({ oracle, kind: "launch", cell }),
  stop: (oracle, row) => oracleSend({ oracle, kind: "stop", row }),
  scene: (oracle, col) => oracleSend({ oracle, kind: "scene", col }),
  keys: async (channel, cell) => {
    if (cell !== null && useAudio.getState().status !== "ready" && !(await startAudio())) return false;
    if (!oracleTransport) throw new Error("Oracle transport attachment is missing: audio.ts must call setOracleTransport.");
    // The bridge already saved grid.keys.cell. The engine has no separate keys-cell message.
    if (cell === null) releaseArm(channel); else wantArm(channel);
    return true;
  },
  arm: async (channel, armed) => {
    // The recorder hears the original frame-stamped stream (onOracleState below); disarming always clears the light, a take or not.
    if (armed) { if (!startOracleTake(channel, { sampleRate: oracleRate, endFrame: () => oracleClock().frame })) return false; oracleArmed.add(channel); }
    else { stopOracleTake(channel); oracleArmed.delete(channel); }
    oracleTick();
    return true;
  },
  warmUp: async (channel) => {
    if (oracleWarm.has(channel)) return false;
    const song = synthStore.getState().song, plan = planWarmUp(song, channel);
    if (!oracleOf(song, channel)) return false;
    if (plan.skipped.length) synthStore.getState().setNotice(plan.skipped.map((s) => s.reason).join(" "));
    if (!synthStore.getState().commitQuiet("Oracle warm-up queued", planCommands(channel, plan))) return false;
    const flight: OracleWarmFlight = {};
    oracleWarm.set(channel, flight); oracleTick();
    const run = async () => {
      await oracleSaved(song.id);
      if (oracleWarm.get(channel) !== flight || synthStore.getState().song.id !== song.id) return false;
      const batch = oracleApi.submit(song.id, channel, plan.cells);
      flight.batch = batch;
      await batch.done;
      if (oracleWarm.get(channel) !== flight) return false;
      oracleEnabled.add(channel); oracleRefill(channel).start();
      return true;
    };
    try { return await run(); }
    catch (e) {
      if (oracleWarm.get(channel) === flight && synthStore.getState().song.id === song.id) {
        const cells = oracleOf(synthStore.getState().song, channel)?.cells ?? [];
        const commands = plan.cells.filter((c) => cells.find((x) => x.id === c.id)?.status === "queued").map((c) => ({ op: "update" as const, coll: `oracle/${channel}/cells`, id: c.id, patch: { status: "failed", error: (e instanceof Error ? e.message : String(e)).slice(0, 500) } }));
        if (commands.length) synthStore.getState().commitQuiet("Oracle warm-up failed", commands);
      }
      throw e;
    } finally { if (oracleWarm.get(channel) === flight) oracleWarm.delete(channel); oracleTick(); }
  },
});
/** Armed Oracle keys from the controller (computer keys and MIDI): note on/off straight to the engine. */
function oracleKey(message: OracleMessage): void { oracleTransport?.oracle(message); }
onOracleState(recordOracleState);
onTransport((t, rate) => setOracleTransport(t, rate));
// ---------- end Oracle ----------
