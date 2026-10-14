import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Workspace, type WindowState } from "@creation-studio/synth";
vi.mock("react", async (actual) => ({ ...await actual<typeof import("react")>(), ...(await import("../../pages/page-test-support.ts")).hooks }));
vi.mock("../../pages/Synth/store.ts", async (actual) => {
  const module = await actual<typeof import("../../pages/Synth/store.ts")>();
  return { ...module, useSynth: (select: Parameters<typeof module.useSynth>[0]) => select(module.synthStore.getState()) };
});
vi.mock("../../pages/Synth/samples.ts", () => ({ forgetSample: vi.fn(), ensureSample: vi.fn(async () => {}) }));
vi.mock("./sample.ts", () => ({ droppedSample: vi.fn(async () => ({ name: "Dropped clap", asset: { id: "pack-clap", provider: "pack", licence: "unknown" } })) }));
vi.mock("./memory.ts", async (actual) => {
  const module = await actual<typeof import("./memory.ts")>();
  return { ...module, memoryFor: (...args: Parameters<typeof module.memoryFor>) => {
    const memory = module.memoryFor(...args);
    return { ...memory, tool: Object.assign((select: (s: ReturnType<typeof memory.tool.getState>) => unknown) => select(memory.tool.getState()), memory.tool) };
  } };
});
import { elements, renderPage, resetPage } from "../../pages/page-test-support.ts";
import { synthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { workspaceStore } from "../workspace.ts";
import { DRAG_MIME, type DragPayload } from "../registry.ts";
import { PlaylistWindow, RackWindow } from "../windows/editors.tsx";
import { PlaylistView } from "../../pages/Synth/parts/PlaylistView.tsx";
import { RackView } from "../../pages/Synth/parts/RackView.tsx";
import { droppedSample } from "./sample.ts";
import { addTrackCommands } from "../../pages/Synth/addtrack.ts";
const win: WindowState = { id: "editor-handlers", type: "rack", ref: { kind: "song" }, x: 0, y: 0, w: 760, h: 520, z: 1, maximised: false, minimised: false, detached: false };
const event = (payload: DragPayload) => ({ preventDefault: vi.fn(), stopPropagation: vi.fn(), dataTransfer: { types: [DRAG_MIME], getData: () => JSON.stringify(payload) } });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
beforeEach(() => { synthStore.getState().loadSong(psyTemplate(), { sync: "memory" }); workspaceStore.getState().load(Workspace.parse({})); vi.clearAllMocks(); });
afterEach(resetPage);
describe("editor window handlers (no DOM)", () => {
  it("connects the playlist's actual Open callback to the correct window ref", () => {
    const tree = renderPage(() => PlaylistWindow({ window: { ...win, type: "playlist" } }));
    const view = elements(tree).find((el) => el.type === PlaylistView)!;
    view.props.onOpen({ kind: "drums", pattern: "roll", channel: "drums", lane: "L1", block: "b1" });
    expect(workspaceStore.getState().windows.at(-1)).toMatchObject({ type: "steps", ref: { kind: "pattern", id: "roll" } });
  });
  it("drops a pattern through the playlist's mounted callback as one edit", () => {
    const tree = renderPage(() => PlaylistWindow({ window: { ...win, type: "playlist" } }));
    const view = elements(tree).find((el) => el.type === PlaylistView)!;
    const drop = event({ kind: "pattern", pattern: "roll" });
    view.props.onPatternDrop(drop, 69.5, "L1");
    expect(synthStore.getState().song.lanes[0]!.blocks.at(-1)?.start).toBe(68);
    expect(synthStore.getState().undoStack).toHaveLength(1); expect(drop.stopPropagation).toHaveBeenCalled();
  });
  it("opens a rack instrument through workspaceStore without replacing the rack", () => {
    const tree = renderPage(() => RackWindow({ window: win }));
    const rack = elements(tree).find((el) => el.type === RackView)!;
    rack.props.onOpenInstrument("bass");
    expect(workspaceStore.getState().windows.at(-1)).toMatchObject({ type: "instrument", ref: { kind: "channel", id: "bass" } });
  });
  it("adds an instrument from a rack drop and refuses effects in the notice line", async () => {
    const tree = renderPage(() => RackWindow({ window: win }));
    await elements(tree)[0]!.props.onDrop(event({ kind: "module", module: "fm", version: "0.1.0", category: "instrument" }));
    expect(synthStore.getState().song.channels.at(-1)?.instrument?.nodes[0]?.module.id).toBe("fm");
    expect(synthStore.getState().undoStack).toHaveLength(1);
    await elements(tree)[0]!.props.onDrop(event({ kind: "module", module: "comp", version: "0.1.0", category: "effect" }));
    expect(synthStore.getState().notice).toContain("instrument or a Sound"); expect(synthStore.getState().undoStack).toHaveLength(1);
  });
  it("adds the Sample Synth home lane without a clip and opens Samples", async () => {
    const page = () => renderPage(() => RackWindow({ window: win }));
    await elements(page())[0]!.props.onDrop(event({ kind: "module", module: "samplesynth", version: "0.1.0", category: "instrument" }));
    const channel = synthStore.getState().song.channels.at(-1)!;
    expect(channel.instrument!.nodes[0]!.module.id).toBe("samplesynth");
    expect(synthStore.getState().song.lanes.find((l) => l.channel === channel.id)?.blocks).toHaveLength(0);
    expect(workspaceStore.getState().windows.at(-1)).toMatchObject({ type: "samples", ref: { kind: "channel", id: channel.id } });
  });
  it("loads a pack file on a Drum Kit pad through the sample resolver in one edit", async () => {
    const tree = renderPage(() => RackWindow({ window: win }));
    const rack = elements(tree).find((el) => el.type === RackView)!;
    const channel = synthStore.getState().song.channels.find((c) => c.id === "drums")!;
    const pads = rack.props.rowExtra(channel);
    const pad = elements(pads).filter((el) => el.type === "button")[2]!;
    pad.props.onDrop(event({ kind: "pack-file", pack: "p1", path: "clap.wav", midi: false })); await settle();
    expect(droppedSample).toHaveBeenCalledWith({ kind: "pack-file", pack: "p1", path: "clap.wav", midi: false });
    expect(synthStore.getState().undoStack).toHaveLength(1);
    const instrument = synthStore.getState().song.channels.find((c) => c.id === "drums")!.instrument!;
    expect((instrument.nodes[0]!.state.data.pads as { asset: { id: string } }[])[2]!.asset.id).toBe("pack-clap");
  });
  it("loads a sample on the actual Sample Synth row and preserves its playback settings", async () => {
    const store = synthStore.getState();
    store.edit("Add sampler", addTrackCommands(store.song, "samplesynth", { sample: { id: "original", provider: "library" } })!);
    const tree = renderPage(() => RackWindow({ window: win }));
    const rack = elements(tree).find((el) => el.type === RackView)!;
    const channel = synthStore.getState().song.channels.at(-1)!;
    rack.props.onRowDrop(channel, event({ kind: "sample", asset: "pack-clap" })); await settle();
    const after = synthStore.getState();
    expect(after.undoStack).toHaveLength(2);
    expect(after.song.channels.at(-1)!.instrument!.nodes[0]!.state.data).toMatchObject({ root: 60, loop: "off", sample: { id: "pack-clap", provider: "pack", licence: "unknown" } });
    after.undo(); expect(synthStore.getState().song.channels.at(-1)!.instrument!.nodes[0]!.state.data.sample).toMatchObject({ id: "original" });
  });
  it("refuses concurrent drops and refuses to edit a different song after asynchronous loading", async () => {
    let finish!: (value: Awaited<ReturnType<typeof droppedSample>>) => void;
    vi.mocked(droppedSample).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const tree = renderPage(() => RackWindow({ window: win }));
    const rack = elements(tree).find((el) => el.type === RackView)!;
    const channel = synthStore.getState().song.channels.find((c) => c.id === "drums")!;
    const pad = elements(rack.props.rowExtra(channel)).filter((el) => el.type === "button")[0]!;
    const drop = event({ kind: "sample", asset: "pack-clap" });
    pad.props.onDrop(drop); pad.props.onDrop(drop);
    expect(synthStore.getState().notice).toContain("Wait"); expect(droppedSample).toHaveBeenCalledTimes(1);
    synthStore.getState().loadSong({ ...psyTemplate(), id: "other-song" }, { sync: "memory" });
    finish({ name: "Clap", asset: { id: "pack-clap", provider: "pack" } }); await settle();
    expect(synthStore.getState().undoStack).toHaveLength(0); expect(synthStore.getState().notice).toContain("song changed");
  });
  it("refuses a MIDI pack file before loading it", () => {
    const tree = renderPage(() => RackWindow({ window: win }));
    const rack = elements(tree).find((el) => el.type === RackView)!;
    const channel = synthStore.getState().song.channels.find((c) => c.id === "drums")!;
    rack.props.onRowDrop(channel, event({ kind: "pack-file", pack: "p1", path: "notes.mid", midi: true }));
    expect(droppedSample).not.toHaveBeenCalled(); expect(synthStore.getState().notice).toContain("MIDI"); expect(synthStore.getState().undoStack).toHaveLength(0);
  });
});
