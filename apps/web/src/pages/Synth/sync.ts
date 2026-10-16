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
// loaded, the engine gets its values, and a plain notice says so. The page never overwrites it. One
// 409 is not a conflict: a retry of an edit the server already applied, after the server forgot its
// idempotency keys (a restart). When the server's copy equals the page's, the edit is simply counted
// as saved, with no notice and no lost undo history.
//
// Everything here takes its network, storage and timers as parameters, so the tests run in Node.
import { Envelope, replayDecision, SONG_SCHEMA_VERSION, type Song } from "@creation-studio/synth";
import { createSongApi, NotFoundError, RejectedError, StaleError, type SongApi } from "./songApi.ts";
import { defaultUid, synthStore, type PendingEnvelope, type SynthStore } from "./store.ts";
import { browserJournal, journalEntry, type Journal } from "./journal.ts";
import { psySong, psyTemplate, templateCommands } from "./template.ts";

export const LAST_SONG_KEY = "creation-studio.synth.song";
/** First run: the id of a song that was created but has no template yet, so the next load finishes it instead of creating another. */
export const TEMPLATE_PENDING_KEY = "creation-studio.synth.template-pending";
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
  journal?: Journal;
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
  /**
   * Open another song from the server (the Project window, a restored version saved as a new song, an imported `.csp`).
   * Refused in words while edits are unsaved: the page never drops them. Undo history starts again.
   */
  open(songId: string): Promise<void>;
  /**
   * File → New: a new song on the server from the page's psy template (kick, bass, drums and their effects), opened at once.
   * Refused in words while edits are unsaved, before anything is created. Resolves to the new song's id.
   */
  create(title?: string): Promise<string>;
  stop(): void;
};

