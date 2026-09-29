// Keeps the server's copy of the song in step with the page.
//
// The page applies every edit itself first (store.ts), so notes and knobs never wait for the
// network. Each committed edit is also queued in the store as a command envelope, and this module
// sends the queue to /api/songs one envelope at a time, in order. While a send is in flight the
// badge says "saving…"; if a send fails it says "unsaved" and the same envelope (same
// idempotency key, so a resend never applies twice) is retried with backoff. Editing stays
// possible the whole time.
//
// A 409 (or a 422) means the song changed somewhere else, an agent or another tab: the server's copy is
// loaded, the engine gets its values, and a plain notice says so. The page never overwrites it.
//
// Everything here takes its network, storage and timers as parameters, so the tests run in Node.
import type { Song } from "@creation-studio/synth";
import { createSongApi, NotFoundError, RejectedError, StaleError, type SongApi } from "./songApi.ts";
import { defaultUid, synthStore, type SynthStore } from "./store.ts";
import { psyTemplate, templateCommands } from "./template.ts";

export const LAST_SONG_KEY = "creation-studio.synth.song";
/** Waits before each retry of a failed send; the last one repeats. */
export const BACKOFF_MS: readonly number[] = [1000, 2000, 4000, 8000, 15000];

export type KeyValueStore = { get(key: string): string | null; set(key: string, value: string): void };

/** localStorage, which can be missing or throw (private windows, blocked site data). */
export const browserStorage: KeyValueStore = {
  get(key) {
    try {
      return globalThis.localStorage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      globalThis.localStorage?.setItem(key, value);
    } catch {
      /* the song still works, it just won't be reopened next time */
    }
  },
};

export type SyncOptions = {
  store: SynthStore;
  api: SongApi;
  storage?: KeyValueStore;
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
  uid?: () => string;
};

