// The frozen lists: what the rest of the system (the app, the bridge, MCP, saved songs) relies on.
// A change here is a contract change. Make it on purpose, update this test in the same commit,
// and tell both workers.
import { describe, expect, it } from "vitest";
import { applyEnvelope, COMMAND_SOURCES, Command, Envelope, psyPattern, SONG_SCHEMA_VERSION, Song } from "../src/index.ts";

const song = () => Song.parse({
  schemaVersion: 1, id: "c", title: "Contract", created: "x", updated: "x",
  channels: [{ id: "bass", name: "Bass", kind: "instrument" }],
  patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { bass: psyPattern({ idPrefix: "p" }).bass } }],
});

describe("contract", () => {
  it("keeps the command verbs", () => {
    const verbs = ["set", "add", "remove", "update", "transpose_pattern", "quantize_notes", "split_note", "merge_notes", "update_notes", "commit_take_as_pattern", "make_unique", "apply_sound"];
    // Every verb parses as a command (with the fields it needs), and nothing else does.
    const samples: Record<string, unknown> = {
      set: { op: "set", field: "title", value: "x" },
      add: { op: "add", coll: "channels", item: { id: "a" } },
      remove: { op: "remove", coll: "channels", id: "a" },
      update: { op: "update", coll: "channels", id: "a", patch: {} },
      transpose_pattern: { op: "transpose_pattern", pattern: "p", channel: "c", semitones: 1 },
      quantize_notes: { op: "quantize_notes", pattern: "p", channel: "c", grid: 0.25 },
      split_note: { op: "split_note", pattern: "p", channel: "c", id: "n", at: 1, newId: "m" },
      merge_notes: { op: "merge_notes", pattern: "p", channel: "c", ids: ["a", "b"] },
      apply_sound: { op: "apply_sound", channel: "c", sound: { id: "s", name: "S", module: { id: "psybass", version: "0.3.0" }, created: "x" } },
      update_notes: { op: "update_notes", pattern: "p", channel: "c", notes: [{ id: "n" }] },
      commit_take_as_pattern: { op: "commit_take_as_pattern", pattern: { id: "p", name: "P", lengthBeats: 4 }, channel: "c", notes: [] },
      make_unique: { op: "make_unique", lane: "l", block: "b", newPattern: "p2" },
    };
    expect(Object.keys(samples).sort()).toEqual([...verbs].sort());
    for (const v of verbs) expect(Command.safeParse(samples[v]).success, v).toBe(true);
    expect(Command.safeParse({ op: "generate_music" }).success).toBe(false);
    expect(Command.safeParse({ op: "spend" }).success).toBe(false);
  });
  it("keeps the settable song fields and the collections", () => {
    const fields = ["title", "tempo", "meter", "key", "tuningHz", "swing", "swingSubdivision", "loop", "seed", "master"];
    for (const f of fields) expect(Command.safeParse({ op: "set", field: f, value: 1 }).success, f).toBe(true);
    for (const f of ["id", "revision", "schemaVersion", "created"]) expect(Command.safeParse({ op: "set", field: f, value: 1 }).success, f).toBe(false);
    const colls = ["sections", "patterns", "lanes", "channels", "buses", "automation", "takes", "analyses", "macros", "lanes/L1/blocks", "patterns/P1/notes/bass"];
    for (const c of colls) expect(Command.safeParse({ op: "remove", coll: c, id: "x" }).success, c).toBe(true);
    for (const c of ["ledger", "assets", "../x", "channels/a/secret"]) expect(Command.safeParse({ op: "remove", coll: c, id: "x" }).success, c).toBe(false);
  });
  it("keeps the envelope: revision, idempotency key, source", () => {
    expect(COMMAND_SOURCES).toEqual(["ui", "agent", "midi", "cli", "unknown"]);
    const env = { baseRevision: 0, idempotencyKey: "contract-1", commands: [{ op: "set" as const, field: "swing" as const, value: 0.1 }] };
    expect(Envelope.parse(env).source).toBe("unknown");
    expect(applyEnvelope(song(), { ...env, source: "agent" }).source).toBe("agent");
    expect(() => Envelope.parse({ ...env, source: "robot" })).toThrow();
    expect(() => Envelope.parse({ ...env, idempotencyKey: "short" })).toThrow();
    expect(SONG_SCHEMA_VERSION).toBe(1);
  });
});