/** JSON with keys in a fixed order and without `updated` (which the server stamps on every write), so two copies of one song compare equal. */
function stable(song: Song): string {
  const order = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(order)
      : v !== null && typeof v === "object"
        ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([k, x]) => [k, order(x)]))
        : v;
  const { updated: _updated, ...rest } = song;
  return JSON.stringify(order(rest));
}

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createSync(opts: SyncOptions): Sync {
  const { store, api } = opts;
  const storage = opts.storage ?? browserStorage;
  const schedule = opts.schedule ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cancel = opts.cancel ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const uid = opts.uid ?? defaultUid;

  let recovering = false;
  let journalWrites = Promise.resolve();
  let id: string | undefined;
  let loaded = false;
  let starting: Promise<void> | undefined;
  let running: Promise<void> | undefined;
  let retry: unknown;
  let attempts = 0;
  let unsubscribe: (() => void) | undefined;

  const state = () => store.getState();

  function persistPending(): Promise<void> {
    if (!opts.journal || !id) return Promise.resolve();
    const songId = id, pending = [...state().pending];
    journalWrites = journalWrites.catch(() => {}).then(async () => {
      for (const envelope of pending) await opts.journal!.put(journalEntry(songId, envelope));
    });
    return journalWrites;
  }

  async function recover(song: Song) {
    if (!opts.journal) return;
    if (!api.applied || !api.branch) throw new Error("The server does not support edit recovery. Update the studio server.");
    recovering = true;
    try {
      const entries = await opts.journal.list(song.id);
      if (entries.length === 0) {
        const moved = (await opts.journal.list()).find((e) => e.envelope.recoveredFrom === song.id);
        if (moved) {
          const recovered = await api.get(moved.songId);
          id = recovered.id; storage.set(LAST_SONG_KEY, recovered.id);
          state().loadSong(recovered, { sync: "server", notice: `Opened recovered edits in "${recovered.title}". The original song was kept.` });
          await recover(recovered);
        }
        return;
      }
      const applied = new Set<string>();
      for (let i = 0; i < entries.length; i += 500) for (const key of await api.applied(song.id, entries.slice(i, i + 500).map((e) => e.idempotencyKey))) applied.add(key);
      let target = song, branched = false;
      for (const [index, entry] of entries.entries()) {
        if (typeof entry.envelope.recoveryError === "string") { state().setNotice("Edits that could not be recovered were kept in Project, Recover."); continue; }
        const decision = replayDecision(entry, target, applied);
        if (decision === "refuse") { state().setNotice("Older edits were kept in Project, Recover. Their song format cannot be replayed safely."); continue; }
        if (decision === "done") { await opts.journal.remove(song.id, entry.idempotencyKey); continue; }
        if (decision === "branch" && !branched) {
          target = await api.branch(song.id, entry.baseRevision, `${song.title.slice(0, 108)} (recovered)`);
          const remaining = entries.slice(index).filter((e) => e.songFormat >= SONG_SCHEMA_VERSION && !applied.has(e.idempotencyKey) && typeof e.envelope.recoveryError !== "string");
          await opts.journal.move(remaining, target.id, target.revision);
          branched = true;
          id = target.id;
          storage.set(LAST_SONG_KEY, target.id);
          state().loadSong(target, { sync: "server", notice: `Your unsaved edits were recovered into "${target.title}". The original song was kept.` });
        }
        const parsed = Envelope.safeParse(entry.envelope);
        if (!parsed.success) {
          const keptId = branched ? target.id : song.id;
          await opts.journal.put({ ...entry, songId: keptId, envelope: { ...entry.envelope, recoveryError: "The saved command could not be read." } });
          state().setNotice("An unreadable edit was kept in Project, Recover."); continue;
        }
        const envelope = { ...parsed.data, source: parsed.data.source === "agent" ? "agent" as const : "ui" as const, baseRevision: branched ? target.revision : entry.baseRevision, idempotencyKey: entry.idempotencyKey };
        const result = state().commitEnvelope(envelope, envelope.source);
        if (!result.ok) {
          await opts.journal.put({ ...entry, songId: target.id, envelope: { ...entry.envelope, recoveryError: result.error } });
          state().setNotice(`An edit could not be recovered (${result.error}). It was kept in Project, Recover.`); continue;
        }
        target = state().song;
      }
    } finally { recovering = false; }
  }

  function scheduleRetry() {
    if (retry !== undefined) return;
    const wait = BACKOFF_MS[Math.min(attempts++, BACKOFF_MS.length - 1)]!;
    retry = schedule(() => {
      retry = undefined;
      void pump();
    }, wait);
  }

  /**
   * The server said 409 or 422. If it is a 409 and the server's copy already IS our song, the edit
   * had been applied (a retry after the server forgot its keys): count it as saved and go on.
   * Otherwise the server's copy replaces ours, with a notice. Returns "next" to carry on sending.
   */
  async function settle(why: StaleError | RejectedError, envelope: PendingEnvelope): Promise<"next" | "stop"> {
    try {
      const fresh = await api.get(id!);
      if (why instanceof StaleError && stable(fresh) === stable(state().song)) {
        await opts.journal?.remove(id!, envelope.idempotencyKey);
        state().acknowledge(envelope.idempotencyKey, fresh.revision);
        attempts = 0;
        return "next";
      }
      state().setSaving(false, true, why.message);
      if (opts.journal) {
        await persistPending();
        state().loadSong(fresh, { sync: "server" });
        if (why instanceof RejectedError) {
          for (const entry of await opts.journal.list(fresh.id)) await opts.journal.put({ ...entry, envelope: { ...entry.envelope, recoveryError: why.message } });
          state().setNotice(`The server refused an edit (${why.message}). It was kept in Project, Recover.`);
          return "stop";
        }
        await recover(fresh);
        attempts = 0;
        return state().pending.length > 0 ? "next" : "stop";
      }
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
    return "stop";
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
        await persistPending();
        const reply = await api.apply(id, envelope);
        await journalWrites;
        await opts.journal?.remove(id, envelope.idempotencyKey);
        attempts = 0;
        state().acknowledge(envelope.idempotencyKey, reply.revision);
      } catch (e) {
        if (e instanceof StaleError || e instanceof RejectedError) {
          if ((await settle(e, envelope)) === "next") continue;
          return;
        }
        if (e instanceof NotFoundError) {
          state().setSaving(false, true, reason(e));
          state().goMemory("This song is gone from the server, so it now lives only in this page. Nothing is saved.");
          return;
        }
        state().setSaving(false, true, reason(e));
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
      if (s.pending !== prev.pending && s.pending.length > 0 && !recovering) {
        void persistPending().catch((e: unknown) => { state().setSaving(false, true); state().setNotice(`The edit journal could not be saved: ${reason(e)}`); });
        if (retry === undefined && running === undefined) void pump();
      }
    });
  }

  /**
   * First run: an empty song on the server, then the template built onto it with one envelope. If
   * the template does not go on (the network drops between the two calls), the empty song's id is
   * kept apart from the remembered song, and the next load puts the template on that same song.
   */
  async function createFirst(title?: string): Promise<Song> {
    const template = title === undefined ? psySong() : { ...psySong(), title };
    const waiting = storage.get(TEMPLATE_PENDING_KEY);
    let target: Song | undefined;
    if (waiting !== null && waiting !== "") {
      try {
        target = await api.get(waiting);
        // Already has edits (the template went on, but we never heard): that is the song.
        if (target.revision > 0) {
          storage.set(TEMPLATE_PENDING_KEY, "");
          return target;
        }
      } catch (e) {
        if (!(e instanceof NotFoundError)) throw e;
        target = undefined;
        storage.set(TEMPLATE_PENDING_KEY, "");
      }
    }
    if (target === undefined) {
      target = await api.create({ title: template.title, bpm: template.tempo[0]!.bpm, template: "empty" });
      storage.set(TEMPLATE_PENDING_KEY, target.id);
    }
    try {
      await api.apply(target.id, { baseRevision: target.revision, idempotencyKey: uid(), commands: templateCommands(template), label: `${template.title} template`, source: "ui" });
    } catch (e) {
      // A refusal will not get better by asking again; a dropped network will.
      if (e instanceof RejectedError || e instanceof StaleError || e instanceof NotFoundError) storage.set(TEMPLATE_PENDING_KEY, "");
      throw e;
    }
    storage.set(TEMPLATE_PENDING_KEY, "");
    return api.get(target.id);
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
      await recover(song);
      loaded = true;
      await pump();
    } catch (e) {
      // No song came from the server: the page holds the store's starting fixture (one multi-track clip). Show the per-track
      // Psy song instead, so the playlist shows what plays here too (Grok, Wave 2b review). An offline song with edits stays.
      if (!loaded && state().undoStack.length === 0) state().loadSong(psySong(), { sync: "memory" });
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
    async create(title) {
      if (starting !== undefined) await starting;
      const s = state();
      if (s.pending.length > 0 || running !== undefined || s.saveFailed) throw new Error("This song has edits that are not saved yet. Wait for \"saved\", then make the new song.");
      const song = await createFirst(title);
      await this.open(song.id);
      return song.id;
    },
    async open(songId) {
      if (starting !== undefined) await starting;
      const s = state();
      if (s.pending.length > 0 || running !== undefined || s.saveFailed) throw new Error("This song has edits that are not saved yet. Wait for \"saved\", then open the other song.");
      const song = await api.get(songId);
      id = song.id;
      storage.set(LAST_SONG_KEY, song.id);
      watch();
      state().loadSong(song, { sync: "server" });
      await recover(song);
      loaded = true;
      await pump();
    },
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
  shared ??= createSync({ store: synthStore, api: createSongApi(), journal: browserJournal });
  return shared.start();
}

/** Open another song (see `Sync.open`). */
export function openSongSync(songId: string): Promise<void> {
  shared ??= createSync({ store: synthStore, api: createSongApi(), journal: browserJournal });
  return shared.open(songId);
}

/** File → New (see `Sync.create`). */
export function newSongSync(title?: string): Promise<string> {
  shared ??= createSync({ store: synthStore, api: createSongApi(), journal: browserJournal });
  return shared.create(title);
}

/** The open song's id on the server, or undefined while it lives only in this page. */
export const currentSongId = (): string | undefined => shared?.songId();

/** Look for changes made elsewhere (an agent, another tab). Does nothing while edits are unsaved. */
export function refreshSync(): Promise<void> {
  return shared?.refresh() ?? Promise.resolve();
}

