// Chain Canvas compile orchestration: a stale canvas is compiled once per structure and its program recorded quietly; a reply for
// a structure the canvas no longer has is dropped; empty canvases and value-only edits never compile.
import { describe, expect, it, vi } from "vitest";
import { applyCommands, Song, canvasStructureKey, type Command } from "@creation-studio/synth";
import { mountCanvasCompiler, staleCanvases } from "./canvasCompile.ts";

const graph = { nodes: [{ id: "drv", module: { id: "drive", version: "0.1.0" } }], edges: [{ id: "a", kind: "audio", from: { node: "in", port: "out" }, to: { node: "drv", port: "in" } }, { id: "b", kind: "audio", from: { node: "drv", port: "out" }, to: { node: "out", port: "in" } }] };
const song = (data: unknown) => Song.parse({ schemaVersion: 2, id: "s", title: "t", created: "x", updated: "x",
  channels: [{ id: "lead", name: "Lead", kind: "audio", inserts: { nodes: [{ id: "cc1", module: { id: "chaincanvas", version: "0.1.0" }, state: { data } }], edges: [] } }] });
const address = { owner: { kind: "channel" as const, id: "lead" }, patch: "inserts" as const, node: "cc1" };

function store(initial: Song) {
  let state = { song: initial };
  const listeners = new Set<(s: { song: Song }, p: { song: Song }) => void>();
  const quiet = vi.fn((_label: string, commands: Command[]) => { const prev = state; state = { song: applyCommands(state.song, commands).song }; for (const l of listeners) l(state, prev); return true; });
  return {
    quiet,
    set(next: Song) { const prev = state; state = { song: next }; for (const l of listeners) l(state, prev); },
    getState: () => ({ song: state.song, quiet, setNotice: vi.fn() }),
    subscribe(fn: (s: { song: Song }, p: { song: Song }) => void) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
const HASH = "a".repeat(64);

describe("Chain Canvas compile orchestration", () => {
  it("finds stale canvases, skipping empty ones and up-to-date ones", () => {
    expect(staleCanvases(song({ graph: { nodes: [], edges: [] } }))).toEqual([]);
    expect(staleCanvases(song({ graph }))).toEqual([{ address, structure: canvasStructureKey({ graph }) }]);
    expect(staleCanvases(song({ graph, compiled: { hash: HASH, structure: canvasStructureKey({ graph }) } }))).toEqual([]);
  });

  it("compiles once and records the hash quietly", async () => {
    const s = store(song({ graph }));
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ hash: HASH }) }));
    const off = mountCanvasCompiler(s, fetchImpl, 0);
    await vi.waitFor(() => expect(s.quiet).toHaveBeenCalledTimes(1));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect((s.getState().song.channels[0]!.inserts.nodes[0]!.state.data as { compiled: unknown }).compiled).toEqual({ hash: HASH, structure: canvasStructureKey({ graph }) });
    off();
  });

  it("drops a reply for a structure the canvas no longer has", async () => {
    const s = store(song({ graph }));
    let release!: () => void;
    const fetchImpl = vi.fn(() => new Promise<{ ok: boolean; json: () => Promise<unknown> }>((resolve) => { release = () => resolve({ ok: true, json: async () => ({ hash: HASH }) }); }));
    const off = mountCanvasCompiler(s, fetchImpl, 10_000);
    s.set(song({ graph: { nodes: [], edges: [] } })); // the user removed the effect before the compile finished
    release();
    await new Promise((r) => setTimeout(r, 10));
    expect(s.quiet).not.toHaveBeenCalled();
    off();
  });
});
