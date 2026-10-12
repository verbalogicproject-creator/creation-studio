// Saving to the server, and the agent bridge's page side, tested in Node: a fake server that keeps
// a real Song and applies real envelopes, a fake clock, and fake sockets. No browser, no network.
import { applyEnvelope, type Song } from "@creation-studio/synth";
import { describe, expect, it } from "vitest";
import { bridgeStore, createBridgeClient, REPLACED, type BridgeState, type SocketLike } from "./bridge-client.ts";
import { createBridgeHandler, measureLevels, type BridgeHost } from "./bridge-handler.ts";
import { BRIDGE_VERBS } from "../../../../server/src/bridge-verbs.ts";
import { NetworkError, NotFoundError, RejectedError, StaleError, type ApplyReply, type SongApi } from "./songApi.ts";
import { createSynthStore, saveBadge, type PendingEnvelope } from "./store.ts";
import { BACKOFF_MS, createSync, LAST_SONG_KEY, TEMPLATE_PENDING_KEY, type KeyValueStore } from "./sync.ts";
import { BASS_DB, psyTemplate } from "./template.ts";
import { createStore } from "zustand/vanilla";

const FIXED = "2026-09-29T12:00:00.000Z";
const template = () => ({ ...psyTemplate(() => FIXED), id: "song-fake" });

// ---------- fakes ----------

/** A server that keeps one song and applies envelopes with the real rules (stale base, replay by key). */
function fakeServer(initial: Song | undefined = template()) {
  const server = {
    songs: new Map<string, Song>(initial === undefined ? [] : [[initial.id, initial]]),
    seen: new Map<string, ApplyReply>(),
    received: [] as PendingEnvelope[],
    inFlight: 0,
    maxInFlight: 0,
    /** Fail the next N apply calls before the server sees them (a lost request). */
    failBefore: 0,
    /** Fail the next N apply calls after the server applied them (a lost response). */
    failAfter: 0,
    /** Hold apply calls until released (to look at the "saving" state). */
    hold: undefined as Promise<void> | undefined,
    reachable: true,
    created: 0,
    /** Somebody else (an agent, another tab) edits the song. */
    editElsewhere(bpm: number) {
      const song = [...server.songs.values()][0]!;
      const r = applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `elsewhere-${bpm}-${song.revision}`, commands: [{ op: "set", field: "tempo", value: [{ beat: 0, bpm }] }], source: "agent" });
      server.songs.set(song.id, r.song);
    },
  };
  const api: SongApi = {
    async list() {
      return [...server.songs.values()].map((s) => ({ id: s.id, title: s.title, updated: s.updated, revision: s.revision }));
    },
    async create(input) {
      if (!server.reachable) throw new NetworkError("offline");
      const song = { ...template(), id: `song-new${++server.created}`, title: input.title, channels: [], buses: [], patterns: [], lanes: [], tempo: [{ beat: 0, bpm: input.bpm ?? 145 }] } as Song;
      server.songs.set(song.id, song);
      return song;
    },
    async get(id) {
      if (!server.reachable) throw new NetworkError("offline");
      const song = server.songs.get(id);
      if (song === undefined) throw new NotFoundError(`There is no song ${id}.`);
      return structuredClone(song);
    },
    async apply(id, envelope) {
      server.inFlight++;
      server.maxInFlight = Math.max(server.maxInFlight, server.inFlight);
      try {
        await server.hold;
        if (!server.reachable || server.failBefore > 0) {
          server.failBefore = Math.max(0, server.failBefore - 1);
          throw new NetworkError("offline");
        }
        server.received.push(envelope);
        const song = server.songs.get(id);
        if (song === undefined) throw new NotFoundError("gone");
        const replay = server.seen.get(envelope.idempotencyKey);
        let reply: ApplyReply;
        if (replay !== undefined) reply = { ...replay, replayed: true };
        else {
          try {
            const r = applyEnvelope(song, envelope);
            server.songs.set(id, r.song);
            reply = { revision: r.revision, changes: r.changes, inverse: r.inverse, problems: [], replayed: false };
            server.seen.set(envelope.idempotencyKey, reply);
          } catch (e) {
            if (e instanceof Error && /changed since/.test(e.message)) throw new StaleError(e.message, song.revision);
            if (e instanceof Error) throw new RejectedError(e.message, []);
            throw e;
          }
        }
        if (server.failAfter > 0) {
          server.failAfter--;
          throw new NetworkError("the response was lost");
        }
        return reply;
      } finally {
        server.inFlight--;
      }
    },
  };
  return { server, api };
}

