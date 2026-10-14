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
import { setTouched, sendMidi, sendNode, holdNode, liveParam, holdParam, disposeAudio, ackLost, panic, pause, play, positionBeat, seek, snapshot, startAudio, stop, togglePlay, useAudio, type AudioStatus } from "./audio.ts";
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

function read(): SessionView {
  const a = useAudio.getState(), s = synthStore.getState();
  const badge = saveBadge(s);
  return {
    audio: a.status, playing: a.playing, sampleRate: a.sampleRate, lost: Math.max(0, a.underruns - a.acked),
    songId: s.sync === "server" ? currentSongId() : undefined,
    title: s.song.title, revision: s.song.revision, bpm: s.song.tempo[0]?.bpm ?? 120,
    save: badge.kind, saveText: badge.text, notice: s.notice,
  };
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
// The Oracle seam's implementation goes here: `setOracleSession` mapped onto the transport, its state feeding the lights.
// ---------- end Oracle ----------
