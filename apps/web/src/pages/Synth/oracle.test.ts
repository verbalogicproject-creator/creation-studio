// The Oracle's page side: the grid derived from the song (memoised), the play-state store, the session seam and the eight bridge actions.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { moduleSpec, type NodeAddress } from "@creation-studio/synth";
import { EMPTY_PLAY, ORACLE_ACTIONS } from "@creation-studio/plugin-ui/instruments/oracle";
import { createStore } from "zustand/vanilla";
import { createOraclePlayStore, gridView, oracleHost, NO_ORACLE_SESSION, onOracleWindows, oracleSession, setOracleSession, type OracleSession } from "./oracle.ts";
import { studioBridge } from "./pluginbridge.ts";
import { createSynthStore } from "./store.ts";
import { addOracleTrackCommands } from "./addtrack.ts";
import { psyTemplate } from "./template.ts";

const spec = moduleSpec("oracle", JSON.parse(readFileSync(new URL("../../../public/wam/oracle/descriptor.json", import.meta.url), "utf8")));
const asset = (id: string) => ({ id, provider: "ace-step" });
const STEMS = Object.fromEntries(["drums", "bass", "other", "vocals", "nodrums"].map((k) => [k, asset(`s-${k}`)]));

/** A song with one Oracle ("oracle1") holding a ready cell with stems, a ready cell without, and a queued one. */
function withOracle() {
  const store = createSynthStore(psyTemplate(() => "2026-10-14T00:00:00.000Z"));
  store.getState().edit("Add", addOracleTrackCommands(store.getState().song));
  store.getState().commitQuiet("cells", [
    { op: "add", coll: "oracle/oracle1/cells", item: { id: "c1", row: "drums", col: 0, status: "ready", asset: asset("a1"), lengthBeats: 32, stems: STEMS, recipe: { engine: "ace-turbo", bars: 8 } } },
    { op: "add", coll: "oracle/oracle1/cells", item: { id: "c2", row: "bass", col: 1, status: "ready", asset: asset("a2"), lengthBeats: 16 } },
    { op: "add", coll: "oracle/oracle1/cells", item: { id: "c3", row: "lead", col: 2, status: "queued" } },
  ]);
  return store;
}
const address: NodeAddress = { owner: { kind: "channel", id: "oracle1" }, patch: "instrument", node: "inst" };
function fakeSession() {
  const calls: unknown[][] = [];
  const rec = (n: string) => (...a: unknown[]) => { calls.push([n, ...a]); return true; };
  const session: OracleSession = { launch: rec("launch"), stop: rec("stop"), scene: rec("scene"), keys: rec("keys"), arm: rec("arm"), warmUp: rec("warmUp"), reroll: rec("reroll") };
  return { session, calls };
}
const bridgeOf = (store = withOracle(), session = fakeSession()) => ({ store, ...session, b: studioBridge(address, spec, { store, oracle: session.session }) });

describe("the grid view", () => {
  it("trims the song's grid to what the face draws", () => {
    const s = withOracle().getState().song;
    const g = gridView(s.oracle[0]!);
    expect(g.rows.map((r) => r.id)).toEqual(["drums", "bass", "lead", "atmos", "vox", "fx"]);
    expect(g.quantize).toBe("bar");
    expect(g.cells.find((c) => c.id === "c1")).toMatchObject({ row: "drums", col: 0, status: "ready", view: "full", hasStems: true, bars: 8, note: "ace-turbo, 8 bars" });
    expect(g.cells.find((c) => c.id === "c2")).toMatchObject({ hasStems: false, bars: 4 });
    expect(g.cells.find((c) => c.id === "c3")).toMatchObject({ status: "queued" });
    expect(g.keysCell).toBeUndefined();
  });
});