function memoryStorage(initial: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, get: (k) => data[k] ?? null, set: (k, v) => void (data[k] = v) };
}

/** A clock that only moves when told: `schedule` queues, `runNext` fires the earliest. */
function fakeClock() {
  const queue: { fn: () => void; ms: number; id: number }[] = [];
  let next = 1;
  return {
    queue,
    schedule: (fn: () => void, ms: number) => {
      const id = next++;
      queue.push({ fn, ms, id });
      return id;
    },
    cancel: (h: unknown) => {
      const i = queue.findIndex((q) => q.id === h);
      if (i >= 0) queue.splice(i, 1);
    },
    /** Fire the next waiting timer and say how long it waited. */
    runNext: () => {
      const q = queue.shift();
      q?.fn();
      return q?.ms;
    },
  };
}

function setup(opts: { server?: ReturnType<typeof fakeServer>; storage?: ReturnType<typeof memoryStorage> } = {}) {
  const fake = opts.server ?? fakeServer();
  let n = 0;
  const store = createSynthStore(psyTemplate(() => FIXED), { uid: () => `ui-key-${++n}`, now: () => 1000 + n });
  const clock = fakeClock();
  const storage = opts.storage ?? memoryStorage({ [LAST_SONG_KEY]: "song-fake" });
  const sync = createSync({ store, api: fake.api, storage, schedule: clock.schedule, cancel: clock.cancel, uid: () => `sync-key-${++n}` });
  return { ...fake, store, clock, storage, sync };
}

const bpmOf = (song: Song) => song.tempo[0]!.bpm;
const badge = (s: ReturnType<typeof setup>) => saveBadge(s.store.getState());

// ---------- opening a song ----------

describe("opening the Synth tab", () => {
  it("opens the last song from the server", async () => {
    const s = setup();
    s.server.editElsewhere(150); // the saved song is at r1 and 150 BPM
    await s.sync.start();
    const state = s.store.getState();
    expect(state.sync).toBe("server");
    expect(state.song.id).toBe("song-fake");
    expect(bpmOf(state.song)).toBe(150);
    expect(state.savedRevision).toBe(1);
    expect(badge(s)).toEqual({ kind: "saved", text: "saved r1" });
    expect(state.notice).toBeUndefined();
  });

  it("on first run makes a song from the psy template, in one envelope, and remembers its id", async () => {
    const s = setup({ server: fakeServer(undefined), storage: memoryStorage() });
    await s.sync.start();
    const state = s.store.getState();
    expect(s.server.created).toBe(1);
    expect(s.server.received).toHaveLength(1);
    expect(s.server.received[0]!.source).toBe("ui");
    expect(state.sync).toBe("server");
    expect(state.song.id).toBe("song-new1");
    expect(state.song.channels.map((c) => c.id)).toEqual(["kick", "bass", "drums"]);
    expect(state.song.channels[0]!.instrument?.nodes[0]?.module.id).toBe("kick");
    expect(state.song.master.inserts.nodes[0]?.module.id).toBe("limiter");
    expect(state.song.buses.map((b) => b.id)).toEqual(["verb", "delay"]);
    expect(state.song.revision).toBe(1);
    expect(state.savedRevision).toBe(1);
    expect(s.storage.data[LAST_SONG_KEY]).toBe("song-new1");
  });

  it("if the template does not go on, the next load finishes the same song instead of creating another", async () => {
    const s = setup({ server: fakeServer(undefined), storage: memoryStorage() });
    s.server.failBefore = 1; // the create works, the template envelope is lost
    await s.sync.start();
    expect(s.server.created).toBe(1);
    expect(s.store.getState().sync).toBe("memory");
    // The empty song is not the remembered song, but it is not forgotten either.
    expect(s.storage.data[LAST_SONG_KEY]).toBeUndefined();
    expect(s.storage.data[TEMPLATE_PENDING_KEY]).toBe("song-new1");

    await s.sync.start();
    const state = s.store.getState();
    expect(s.server.created).toBe(1); // no second song
    expect(state.sync).toBe("server");
    expect(state.song.id).toBe("song-new1");
    expect(state.song.channels.map((c) => c.id)).toEqual(["kick", "bass", "drums"]);
    expect(s.storage.data[LAST_SONG_KEY]).toBe("song-new1");
    expect(s.storage.data[TEMPLATE_PENDING_KEY]).toBe("");
  });

  it("if the half-made song was deleted meanwhile, the next load starts over with a new one", async () => {
    const s = setup({ server: fakeServer(undefined), storage: memoryStorage() });
    s.server.failBefore = 1;
    await s.sync.start();
    s.server.songs.clear();
    await s.sync.start();
    expect(s.server.created).toBe(2);
    expect(s.store.getState().song.id).toBe("song-new2");
    expect(s.store.getState().song.channels).toHaveLength(3);
  });

  it("makes a new song when the remembered one is gone", async () => {
    const s = setup({ server: fakeServer(undefined), storage: memoryStorage({ [LAST_SONG_KEY]: "song-deleted" }) });
    await s.sync.start();
    expect(s.store.getState().song.id).toBe("song-new1");
    expect(s.storage.data[LAST_SONG_KEY]).toBe("song-new1");
  });

  it("falls back to the in-memory template and says so plainly when the server is unreachable", async () => {
    const s = setup();
    s.server.reachable = false;
    await s.sync.start();
    const state = s.store.getState();
    expect(state.sync).toBe("memory");
    expect(state.song.id).toBe("sketch");
    expect(state.notice).toMatch(/could not be reached/);
    expect(state.notice).toMatch(/only in this page/);
    expect(state.notice).toMatch(/Nothing is saved/);
    expect(badge(s).kind).toBe("unsaved");

    // Editing still works, nothing is queued, nothing is sent.
    expect(state.setChannelVolume("bass", -12)).toBe(true);
    await s.sync.flush();
    expect(s.store.getState().pending).toEqual([]);
    expect(s.server.received).toEqual([]);
  });
});