export type Sync = {
  /** Open the last song (or make one from the template); falls back to the in-memory song and says so. */
  start(): Promise<void>;
  /** Resolves when the current send loop has finished (all sent, or waiting to retry). */
  flush(): Promise<void>;
  /** If nothing is unsaved, look at the server; if the song moved on, load it. */
  refresh(): Promise<void>;
  songId(): string | undefined;
  stop(): void;
};

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createSync(opts: SyncOptions): Sync {
  const { store, api } = opts;
  const storage = opts.storage ?? browserStorage;
  const schedule = opts.schedule ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cancel = opts.cancel ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const uid = opts.uid ?? defaultUid;

  let id: string | undefined;
  let loaded = false;
  let starting: Promise<void> | undefined;
  let running: Promise<void> | undefined;
  let retry: unknown;
  let attempts = 0;
  let unsubscribe: (() => void) | undefined;

  const state = () => store.getState();

  function scheduleRetry() {
    if (retry !== undefined) return;
    const wait = BACKOFF_MS[Math.min(attempts++, BACKOFF_MS.length - 1)]!;
    retry = schedule(() => {
      retry = undefined;
      void pump();
    }, wait);
  }

  /** The server's copy replaces ours: something changed the song elsewhere, or refused our edit. */
  async function reload(why: StaleError | RejectedError) {
    try {
      const fresh = await api.get(id!);
      const notice =
        why instanceof StaleError
          ? `This song was changed somewhere else (an agent or another tab), so it was reloaded at r${fresh.revision}. Your last edit was not applied.`
          : `The server refused an edit (${why.message}), so the song was reloaded at r${fresh.revision}. Your last edit was not applied.`;
      state().loadSong(fresh, { sync: "server", notice });
      attempts = 0;
    } catch {
      // Could not even read the song: keep the edit queued and try again, which reloads then.
      state().setSaving(false, true);
      scheduleRetry();
    }
  }

  async function drain() {
    for (;;) {
      const s = state();
      const envelope = s.pending[0];
      if (s.sync !== "server" || id === undefined || envelope === undefined) return;
      if (retry !== undefined) {
        cancel(retry);
        retry = undefined;
      }
      s.setSaving(true, s.saveFailed);
      try {
        const reply = await api.apply(id, envelope);
        attempts = 0;
        state().acknowledge(envelope.idempotencyKey, reply.revision);
      } catch (e) {
        if (e instanceof StaleError || e instanceof RejectedError) return reload(e);
        if (e instanceof NotFoundError) {
          state().goMemory("This song is gone from the server, so it now lives only in this page. Nothing is saved.");
          return;
        }
        state().setSaving(false, true);
        scheduleRetry();
        return;
      }
    }
  }

  function pump(): Promise<void> {
    if (running !== undefined) return running;
    const p: Promise<void> = drain().finally(() => {
      if (running === p) running = undefined;
      // An edit that arrived just as the loop ended.
      if (state().pending.length > 0 && retry === undefined && running === undefined && state().sync === "server") void pump();
    });
    running = p;
    return p;
  }

  function watch() {
    unsubscribe?.();
    unsubscribe = store.subscribe((s, prev) => {
      if (s.pending !== prev.pending && s.pending.length > 0 && retry === undefined && running === undefined) void pump();
    });
  }

  /** First run: an empty song on the server, then the template built onto it with one envelope. */
  async function createFirst(): Promise<Song> {
    const template = psyTemplate();
    const empty = await api.create({ title: template.title, bpm: template.tempo[0]!.bpm, template: "empty" });
    await api.apply(empty.id, { baseRevision: empty.revision, idempotencyKey: uid(), commands: templateCommands(template), label: `${template.title} template`, source: "ui" });
    return api.get(empty.id);
  }

  async function load() {
    try {
      let song: Song | undefined;
      const last = storage.get(LAST_SONG_KEY);
      if (last !== null && last !== "") {
        try {
          song = await api.get(last);
        } catch (e) {
          if (!(e instanceof NotFoundError)) throw e;
        }
      }
      song ??= await createFirst();
      const now = state();
      if (now.sync === "memory" && now.undoStack.length > 0) {
        // Edits were made offline before the server came back: don't replace them silently.
        state().setNotice("The server is back, but this page has edits that were never saved. Reload the page to open the saved song; your unsaved edits will be lost.");
        return;
      }
      id = song.id;
      storage.set(LAST_SONG_KEY, song.id);
      watch();
      state().loadSong(song, { sync: "server" });
      loaded = true;
    } catch (e) {
      state().goMemory(`The studio server could not be reached, so this is a copy that lives only in this page. Nothing is saved. (${reason(e)}) Leave the Synth tab and come back to try again.`);
    }
  }

  async function refresh() {
    const s = state();
    if (s.sync !== "server" || id === undefined || s.pending.length > 0 || running !== undefined || s.saveFailed) return;
    const revision = s.song.revision;
    try {
      const fresh = await api.get(id);
      const now = state();
      if (fresh.revision > revision && now.pending.length === 0 && running === undefined && now.song.revision === revision) {
        now.loadSong(fresh, { sync: "server", notice: `This song was changed somewhere else (an agent or another tab). Now at r${fresh.revision}.` });
      }
    } catch {
      /* the next poll tries again */
    }
  }

  return {
    start() {
      if (starting !== undefined) return starting;
      if (loaded) {
        void pump();
        return refresh();
      }
      const p = load().finally(() => {
        starting = undefined;
      });
      starting = p;
      return p;
    },
    flush: () => running ?? Promise.resolve(),
    refresh,
    songId: () => id,
    stop() {
      unsubscribe?.();
      unsubscribe = undefined;
      if (retry !== undefined) cancel(retry);
      retry = undefined;
    },
  };
}

// ---------- the page's one instance ----------

let shared: Sync | undefined;

/** Called when the Synth tab opens. Safe to call again (coming back to the tab). */
export function startSync(): Promise<void> {
  shared ??= createSync({ store: synthStore, api: createSongApi() });
  return shared.start();
}

/** Look for changes made elsewhere (an agent, another tab). Does nothing while edits are unsaved. */
export function refreshSync(): Promise<void> {
  return shared?.refresh() ?? Promise.resolve();
}