describe("the host", () => {
  it("memoises the grid per song entry and the play state per store value", () => {
    const store = withOracle(), play = createOraclePlayStore(), host = oracleHost("oracle1", { store, play });
    const g = host.grid();
    expect(host.grid()).toBe(g);
    expect(host.play()).toBe(EMPTY_PLAY);
    // A change elsewhere in the song keeps the same grid object.
    store.getState().setChannelVolume("bass", -9);
    expect(host.grid()).toBe(g);
    store.getState().edit("q", [{ op: "update", coll: "oracle", id: "oracle1", patch: { quantize: "beat" } }]);
    expect(host.grid()).not.toBe(g);
    expect(host.grid().quantize).toBe("beat");
    const view = { ...EMPTY_PLAY, generating: true };
    play.set("oracle1", view);
    expect(host.play()).toBe(view);
    expect(host.play()).toBe(view);
  });
  it("is empty for a channel with no Oracle", () => {
    const host = oracleHost("nope", { store: withOracle(), play: createOraclePlayStore() });
    expect(host.grid().cells).toEqual([]);
    expect(host.play()).toBe(EMPTY_PLAY);
  });
  it("tells subscribers about this channel's grid and play changes only", () => {
    const store = withOracle(), play = createOraclePlayStore(), host = oracleHost("oracle1", { store, play });
    const fn = vi.fn(), off = host.subscribe(fn);
    store.getState().setChannelVolume("bass", -9);
    expect(fn).not.toHaveBeenCalled();
    store.getState().commitQuiet("cell", [{ op: "update", coll: "oracle/oracle1/cells", id: "c3", patch: { status: "failed", error: "No GPU." } }]);
    expect(fn).toHaveBeenCalledTimes(1);
    play.set("other", EMPTY_PLAY);
    expect(fn).toHaveBeenCalledTimes(1);
    play.set("oracle1", { ...EMPTY_PLAY, warming: true });
    expect(fn).toHaveBeenCalledTimes(2);
    off();
    play.set("oracle1", EMPTY_PLAY);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("the session seam", () => {
  it("accepts nothing by default and forwards to an installed session", () => {
    expect(NO_ORACLE_SESSION.launch("o", "c")).toBe(false);
    expect(oracleSession.warmUp("o")).toBe(false);
    const { session, calls } = fakeSession();
    const previous = setOracleSession(session);
    try {
      expect(oracleSession.launch("o", "c1")).toBe(true);
      expect(oracleSession.scene("o", 2, "s3")).toBe(true);
      expect(calls).toEqual([["launch", "o", "c1"], ["scene", "o", 2, "s3"]]);
    } finally { setOracleSession(previous); }
    expect(oracleSession.launch("o", "c")).toBe(false);
  });
});

describe("the bridge's Oracle actions", () => {
  it("knows all nine names", () => {
    expect(ORACLE_ACTIONS).toHaveLength(9);
  });
  it("oracle-view updates the cell's stem as one undo step; no stems, no change", () => {
    const { store, b } = bridgeOf();
    const base = store.getState().undoStack.length;
    expect(b.bridge.action("oracle-view", { cell: "c1", view: "drums" })).toBe(true);
    expect(store.getState().song.oracle[0]!.cells.find((c) => c.id === "c1")!.view).toBe("drums");
    expect(store.getState().undoStack.length).toBe(base + 1);
    expect(b.bridge.action("oracle-view", { cell: "c2", view: "bass" })).toBe(false);
    expect(b.bridge.action("oracle-view", { cell: "ghost", view: "full" })).toBe(false);
    expect(b.bridge.action("oracle-view", { cell: "c1", view: "tuba" })).toBe(false);
    store.getState().undo();
    expect(store.getState().song.oracle[0]!.cells.find((c) => c.id === "c1")!.view).toBe("full");
  });
  it("oracle-quantize updates the grid", () => {
    const { store, b, calls } = bridgeOf();
    expect(b.bridge.action("oracle-quantize", { quantize: "4bars" })).toBe(true);
    expect(store.getState().song.oracle[0]!.quantize).toBe("4bars");
    expect(b.bridge.action("oracle-quantize", { quantize: "never" })).toBe(false);
    expect(calls).toEqual([]);
  });
  it("oracle-keys edits the grid's keys and tells the session; null turns it off", () => {
    const { store, b, calls } = bridgeOf();
    expect(b.bridge.action("oracle-keys", { cell: "c1" })).toBe(true);
    expect(store.getState().song.oracle[0]!.keys).toEqual({ cell: "c1" });
    expect(calls).toEqual([["keys", "oracle1", "c1"]]);
    expect(b.bridge.action("oracle-keys", { cell: "c3" })).toBe(false);
    expect(b.bridge.action("oracle-keys", { cell: "ghost" })).toBe(false);
    expect(b.bridge.action("oracle-keys", { cell: null })).toBe(true);
    expect(store.getState().song.oracle[0]!.keys).toBeNull(); // null, not absent: it survives the JSON trip to the server
    expect(calls.at(-1)).toEqual(["keys", "oracle1", null]);
    // Off again: nothing to change, still accepted.
    const steps = store.getState().undoStack.length;
    expect(b.bridge.action("oracle-keys", { cell: null })).toBe(true);
    expect(store.getState().undoStack.length).toBe(steps);
  });
  it("the engine and server actions go to the session with the channel, and refuse bad payloads", () => {
    const { b, calls } = bridgeOf();
    expect(b.bridge.action("oracle-reroll", { cell: "c1" })).toBe(true);
    expect(b.bridge.action("oracle-reroll", {})).toBe(false);
    expect(b.bridge.action("oracle-launch", { cell: "c1" })).toBe(true);
    expect(b.bridge.action("oracle-stop", { row: "drums" })).toBe(true);
    expect(b.bridge.action("oracle-scene", { col: 3, scene: "s4" })).toBe(true);
    expect(b.bridge.action("oracle-scene", { col: 3 })).toBe(true);
    expect(b.bridge.action("oracle-arm", { armed: true })).toBe(true);
    expect(b.bridge.action("oracle-warm-up", {})).toBe(true);
    expect(calls).toEqual([["reroll", "oracle1", "c1"], ["launch", "oracle1", "c1"], ["stop", "oracle1", "drums"], ["scene", "oracle1", 3, "s4"], ["scene", "oracle1", 3, undefined], ["arm", "oracle1", true], ["warmUp", "oracle1"]]);
    expect(b.bridge.action("oracle-launch", {})).toBe(false);
    expect(b.bridge.action("oracle-scene", { col: 99 })).toBe(false);
    expect(b.bridge.action("oracle-arm", { armed: "yes" })).toBe(false);
    expect(b.bridge.action("oracle-nope", {})).toBe(false);
  });
  it("without a session the engine actions are refused (the face says so)", () => {
    const store = withOracle();
    const b = studioBridge(address, spec, { store });
    expect(b.bridge.action("oracle-launch", { cell: "c1" })).toBe(false);
    expect(b.bridge.action("oracle-warm-up", {})).toBe(false);
  });
  it("other modules refuse the oracle actions", () => {
    const store = createSynthStore(psyTemplate());
    const lite = moduleSpec("proeq", JSON.parse(readFileSync(new URL("../../../public/wam/proeq/descriptor.json", import.meta.url), "utf8")));
    const b = studioBridge({ owner: { kind: "channel", id: "kick" }, patch: "instrument", node: "inst" }, lite, { store });
    expect(b.bridge.action("oracle-warm-up", {})).toBe(false);
  });
});


describe("Oracle session installation", () => {
  it("after the session module loads, launch posts to an attached fake transport and lights wait for audible frames", async () => {
    vi.useFakeTimers();
    const audio = createStore<{ status: "ready"; playing: boolean }>()(() => ({ status: "ready", playing: true }));
    vi.doMock("./audio.ts", async () => ({
      ...await vi.importActual<typeof import("./audio.ts")>("./audio.ts"),
      useAudio: audio, startAudio: async () => true, play: () => audio.setState({ playing: true }),
      onAudioStop: () => () => {}, wantArm: vi.fn(), releaseArm: vi.fn(),
    }));
    const { synthStore } = await import("./store.ts");
    const before = synthStore.getState(), previous = setOracleSession();
    synthStore.getState().loadSong(withOracle().getState().song, { sync: "memory" });
    const { setOracleTransport, onOracleState, oracleClock } = await import("./session.ts");
    let frame = 0;
    let feed!: (state: import("@creation-studio/synth/browser").OracleState) => void;
    const off = vi.fn(), transport = {
      oracle: vi.fn(), monitorOracle: vi.fn(), audibleFrame: () => frame, appliedValue: async () => 0,
      onOracleState: (fn: typeof feed) => { feed = fn; return off; },
    };
    const { oracleHostFor, oraclePlay } = await import("./oracle.ts");
    let close = () => {};
    const recorder = vi.fn(), offRecorder = onOracleState(recorder);
    try {
      setOracleTransport(transport, 48000);
      close = oracleHostFor("oracle1").subscribe(() => {});
      expect(transport.monitorOracle).toHaveBeenLastCalledWith("oracle1");
      expect(await oracleSession.launch("oracle1", "c1")).toBe(true);
      expect(transport.oracle).toHaveBeenLastCalledWith({ oracle: "oracle1", kind: "launch", cell: "c1" });
      feed({ type: "oracle-state", oracle: "oracle1", key: "oracle1/inst", kind: "launch", requestedFrame: 4800, frame: 4800,
        playing: [{ row: "drums", cell: "c1", asset: "a1", view: "full", startFrame: 4800, fromFrame: 4800, endFrame: null, srcIn: 0, srcOut: 2, rate: 1, semitones: 0 }] });
      expect(oraclePlay.getState().byChannel.oracle1?.playing).toEqual([]);
      expect(oraclePlay.getState().byChannel.oracle1?.pending).toEqual(["c1"]);
      expect(recorder).toHaveBeenCalledTimes(1);
      frame = 52800; await vi.advanceTimersByTimeAsync(20);
      expect(oraclePlay.getState().byChannel.oracle1?.playing).toEqual([{ row: "drums", cell: "c1", progress: 0.5 }]);
      expect(oracleClock()).toEqual({ frame, sampleRate: 48000 });
      feed({ type: "oracle-state", oracle: "oracle1", key: "oracle1/inst", kind: "reset", requestedFrame: 96000, frame: 96000, playing: [] });
      expect(oraclePlay.getState().byChannel.oracle1?.playing).toHaveLength(1);
      frame = 96000; await vi.advanceTimersByTimeAsync(20);
      expect(oraclePlay.getState().byChannel.oracle1?.playing).toEqual([]);
      expect(await oracleSession.stop("oracle1", "drums")).toBe(true);
      expect(transport.oracle).toHaveBeenLastCalledWith({ oracle: "oracle1", kind: "stop", row: "drums" });
      expect(await oracleSession.scene("oracle1", 1)).toBe(true);
      expect(transport.oracle).toHaveBeenLastCalledWith({ oracle: "oracle1", kind: "scene", col: 1 });
      expect(await oracleSession.keys("oracle1", "c1")).toBe(true);
      expect(await oracleSession.keys("oracle1", null)).toBe(true);
      expect(await oracleSession.arm("oracle1", true)).toBe(true);
      expect(oraclePlay.getState().byChannel.oracle1?.armed).toBe(true);
      expect(await oracleSession.arm("oracle1", false)).toBe(true);
      expect(oraclePlay.getState().byChannel.oracle1?.armed).toBe(false);
      close();
      expect(transport.monitorOracle).toHaveBeenLastCalledWith(null);
      audio.setState({ playing: false });
      expect(oraclePlay.getState().byChannel.oracle1).toBeUndefined();
      setOracleTransport();
      expect(off).toHaveBeenCalledTimes(1);
      await expect(oracleSession.launch("oracle1", "c1")).rejects.toThrow("transport attachment is missing");
    } finally {
      close(); offRecorder(); setOracleTransport(); setOracleSession(previous);
      synthStore.setState(before); vi.doUnmock("./audio.ts"); vi.useRealTimers();
    }
  });
  it("counts mounted faces and keeps another face open when one unsubscribes", () => {
    const calls: string[][] = [];
    const off = onOracleWindows((channels) => calls.push([...channels]));
    const host = oracleHost("oracle1", { store: withOracle() });
    const a = host.subscribe(() => {}), b = host.subscribe(() => {});
    a(); a();
    expect(calls.at(-1)).toEqual(["oracle1"]);
    b();
    expect(calls.at(-1)).toEqual([]);
    off();
  });
});