// ---------- sending ----------

describe("opening another song (the session's openSong)", () => {
  it("loads it, remembers it, and refuses while edits are unsaved", async () => {
    const s = setup();
    const other = { ...template(), id: "song-other", title: "Other" };
    s.server.songs.set(other.id, other);
    await s.sync.start();
    s.server.hold = new Promise(() => {}); // the next send never finishes
    expect(s.store.getState().edit("Tempo", [{ op: "set", field: "tempo", value: [{ beat: 0, bpm: 151 }] }])).toBe(true);
    await expect(s.sync.open("song-other")).rejects.toThrow(/not saved yet/);
    expect(s.store.getState().song.id).toBe("song-fake");

    const t = setup();
    t.server.songs.set(other.id, other);
    await t.sync.start();
    await t.sync.open("song-other");
    expect(t.store.getState().song.id).toBe("song-other");
    expect(t.sync.songId()).toBe("song-other");
    expect(t.storage.data[LAST_SONG_KEY]).toBe("song-other");
    expect(t.store.getState().undoStack).toEqual([]);
  });
});

describe("File → New (the session's newSong)", () => {
  it("makes a song from the psy template, opens it, and remembers it", async () => {
    const s = setup();
    await s.sync.start();
    const id = await s.sync.create("Idea");
    const state = s.store.getState();
    expect(state.song.id).toBe(id);
    expect(state.song.title).toBe("Idea");
    expect(state.song.channels.map((c) => c.id)).toEqual(["kick", "bass", "drums"]);
    expect(state.song.buses.map((b) => b.id)).toEqual(["verb", "delay"]);
    expect(s.storage.data[LAST_SONG_KEY]).toBe(id);
    expect(state.undoStack).toEqual([]);
  });
  it("refuses while edits are unsaved, before anything is created", async () => {
    const s = setup();
    await s.sync.start();
    const before = s.server.created;
    s.server.hold = new Promise(() => {});
    expect(s.store.getState().edit("Tempo", [{ op: "set", field: "tempo", value: [{ beat: 0, bpm: 151 }] }])).toBe(true);
    await expect(s.sync.create()).rejects.toThrow(/not saved yet/);
    expect(s.server.created).toBe(before);
    expect(s.store.getState().song.id).toBe("song-fake");
  });
});

