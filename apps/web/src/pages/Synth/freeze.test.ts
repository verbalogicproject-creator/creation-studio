import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Channel, FrozenState, Song, SongObject, channelFreezeHash, freezeStatus, frozenState, setFreezeCommand, type FreezeChannel } from "@creation-studio/synth";
import { createSynthStore } from "./store.ts";
import { freezeMenu, freezeTrack, unfreezeTrack } from "./freeze.tsx";
import { runFreeze } from "./freezeApi.ts";
import { psyTemplate } from "./template.ts";
import type { ExportFetch } from "./exportApi.ts";

afterEach(() => vi.restoreAllMocks());
function fixture() {
  const s = psyTemplate(), c = s.channels.find((c) => c.id === "bass")!;
  (c as FreezeChannel).frozen = { asset: { id: "freeze-asset", provider: "local-synth", sensitive: false, retention: "keep" },
    hash: channelFreezeHash(s, "bass"), endBeat: 64, seconds: 30 };
  return s;
}

describe("freeze menu and command contract", () => {
  it("unfreeze is one undo step; the inverse restores the asset, patch and notes on a local extended fixture", () => {
    // ONLY this fixture's validator includes the coordinator-requested field. Production
    // schemas are unchanged; this verifies the real command/store/undo path after handover.
    const localSong = SongObject.extend({ channels: z.array(Channel.extend({ frozen: FrozenState.nullable().default(null) })) });
    vi.spyOn(Song, "safeParse").mockImplementation((input) => localSong.safeParse(input) as ReturnType<typeof Song.safeParse>);
    const s = localSong.parse(fixture()), store = createSynthStore(s), before = structuredClone(s.channels);
    unfreezeTrack("bass", store);
    expect(store.getState().error).toBeUndefined();
    expect(store.getState().undoStack).toHaveLength(1);
    expect(frozenState(store.getState().song.channels.find((c) => c.id === "bass"))).toBeUndefined();
    expect(freezeStatus(store.getState().song, "bass")).toBe("live");
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().song.channels).toEqual(before);
    expect(store.getState().redo()).toBe(true);
    expect(freezeStatus(store.getState().song, "bass")).toBe("live");
    expect(store.getState().edit("Freeze again", [setFreezeCommand("bass", frozenState(before.find((c) => c.id === "bass"))!)])).toBe(true);
    // The requested null default also makes the FIRST freeze's inverse survive JSON/journal replay.
    expect(JSON.parse(JSON.stringify(store.getState().undoStack.at(-1)!.commands))).toEqual([setFreezeCommand("bass", null)]);
    expect(setFreezeCommand("bass", null)).toMatchObject({ op: "update", coll: "channels", patch: { frozen: null } });
  });
  it("shows Unfreeze while fresh and Refreeze with a plain stale reason after a note edit", () => {
    const s = fixture(), store = createSynthStore(s);
    expect(freezeMenu("bass", store).map((i) => i.label)).toEqual(["Unfreeze"]);
    const changed = structuredClone(s), p = changed.patterns.find((p) => p.kind === "midi")!;
    if (p.kind === "midi") p.notes.bass![0]!.pitch++;
    store.setState({ song: changed });
    expect(freezeMenu("bass", store).map((i) => i.label)).toEqual(["Refreeze", "Unfreeze"]);
    expect(freezeMenu("bass", store)[0]!.hint).toContain("Live processing");
  });
  it("does not discard freeze state through the current schema or queue a job before the schema handover", async () => {
    const store = createSynthStore(psyTemplate()), fetchSpy = vi.spyOn(globalThis, "fetch");
    await freezeTrack("bass", store);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(store.getState().undoStack).toHaveLength(0);
  });
});

describe("freeze render job client", () => {
  it("follows job progress, then reads the asset manifest", async () => {
    const s = fixture(), frozen = frozenState(s.channels.find((c) => c.id === "bass"))!, progress: number[] = [], urls: string[] = [];
    const job = { id: "job-test", kind: "freeze", songId: s.id, revision: s.revision, options: { freezeChannel: "bass" }, status: "queued", createdAt: "x", progress: 0 };
    const replies = [job, { ...job, status: "running", progress: 0.6 }, { ...job, status: "done", progress: 1 }, frozen];
    const fetcher: ExportFetch = async (url) => { urls.push(url); return { ok: true, status: 200, json: async () => replies.shift() }; };
    expect(await runFreeze(s, "bass", (job) => progress.push(job.progress), fetcher, async () => {})).toEqual(frozen);
    expect(progress).toEqual([0, 0.6, 1]);
    expect(urls.at(-1)).toBe(`/api/songs/${s.id}/freeze/job-test`);
  });
  it("uses a failed job's plain error and never applies a stale manifest", async () => {
    const s = fixture(), job = { id: "job-test", kind: "freeze", songId: s.id, revision: s.revision, options: { freezeChannel: "bass" }, status: "failed", createdAt: "x", error: "Not enough disk space." };
    const failed: ExportFetch = async () => ({ ok: true, status: 200, json: async () => job });
    await expect(runFreeze(s, "bass", () => {}, failed)).rejects.toThrow("Not enough disk space.");
    let n = 0;
    const stale: ExportFetch = async () => ({ ok: true, status: 200, json: async () => n++ ? { ...frozenState(s.channels.find((c) => c.id === "bass")), hash: "0".repeat(64) } : { ...job, status: "done" } });
    await expect(runFreeze(s, "bass", () => {}, stale)).rejects.toThrow("The track changed");
  });
});
