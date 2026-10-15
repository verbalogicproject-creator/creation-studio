import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyCommands, Sound, Workspace, type Command } from "@creation-studio/synth";
vi.mock("../../pages/Synth/session.ts", () => ({
  session: { armSelected: vi.fn(), stretchFallbacks: vi.fn(() => ({ count: 0, latest: [] })), open: vi.fn(async () => {}), stats: () => ({ latencyMs: undefined, aheadMs: undefined, underruns: 0, state: "stopped" }) },
  useSession: (key: string) => ({ title: "Browser checks", save: "saved", saveText: "Saved" })[key],
}));
vi.mock("../../pages/Synth/store.ts", async (actual) => {
  const module = await actual<typeof import("../../pages/Synth/store.ts")>();
  return { ...module, useSynth: (select: Parameters<typeof module.useSynth>[0]) => select(module.synthStore.getState()) };
});
vi.mock("../workspace.ts", async (actual) => {
  const module = await actual<typeof import("../workspace.ts")>();
  return { ...module, useWorkspace: (select: Parameters<typeof module.useWorkspace>[0]) => select(module.workspaceStore.getState()) };
});
vi.mock("../../pages/Synth/parts/TransportBar.tsx", () => ({ TransportBar: () => <div>Transport</div> }));
import Desk from "../Desk.tsx";
import { bodyFor, registeredBodies } from "../bodies.ts";
import { WINDOWS, type DragPayload } from "../registry.ts";
import { selectChannel, selectClip } from "../selection.ts";
import { workspaceStore } from "../workspace.ts";
import { synthStore } from "../../pages/Synth/store.ts";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { useRoll } from "../../pages/Synth/rollui.ts";
import { useDroll } from "../../pages/Synth/drollui.ts";
import { createEditorMemory, editorSubject, memoryFor } from "./memory.ts";
import { commitDrop, openEditorTarget } from "./actions.ts";
import { playlistDropPlan, rackDropPlan, rackDropReason, sampleDropPlan, sampleDropReason, type DropPlan } from "./drops.ts";
import { isDeskCommandKey } from "./keys.ts";
import { Choice, choiceOptions } from "./Choice.tsx";
import { RollView, StampContent } from "../../pages/Synth/parts/RollView.tsx";
import { DrumRoll } from "../../pages/Synth/parts/DrumRoll.tsx";
const song = () => psyTemplate(() => "2026-10-11T12:00:00Z");
const commands = (plan: DropPlan): Command[] => { if ("problem" in plan) throw new Error(plan.problem); return plan.commands; };
const payloads: DragPayload[] = [
  { kind: "module", category: "instrument", module: "fm", version: "0.1.0" },
  { kind: "module", category: "effect", module: "comp", version: "0.1.0" },
  { kind: "module", category: "modulator", module: "lfo", version: "0.1.0" },
  { kind: "sound", sound: "fm-test", module: "fm" },
  { kind: "preset", preset: "p1", module: "fm" },
  { kind: "pattern", pattern: "roll" },
  { kind: "sample", asset: "hit" },
  { kind: "pack-file", pack: "p1", path: "clap.wav", midi: false },
  { kind: "pack-file", pack: "p1", path: "line.mid", midi: true },
  { kind: "song", song: "s1", title: "Other song" },
  { kind: "node", address: { owner: { kind: "channel", id: "bass" }, patch: "instrument", node: "inst" } },
];
beforeEach(() => { synthStore.getState().loadSong(song(), { sync: "memory" }); workspaceStore.getState().load(Workspace.parse({})); });
describe("built editor windows", () => {
  it("renders every built body inside Desk for the check-song shape", () => {
    selectClip("L1", "b1");
    for (const definition of WINDOWS.filter((win) => win.status === "built")) {
      expect(bodyFor(definition.type)).toBeDefined();
      workspaceStore.getState().open(definition.type);
    }
    expect(registeredBodies().sort()).toEqual(WINDOWS.filter((win) => win.status === "built").map((win) => win.type).sort());
    selectChannel("drums");
    const markup = renderToStaticMarkup(<Desk onBack={() => {}} />);
    for (const type of ["playlist", "roll", "steps", "rack"]) expect(markup).toContain(`desk-editor-${type}`);
    expect(markup).toContain('data-ctl="roll.grid"');
    expect(markup).toContain('data-ctl="droll.grid"');
    expect(markup).toContain('data-ctl="channel.bass"');
    expect(markup).toContain("cs-project-root");
  });
  it.each(["roll", "drums"] as const)("opens and focuses the %s editor with the pattern ref and channel", (kind) => {
    const open = vi.spyOn(workspaceStore.getState(), "open");
    const target = { kind, pattern: "roll", channel: "bass", lane: "L1", block: "b1" };
    const id = openEditorTarget(target);
    expect(open).toHaveBeenCalledWith(kind === "drums" ? "steps" : "roll", { kind: "pattern", id: "roll" });
    const win = workspaceStore.getState().windows.find((w) => w.id === id)!;
    expect(memoryFor(song(), win).roll.getState()).toMatchObject({ pattern: "roll", channel: "bass", block: "b1" });
    expect(openEditorTarget(target)).toBe(id);
    expect(workspaceStore.getState().focused).toBe(id);
    open.mockRestore();
  });
  it("keeps independent editor memories, reuses the roll window and leaves phone memory alone", () => {
    const phone = useRoll.getState(), drums = useDroll.getState();
    const a = createEditorMemory(song(), { kind: "pattern", id: "roll" }), b = createEditorMemory(song(), { kind: "channel", id: "bass" });
    a.roll.setState({ selected: ["n1"], channel: "kick", view: { x: 2, y: 3, ppb: 70, rowPx: 18 } });
    a.steps.setState({ row: "kick", page: 2 });
    expect(b.roll.getState().selected).toEqual([]); expect(b.roll.getState().channel).toBe("bass");
    expect(b.steps.getState().page).toBe(0); expect(useRoll.getState()).toBe(phone); expect(useDroll.getState()).toBe(drums);
    const id1 = workspaceStore.getState().open("roll", { kind: "pattern", id: "roll" });
    const id2 = workspaceStore.getState().open("roll", { kind: "channel", id: "bass" });
    expect(id1).toBe(id2);
    expect(editorSubject(song(), { kind: "channel", id: "bass" })).toEqual({ pattern: "roll", channel: "bass" });
  });
  it("uses desk choices for all editor selectors while phone markup keeps its native controls", () => {
    const memory = createEditorMemory(song(), { kind: "channel", id: "drums" });
    const desk = renderToStaticMarkup(<><RollView tools memory={memory.roll} Select={Choice} /><DrumRoll tools memory={memory.steps} rollMemory={memory.roll} Select={Choice} /><StampContent memory={memory.roll} Select={Choice} /></>);
    expect(desk).not.toContain("<select"); expect(desk).toContain('aria-haspopup="listbox"');
    expect(renderToStaticMarkup(<RollView tools />)).toContain("<select");
    expect(choiceOptions(<><option value="a">First</option><option value="b" disabled>Second</option></>)).toEqual([{ value: "a", label: "First", disabled: false }, { value: "b", label: "Second", disabled: true }]);
  });
});
describe("drop acceptance and one-step edits", () => {
  it.each(payloads)("checks rack payload $kind", (payload) => {
    const accepted = payload.kind === "sound" || payload.kind === "module" && payload.category === "instrument";
    expect(rackDropReason(payload) === undefined).toBe(accepted);
  });
  it.each(payloads)("checks sample payload $kind on a pad and Sample Synth row", (payload) => {
    const original = song();
    const sampler = applyCommands(original, commands(rackDropPlan(original, { kind: "module", module: "fm", version: "0.1.0", category: "instrument" }))).song;
    sampler.channels.at(-1)!.instrument!.nodes[0]!.module.id = "samplesynth";
    const accepted = payload.kind === "sample" || payload.kind === "pack-file" && !payload.midi;
    expect(sampleDropReason(original, { channel: "drums", pad: 3 }, payload) === undefined).toBe(accepted);
    expect(sampleDropReason(sampler, { channel: sampler.channels.at(-1)!.id }, payload) === undefined).toBe(accepted);
    expect(sampleDropReason(original, { channel: "bass" }, payload)).toBeTruthy();
  });
  it.each(payloads)("checks playlist payload $kind", (payload) => {
    const plan = playlistDropPlan(song(), payload, 69, "L1");
    expect("commands" in plan).toBe(payload.kind === "pattern" || payload.kind === "module" && payload.category === "instrument");
  });
  it("places a block at the pointer's bar, refuses overlap and invalid subjects", () => {
    const original = song(), payload = { kind: "pattern", pattern: "roll" } as const;
    const result = applyCommands(original, commands(playlistDropPlan(original, payload, 69.75, "L1"))).song;
    expect(result.lanes[0]!.blocks.at(-1)).toMatchObject({ pattern: "roll", start: 68, length: 4 });
    for (const plan of [playlistDropPlan(original, payload, 0, "L1"), playlistDropPlan(original, payload, NaN, "L1"), playlistDropPlan(original, payload, 70, undefined), playlistDropPlan(original, { kind: "pattern", pattern: "gone" }, 70, "L1")]) expect(plan).toHaveProperty("problem");
  });
  it("adds a complete Sound and its track in one envelope and one undo", () => {
    const sound = Sound.parse({ schemaVersion: 1, id: "fm-test", name: "Bell", module: { id: "fm", version: "0.1.0" }, params: { feedback: 0.25 }, tags: [], origin: "factory", created: "2026-10-11T12:00:00Z" });
    const before = synthStore.getState().song;
    expect(commitDrop(rackDropPlan(before, { kind: "sound", sound: sound.id, module: "fm" }, sound))).toBe(true);
    const after = synthStore.getState();
    expect(after.song.channels.at(-1)?.instrument?.nodes[0]?.state.params.feedback).toBe(0.25);
    expect(after.undoStack).toHaveLength(1); expect(after.log).toHaveLength(1);
    expect(after.undo()).toBe(true); expect(synthStore.getState().song.channels).toEqual(before.channels);
    expect(synthStore.getState().song.patterns).toEqual(before.patterns);
  });
  it("preserves sample attribution and pad settings, with exactly one undo step", () => {
    const before = synthStore.getState().song;
    const sample = { asset: { id: "pack-clap", provider: "pack", licence: "unknown", parentAsset: "original" }, name: "Clap" };
    expect(commitDrop(sampleDropPlan(before, { channel: "drums", pad: 3 }, { kind: "sample", asset: "pack-clap" }, sample))).toBe(true);
    const after = synthStore.getState();
    const node = after.song.channels.find((c) => c.id === "drums")!.instrument!.nodes[0]!;
    expect((node.state.data.pads as unknown[])[2]).toEqual(sample);
    expect(node.state.params).toEqual(before.channels.find((c) => c.id === "drums")!.instrument!.nodes[0]!.state.params);
    expect(after.undoStack).toHaveLength(1); after.undo(); expect(synthStore.getState().song.channels).toEqual(before.channels);
  });
  it("writes refusals to the desk notice without changing song or history", () => {
    const before = synthStore.getState().song;
    expect(commitDrop({ problem: "Choose a Drum Kit pad." })).toBe(false);
    expect(synthStore.getState().notice).toBe("Choose a Drum Kit pad.");
    expect(synthStore.getState().song).toBe(before); expect(synthStore.getState().undoStack).toHaveLength(0);
    expect(sampleDropReason(before, { channel: "drums", pad: 9 }, { kind: "sample", asset: "hit" })).toBeTruthy();
    expect(rackDropReason(undefined)).toBeTruthy();
  });
});
describe("editor key ownership", () => {
  it.each(["z", "y", "s", "o", "n"])("reserves Ctrl+%s for the desk", (key) => {
    expect(isDeskCommandKey({ key, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe(true);
  });
  it("reserves play, cables and the palette but leaves editing keys to the editor", () => {
    const event = { key: " ", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
    expect(isDeskCommandKey(event)).toBe(true); expect(isDeskCommandKey({ ...event, key: "c" })).toBe(true);
    expect(isDeskCommandKey({ ...event, key: "p", ctrlKey: true, shiftKey: true })).toBe(true);
    for (const key of ["Delete", "ArrowRight", "Escape", "+"]) expect(isDeskCommandKey({ ...event, key })).toBe(false);
    expect(isDeskCommandKey({ ...event, key: "c", ctrlKey: true })).toBe(false);
  });
});