describe("sending edits", () => {
  it("sends the envelopes in order, one at a time, as source ui", async () => {
    const s = setup();
    await s.sync.start();
    const { setChannelVolume, setChannelPan, setTempo } = s.store.getState();
    setChannelVolume("bass", -12);
    setChannelPan("bass", 0.25);
    setTempo(150);
    await s.sync.flush();

    expect(s.server.received.map((e) => e.baseRevision)).toEqual([0, 1, 2]);
    expect(s.server.received.map((e) => e.label)).toEqual(["Bass volume", "Bass pan", "Tempo 150"]);
    expect(new Set(s.server.received.map((e) => e.source))).toEqual(new Set(["ui"]));
    expect(new Set(s.server.received.map((e) => e.idempotencyKey)).size).toBe(3);
    expect(s.server.maxInFlight).toBe(1);
    const stored = s.server.songs.get("song-fake")!;
    expect(stored.revision).toBe(3);
    expect(bpmOf(stored)).toBe(150);
    expect(s.store.getState().pending).toEqual([]);
    expect(badge(s)).toEqual({ kind: "saved", text: "saved r3" });
  });

  it("says saving… while a send is in flight, then saved", async () => {
    const s = setup();
    await s.sync.start();
    let release!: () => void;
    s.server.hold = new Promise<void>((r) => (release = r));
    s.store.getState().setTempo(150);
    expect(badge(s)).toEqual({ kind: "saving", text: "saving…" });
    // A second edit while the first is in flight waits its turn.
    s.store.getState().setTempo(151);
    expect(s.server.received).toHaveLength(0);
    release();
    await s.sync.flush();
    expect(badge(s)).toEqual({ kind: "saved", text: "saved r2" });
    expect(s.server.received.map((e) => e.label)).toEqual(["Tempo 150", "Tempo 151"]);
  });

  it("on a failed send says unsaved, keeps editing possible, and retries with backoff and the same key", async () => {
    const s = setup();
    await s.sync.start();
    s.server.failBefore = 2;
    s.store.getState().setChannelVolume("bass", -12);
    await s.sync.flush();

    expect(badge(s).kind).toBe("unsaved");
    expect(s.store.getState().saveFailed).toBe(true);
    expect(s.store.getState().pending).toHaveLength(1);
    expect(s.clock.queue.map((q) => q.ms)).toEqual([BACKOFF_MS[0]]);

    // The user keeps working while the server is away.
    expect(s.store.getState().setChannelPan("bass", 0.5)).toBe(true);
    expect(s.store.getState().song.revision).toBe(2);
    expect(s.store.getState().pending).toHaveLength(2);
    expect(s.clock.queue).toHaveLength(1); // no second timer, no hammering

    // First retry fails again (failBefore was 2): the wait doubles.
    expect(s.clock.runNext()).toBe(BACKOFF_MS[0]);
    await s.sync.flush();
    expect(badge(s).kind).toBe("unsaved");
    expect(s.clock.queue.map((q) => q.ms)).toEqual([BACKOFF_MS[1]]);

    // Second retry gets through, and so does the edit made in the meantime.
    expect(s.clock.runNext()).toBe(BACKOFF_MS[1]);
    await s.sync.flush();
    expect(badge(s)).toEqual({ kind: "saved", text: "saved r2" });
    expect(s.server.received.map((e) => e.label)).toEqual(["Bass volume", "Bass pan"]);
    expect(s.clock.queue).toEqual([]);
    expect(s.store.getState().saveFailed).toBe(false);
  });

  it("does not apply an edit twice when the response was lost", async () => {
    const s = setup();
    await s.sync.start();
    s.server.failAfter = 1; // the server applies it, the page never hears
    s.store.getState().setTempo(150);
    await s.sync.flush();
    expect(badge(s).kind).toBe("unsaved");
    expect(s.server.songs.get("song-fake")!.revision).toBe(1);

    s.clock.runNext();
    await s.sync.flush();
    // Same idempotency key: the server replayed it instead of applying again.
    expect(s.server.received.map((e) => e.idempotencyKey)[0]).toBe(s.server.received[1]!.idempotencyKey);
    expect(s.server.songs.get("song-fake")!.revision).toBe(1);
    expect(badge(s)).toEqual({ kind: "saved", text: "saved r1" });
  });

  it("after a server restart forgot its keys, a retry of an edit it had applied is saved quietly: no notice, undo kept", async () => {
    const s = setup();
    await s.sync.start();
    s.server.failAfter = 1; // the server applies the edit, the page never hears
    s.store.getState().setTempo(150);
    await s.sync.flush();
    expect(s.server.songs.get("song-fake")!.revision).toBe(1);
    s.server.seen.clear(); // the server restarted: the idempotency key is unknown now

    s.clock.runNext();
    await s.sync.flush();

    const state = s.store.getState();
    expect(s.server.received).toHaveLength(2); // it was sent again and answered 409
    expect(s.server.songs.get("song-fake")!.revision).toBe(1); // applied once
    expect(state.notice).toBeUndefined();
    expect(state.pending).toEqual([]);
    expect(state.undoStack).toHaveLength(1); // the page kept its own copy and history
    expect(bpmOf(state.song)).toBe(150);
    expect(badge(s)).toEqual({ kind: "saved", text: "saved r1" });
    expect(s.clock.queue).toEqual([]);
  });

  it("still says the edit was lost when the server's copy does not contain it", async () => {
    const s = setup();
    await s.sync.start();
    s.server.editElsewhere(160); // the server is at r1 with a different tempo
    s.store.getState().setTempo(150); // the page's own r1
    await s.sync.flush();
    expect(s.store.getState().notice).toMatch(/Your last edit was not applied/);
    expect(bpmOf(s.store.getState().song)).toBe(160);
  });

  it("sends undo and redo as envelopes too", async () => {
    const s = setup();
    await s.sync.start();
    s.store.getState().setTempo(150);
    await s.sync.flush();
    s.store.getState().undo();
    await s.sync.flush();
    expect(bpmOf(s.server.songs.get("song-fake")!)).toBe(145);
    s.store.getState().redo();
    await s.sync.flush();
    expect(bpmOf(s.server.songs.get("song-fake")!)).toBe(150);
    expect(s.server.received.map((e) => e.label)).toEqual(["Tempo 150", "Undo: Tempo 150", "Redo: Tempo 150"]);
    expect(new Set(s.server.received.map((e) => e.source))).toEqual(new Set(["ui"]));
    expect(s.server.songs.get("song-fake")!.revision).toBe(3);
    expect(badge(s).text).toBe("saved r3");
  });

  it("sends an agent's envelope as source agent, undoable, and refuses a stale agent base without touching the server", async () => {
    const s = setup();
    await s.sync.start();
    const tempo = (bpm: number) => ({ op: "set" as const, field: "tempo" as const, value: [{ beat: 0, bpm }] });
    const ok = s.store.getState().commitEnvelope({ baseRevision: 0, idempotencyKey: "agent-key-0001", commands: [tempo(160)], label: "Faster" }, "agent");
    expect(ok).toEqual({ ok: true, revision: 1, changes: 1 });
    await s.sync.flush();
    expect(s.server.received.map((e) => [e.source, e.idempotencyKey, e.label])).toEqual([["agent", "agent-key-0001", "Faster"]]);
    expect(s.store.getState().log.at(-1)!.source).toBe("agent");

    const stale = s.store.getState().commitEnvelope({ baseRevision: 0, idempotencyKey: "agent-key-0002", commands: [tempo(170)] }, "agent");
    expect(stale.ok).toBe(false);
    await s.sync.flush();
    expect(s.server.received).toHaveLength(1);
    expect(bpmOf(s.server.songs.get("song-fake")!)).toBe(160);

    // An agent edit can be undone like any other.
    s.store.getState().undo();
    await s.sync.flush();
    expect(bpmOf(s.server.songs.get("song-fake")!)).toBe(145);
  });
});

