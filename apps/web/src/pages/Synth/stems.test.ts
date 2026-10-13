import { describe, expect, it } from "vitest";
import { applyCommands, type Command } from "@creation-studio/synth";
import { placeStemsCommand, stemSource, stemsPrefix } from "./stems.ts";
import { runStems } from "./stemsApi.ts";
import { psyTemplate } from "./template.ts";

const song = () => applyCommands(psyTemplate(), [
  { op: "add", coll: "channels", item: { id: "a1", name: "Take", kind: "audio" } },
  { op: "add", coll: "patterns", item: { id: "ap", kind: "audio", name: "Take", lengthBeats: 8, asset: { id: "take1" }, channel: "a1" } },
  { op: "add", coll: "lanes", item: { id: "LA", name: "Take", blocks: [] } },
  { op: "add", coll: "lanes/LA/blocks", item: { id: "ab", pattern: "ap", start: 0, length: 8, offset: 0, muted: false } },
] as Command[]).song;

const res = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });
const ref = (id: string) => ({ id, provider: "demucs", sensitive: false, retention: "keep" as const });

describe("stems", () => {
  it("finds the take under an audio block only", () => {
    const s = song();
    expect(stemSource(s, "LA", "ab")).toEqual({ asset: "take1" });
    expect(stemSource(s, "LA", "none")).toBeUndefined();
  });
  it("places the stems in one envelope, original muted", () => {
    const s = song();
    const cmd = placeStemsCommand(s, "LA", "ab", { drums: ref("d"), bass: ref("b") });
    expect(cmd).toMatchObject({ op: "place_stems", muteOriginal: true, idPrefix: stemsPrefix(s) });
    const after = applyCommands(s, [cmd]).song;
    expect(after.channels.length).toBe(s.channels.length + 2);
    expect(after.lanes.find((l) => l.id === "LA")!.blocks[0]!.muted).toBe(true);
    // a second split gets a new prefix
    expect(stemsPrefix(after)).not.toBe(stemsPrefix(s));
  });
  it("polls until done and reports progress", async () => {
    const calls: string[] = [];
    let n = 0;
    const f = async (url: string, init?: { method: string }) => {
      calls.push(`${init?.method} ${url}`);
      if (url === "/api/gpu/stems") return res({ job: "j1" });
      if (url === "/api/gpu/stems/j1") return res(++n < 3 ? { status: "running" } : { status: "done", stems: { drums: ref("d") } });
      return res({ id: "j1", progress: 0.5, stage: "separating" });
    };
    const seen: number[] = [];
    const stems = await runStems("take1", { two: "vocals", onProgress: (p) => seen.push(p.progress) }, f, async () => {});
    expect(Object.keys(stems)).toEqual(["drums"]);
    expect(seen).toEqual([0.5, 0.5, 1]);
    expect(calls[0]).toBe("POST /api/gpu/stems");
  });
  it("returns cached stems at once, and fails in plain words", async () => {
    expect(Object.keys(await runStems("t", {}, async () => res({ stems: { vocals: ref("v") } })))).toEqual(["vocals"]);
    const f = async (url: string) => (url === "/api/gpu/stems" ? res({ job: "j" }) : res({ status: "failed", error: "Out of memory." }));
    await expect(runStems("t", {}, f, async () => {})).rejects.toThrow("Out of memory.");
    await expect(runStems("t", {}, async () => { throw new Error("net"); })).rejects.toThrow("did not answer");
  });
});
