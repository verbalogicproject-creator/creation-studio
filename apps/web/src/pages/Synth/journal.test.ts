import { describe, expect, it } from "vitest";
import { applyEnvelope, SONG_SCHEMA_VERSION, type Song, type JournalEntry } from "@creation-studio/synth";
import { memoryJournal } from "./journal.ts";
import { createSync, LAST_SONG_KEY } from "./sync.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";
import type { SongApi, ApplyReply } from "./songApi.ts";

function setup() {
  let song: Song = { ...psyTemplate(), id: "journal-song" };
  const initial = song;
  let calls = 0;
  const seen = new Map<string, ApplyReply>();
  const api: SongApi = {
    async list() { return []; }, async create() { return song; }, async get() { return song; },
    async applied(_id, keys) { return keys.filter((k) => seen.has(k)); },
    async branch(_id, _revision, title) { song = { ...initial, id: "journal-branch", revision: 0, title: title! }; return song; },
    async apply(_id, envelope) {
      calls++;
      const old = seen.get(envelope.idempotencyKey);
      if (old) return { ...old, replayed: true };
      const r = applyEnvelope(song, envelope); song = r.song;
      const reply = { revision: r.revision, changes: r.changes, inverse: r.inverse, problems: r.problems, replayed: false };
      seen.set(envelope.idempotencyKey, reply); return reply;
    },
  };
  const journal = memoryJournal();
  const entry: JournalEntry = { songId: song.id, songFormat: SONG_SCHEMA_VERSION, baseRevision: song.revision, idempotencyKey: "journal-edit-1", envelope: { baseRevision: song.revision, idempotencyKey: "journal-edit-1", source: "ui", commands: [{ op: "set", field: "title", value: "Recovered tune" }] }, label: "Name tune", at: "2026-10-11T12:00:00Z" };
  const store = createSynthStore();
  const sync = createSync({ store, api, journal, storage: { get: (k) => k === LAST_SONG_KEY ? initial.id : null, set() {} } });
  return { journal, entry, store, sync, api, getSong: () => song, calls: () => calls, move: () => { song = { ...song, revision: song.revision + 1 }; } };
}
describe("durable recovery", () => {
  it("replays unsent edits after a tab reload", async () => {
    const f = setup(); await f.journal.put(f.entry); await f.sync.start();
    expect(f.getSong().title).toBe("Recovered tune"); expect(f.calls()).toBe(1); expect(await f.journal.list(f.entry.songId)).toEqual([]); f.sync.stop();
  });
  it("removes an already applied edit without another apply", async () => {
    const f = setup(); await f.journal.put(f.entry); await f.api.apply(f.entry.songId, f.entry.envelope as Parameters<SongApi["apply"]>[1]); await f.sync.start();
    expect(f.calls()).toBe(1); expect(await f.journal.list(f.entry.songId)).toEqual([]); f.sync.stop();
  });
  it("branches a moved song and recovers every edit", async () => {
    const f = setup(); await f.journal.put(f.entry); f.move(); await f.sync.start();
    expect(f.getSong().id).toBe("journal-branch"); expect(f.getSong().title).toBe("Recovered tune"); expect(f.store.getState().notice).toContain("original song was kept"); expect(await f.journal.list(f.entry.songId)).toEqual([]); f.sync.stop();
  });
  it("moves a sequence to one branch and sends every edit in order", async () => {
    const f = setup();
    await f.journal.put(f.entry);
    await f.journal.put({ ...f.entry, baseRevision: f.entry.baseRevision + 1, idempotencyKey: "journal-edit-2", envelope: { ...f.entry.envelope, baseRevision: f.entry.baseRevision + 1, idempotencyKey: "journal-edit-2", commands: [{ op: "set", field: "tempo", value: [{ beat: 0, bpm: 151 }] }] } });
    f.move(); await f.sync.start();
    expect(f.calls()).toBe(2); expect(f.getSong().title).toBe("Recovered tune"); expect(f.getSong().tempo[0]?.bpm).toBe(151); expect(await f.journal.list()).toEqual([]); f.sync.stop();
  });
  it("keeps a failed branch entry and still applies the later readable entries", async () => {
    const f = setup(); await f.journal.put(f.entry);
    await f.journal.put({ ...f.entry, baseRevision: 1, idempotencyKey: "broken-edit-key", envelope: { broken: true } });
    await f.journal.put({ ...f.entry, baseRevision: 2, idempotencyKey: "later-edit-key", envelope: { ...f.entry.envelope, baseRevision: 2, idempotencyKey: "later-edit-key", commands: [{ op: "set", field: "tempo", value: [{ beat: 0, bpm: 153 }] }] } });
    f.move(); await f.sync.start();
    expect(f.calls()).toBe(2); expect(f.getSong().tempo[0]?.bpm).toBe(153);
    const kept = await f.journal.list(); expect(kept).toHaveLength(1); expect(kept[0]?.idempotencyKey).toBe("broken-edit-key"); expect(kept[0]?.envelope.recoveryError).toContain("could not be read"); f.sync.stop();
  });
  it("keeps every entry readable when the branch cannot be saved", async () => {
    const f = setup(); await f.journal.put(f.entry); f.move();
    f.api.branch = async () => { throw new Error("The disk could not save the recovered song."); };
    await f.sync.start(); expect(await f.journal.list()).toHaveLength(1); expect(f.calls()).toBe(0); expect(f.store.getState().notice).toContain("recovered song"); f.sync.stop();
  });
  it("keeps older-format entries readable and refuses to send", async () => {
    const f = setup(); await f.journal.put({ ...f.entry, songFormat: 1 }); await f.sync.start();
    expect(f.calls()).toBe(0); expect(await f.journal.list(f.entry.songId)).toHaveLength(1); expect(f.store.getState().notice).toContain("Older edits"); f.sync.stop();
  });
  it("does not send when the journal cannot commit", async () => {
    const f = setup(); await f.sync.start(); f.journal.put = async () => { throw new Error("disk full"); };
    f.store.getState().setTempo(150); await new Promise((r) => setTimeout(r, 10));
    expect(f.calls()).toBe(0); expect(f.store.getState().saveFailed).toBe(true); f.sync.stop();
  });
});