// ---------- conflicts ----------

describe("when the song changed elsewhere", () => {
  it("a 409 reloads the server's copy, tells the user, and does not overwrite", async () => {
    const s = setup();
    await s.sync.start();
    s.server.editElsewhere(150); // an agent edits the song: server r1
    s.store.getState().setChannelVolume("bass", -9); // the page still thinks it is at r0
    await s.sync.flush();

    const state = s.store.getState();
    const stored = s.server.songs.get("song-fake")!;
    // The server was not overwritten: still the agent's r1, and the page's edit was not applied.
    expect(stored.revision).toBe(1);
    expect(stored.channels.find((c) => c.id === "bass")!.volDb).toBe(BASS_DB);
    // The page now shows the server's copy.
    expect(state.song.revision).toBe(1);
    expect(bpmOf(state.song)).toBe(150);
    expect(state.song.channels.find((c) => c.id === "bass")!.volDb).toBe(BASS_DB);
    expect(state.pending).toEqual([]);
    expect(state.undoStack).toEqual([]);
    expect(state.notice).toMatch(/changed somewhere else/);
    expect(state.notice).toMatch(/reloaded at r1/);
    expect(badge(s)).toEqual({ kind: "saved", text: "saved r1" });
    expect(s.clock.queue).toEqual([]);

    // And the page carries on from there.
    s.store.getState().setChannelVolume("bass", -9);
    await s.sync.flush();
    expect(s.server.songs.get("song-fake")!.revision).toBe(2);
  });

  it("a 422 from the server also reloads instead of retrying forever", async () => {
    const s = setup();
    await s.sync.start();
    // The server refuses this envelope (say it runs different rules).
    const original = s.api.apply;
    s.api.apply = async () => {
      throw new RejectedError("That change would break the song", []);
    };
    s.store.getState().setTempo(150);
    await s.sync.flush();
    s.api.apply = original;
    expect(s.store.getState().notice).toMatch(/refused/);
    expect(s.store.getState().song.revision).toBe(0);
    expect(bpmOf(s.store.getState().song)).toBe(145);
    expect(s.store.getState().pending).toEqual([]);
  });

  it("if the song was deleted on the server, the page keeps it in memory and says so", async () => {
    const s = setup();
    await s.sync.start();
    s.server.songs.clear();
    s.store.getState().setTempo(150);
    await s.sync.flush();
    expect(s.store.getState().sync).toBe("memory");
    expect(s.store.getState().notice).toMatch(/gone from the server/);
  });

  it("refresh picks up a change made elsewhere while nothing is unsaved", async () => {
    const s = setup();
    await s.sync.start();
    s.server.editElsewhere(150);
    await s.sync.refresh();
    expect(s.store.getState().song.revision).toBe(1);
    expect(bpmOf(s.store.getState().song)).toBe(150);
    expect(s.store.getState().notice).toMatch(/changed somewhere else/);
  });

  it("refresh leaves alone a page that has unsaved edits", async () => {
    const s = setup();
    await s.sync.start();
    s.server.failBefore = 99;
    s.store.getState().setTempo(151);
    await s.sync.flush();
    s.server.editElsewhere(150);
    await s.sync.refresh();
    expect(bpmOf(s.store.getState().song)).toBe(151);
    expect(s.store.getState().pending).toHaveLength(1);
  });
});

// ---------- the page side of the agent bridge ----------

function fakeHost() {
  const calls: string[] = [];
  const host: BridgeHost = {
    play: () => void calls.push("play"),
    stop: () => void calls.push("stop"),
    panic: () => void calls.push("panic"),
    seek: (b) => void calls.push(`seek ${b}`),
    stats: () => ({ state: "idle" }),
    appliedValue: async () => undefined,
    observe: async (ms) => ({ verdict: "silent", peakDb: null, rmsDb: null, underrunsBefore: 0, underrunsAfter: 0, positionBeat: 0, playing: false, contextState: "running", ms }),
    songGet: () => ({ revision: 0 }),
    songInspect: (from, to) => ({ from, to }),
    songApply: (e) => (calls.push(`apply ${e.idempotencyKey}`), { ok: true, revision: e.baseRevision + 1, changes: 1 }),
    songUndo: () => ({ ok: false, error: "Nothing to undo." }),
    songRedo: () => ({ ok: false, error: "Nothing to redo." }),
    controls: () => [{ id: "transport.play", value: "Play" }],
    surface: () => [],
    find: () => [],
    open: async () => ({ ok: true }),
    act: async () => ({ ok: true }),
  } as BridgeHost;
  return { host, calls };
}

describe("the page-side verb handler", () => {
  it("returns engine read-back and represents an unavailable parameter as null", async () => {
    const { host } = fakeHost();
    host.appliedValue = async (key, param) => key === "bass/inst" && param === "cutoff" ? 1234 : undefined;
    const handle = createBridgeHandler(host);
    expect(await handle({ id: "value", verb: "engine.applied", args: { key: "bass/inst", param: "cutoff" } })).toEqual({ id: "value", ok: true, result: { value: 1234 } });
    expect(await handle({ id: "missing", verb: "engine.applied", args: { key: "missing", param: "cutoff" } })).toEqual({ id: "missing", ok: true, result: { value: null } });
  });
  it("refuses a verb that is not on the list, before it touches the host", async () => {
    const { host, calls } = fakeHost();
    const handle = createBridgeHandler(host);
    for (const verb of ["generate_music", "song.generate", "judge_takes", "export_asset", "fetch", "eval", "engine.setMaster", "toString", "__proto__"]) {
      const r = await handle({ id: "1", verb, args: {} });
      expect(r).toMatchObject({ id: "1", ok: false });
      expect((r as { error: string }).error).toMatch(/not a bridge verb/);
    }
    expect(calls).toEqual([]);
  });

  it("handles every verb on the list, and only those", async () => {
    const { host, calls } = fakeHost();
    host.liveReadings = () => ({ schema: "listen.live/v1", status: "off", readings: null });
    const handle = createBridgeHandler(host);
    const args: Record<string, object> = {
      "transport.seek": { beat: 8 },
      "engine.observe": { ms: 200 },
      "engine.applied": { key: "bass/inst", param: "cutoff" },
      "song.inspect": { from: 0, to: 8 },
      "song.apply": { baseRevision: 0, idempotencyKey: "agent-key-0001", commands: [{ op: "set", field: "tempo", value: [{ beat: 0, bpm: 150 }] }] },
      "ui.find": { words: "bass cutoff" },
      "ui.open": { id: "c:transport.play" },
      "ui.act": { id: "c:transport.play", action: { type: "click" } },
    };
    for (const verb of BRIDGE_VERBS) {
      const r = await handle({ id: verb, verb, args: args[verb] ?? {} });
      expect(r?.id).toBe(verb);
      // Undo and redo answer "Nothing to undo" as a refusal; everything else succeeds.
      expect(r?.ok, verb).toBe(verb === "song.undo" || verb === "song.redo" ? false : true);
    }
    expect(calls).toEqual(["play", "stop", "seek 8", "panic", "apply agent-key-0001"]);
  });

  it("refuses bad arguments and commands that are not in the synth Command schema", async () => {
    const { host, calls } = fakeHost();
    const handle = createBridgeHandler(host);
    expect(await handle({ id: "a", verb: "transport.seek", args: { beat: "soon" } })).toMatchObject({ ok: false });
    expect(await handle({ id: "b", verb: "engine.observe", args: { ms: 60_000 } })).toMatchObject({ ok: false });
    expect(await handle({ id: "c", verb: "transport.play", args: { url: "https://example.com" } })).toMatchObject({ ok: false });
    expect(await handle({ id: "d", verb: "song.apply", args: { baseRevision: 0, idempotencyKey: "agent-key-0002", commands: [{ op: "generate", prompt: "x" }] } })).toMatchObject({ ok: false });
    expect(calls).toEqual([]);
  });

  it("answers a repeated song.apply key with the first result instead of a second edit", async () => {
    const { host, calls } = fakeHost();
    const handle = createBridgeHandler(host);
    const args = { baseRevision: 3, idempotencyKey: "agent-key-0003", commands: [{ op: "set", field: "tempo", value: [{ beat: 0, bpm: 150 }] }] };
    const first = await handle({ id: "1", verb: "song.apply", args });
    const again = await handle({ id: "2", verb: "song.apply", args });
    expect(first).toEqual({ id: "1", ok: true, result: { revision: 4, changes: 1, replayed: false } });
    expect(again).toEqual({ id: "2", ok: true, result: { revision: 4, changes: 1, replayed: true } });
    expect(calls).toEqual(["apply agent-key-0003"]);
  });

  it("turns a host refusal or a throw into an error reply, and ignores messages that are not requests", async () => {
    const { host } = fakeHost();
    host.play = () => {
      throw new Error("The audio has not started.");
    };
    const handle = createBridgeHandler(host);
    expect(await handle({ id: "1", verb: "transport.play", args: {} })).toEqual({ id: "1", ok: false, error: "The audio has not started." });
    expect(await handle({ id: "2", verb: "song.undo", args: {} })).toEqual({ id: "2", ok: false, error: "Nothing to undo." });
    expect(await handle("hello")).toBeUndefined();
    expect(await handle(null)).toBeUndefined();
    expect(await handle({ verb: "transport.play" })).toBeUndefined();
  });

  it("measures levels: silence is null, never -Infinity", () => {
    const silent = measureLevels([new Float32Array(2048)]);
    expect(silent).toEqual({ peakDb: null, rmsDb: null, verdict: "silent" });
    expect(JSON.stringify(silent)).not.toMatch(/Infinity|null.*null.*sounding/);

    const tone = Float32Array.from({ length: 4800 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48000));
    const heard = measureLevels([tone]);
    expect(heard.verdict).toBe("sounding");
    expect(heard.peakDb).toBeCloseTo(-6, 0);
    expect(heard.rmsDb).toBeCloseTo(-9, 0);

    // A whisper of noise far below audibility still counts as silent.
    const hiss = measureLevels([Float32Array.from({ length: 2048 }, () => 1e-5)]);
    expect(hiss.verdict).toBe("silent");
    expect(hiss.peakDb).toBeCloseTo(-100, 0);
    expect(measureLevels([]).verdict).toBe("silent");
  });
});

// ---------- the page's socket (lock 3) ----------

function fakeSocket() {
  const sent: string[] = [];
  const socket: SocketLike & { closedWith?: number } = {
    sent,
    send: (d: string) => void sent.push(d),
    close: (code?: number) => void (socket.closedWith = code),
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  } as never;
  return { socket, sent };
}

function bridgeSetup() {
  const state = createStore<BridgeState>()(() => ({ enabled: false, connected: false, available: "unknown", handled: 0, note: undefined }));
  const sockets: ReturnType<typeof fakeSocket>[] = [];
  const clock = fakeClock();
  const { host } = fakeHost();
  const client = createBridgeClient({
    url: () => "ws://127.0.0.1:5174/api/dev/bridge",
    handle: createBridgeHandler(host),
    makeSocket: () => {
      const f = fakeSocket();
      sockets.push(f);
      return f.socket;
    },
    schedule: clock.schedule,
    cancel: clock.cancel,
    state,
  });
  return { state, sockets, clock, client };
}

describe("agent control (the Dev panel switch)", () => {
  it("is off on every page load: the real store starts disabled and nothing reads a saved setting", () => {
    expect(bridgeStore.getState().enabled).toBe(false);
    expect(bridgeStore.getState().connected).toBe(false);
  });

  it("is off and connects to nothing until the user switches it on", () => {
    const b = bridgeSetup();
    expect(b.state.getState().enabled).toBe(false);
    expect(b.sockets).toHaveLength(0);
    b.client.disable(); // switching off when already off is harmless
    expect(b.sockets).toHaveLength(0);
  });

  it("connects when switched on, answers a command over the socket, and closes when switched off", async () => {
    const b = bridgeSetup();
    b.client.enable();
    expect(b.sockets).toHaveLength(1);
    const { socket, sent } = b.sockets[0]!;
    socket.onopen?.({});
    expect(b.state.getState().connected).toBe(true);

    socket.onmessage?.({ data: JSON.stringify({ id: "x1", verb: "transport.seek", args: { beat: 4 } }) });
    socket.onmessage?.({ data: JSON.stringify({ id: "x2", verb: "generate_music", args: {} }) });
    await new Promise((r) => setTimeout(r, 0));
    expect(sent.map((m) => JSON.parse(m)).sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: "x1", ok: true, result: { ok: true, beat: 4 } },
      { id: "x2", ok: false, error: expect.stringMatching(/not a bridge verb/) },
    ]);
    expect(b.state.getState().handled).toBe(2);

    b.client.disable();
    expect((socket as { closedWith?: number }).closedWith).toBe(1000);
    expect(b.state.getState()).toMatchObject({ enabled: false, connected: false });
    expect(b.clock.queue).toEqual([]);
  });

  it("reconnects after an unexpected close while on, but not after being switched off", () => {
    const b = bridgeSetup();
    b.client.enable();
    b.sockets[0]!.socket.onclose?.({ code: 1006 });
    expect(b.state.getState().connected).toBe(false);
    expect(b.clock.queue).toHaveLength(1);
    b.clock.runNext();
    expect(b.sockets).toHaveLength(2);
    b.client.disable();
    expect(b.clock.queue).toEqual([]);
    expect(b.sockets).toHaveLength(2);
  });

  it("switches itself off when another tab takes over (close code 4001)", () => {
    const b = bridgeSetup();
    b.client.enable();
    b.sockets[0]!.socket.onclose?.({ code: REPLACED });
    expect(b.state.getState().enabled).toBe(false);
    expect(b.state.getState().note).toMatch(/Another Synth tab/);
    expect(b.clock.queue).toEqual([]);
  });
});
