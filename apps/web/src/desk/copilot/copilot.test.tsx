import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command as SongCommand } from "@creation-studio/synth";
import { psyTemplate } from "../../pages/Synth/template.ts";
import { createSynthStore, synthStore } from "../../pages/Synth/store.ts";
import { CopilotContent, CopilotWindow, findingLabel, promptLimit, receiptTotal } from "../windows/copilot.tsx";
import { COMMANDS, WINDOWS } from "../registry.ts";
import { workspaceStore } from "../workspace.ts";
import { director } from "../../debug/director.ts";
import { START_LOCAL, useLocalModel } from "./localModel.ts";
import { applyPreview, clarifiedRequest, describeCommand, discardPreview, journeyStages, proposeCurrent, useCopilot } from "./model.ts";

const initial = synthStore.getState();
const workspaceInitial = workspaceStore.getState();
const commands = [
  { op: "add_bus" as const, bus: { id: "space-new", name: "Space", kind: "return" as const } },
  { op: "add_bus" as const, bus: { id: "delay-new", name: "Delay", kind: "return" as const } },
];
const receipt = {
  hits: [
    { id: "module::comp", name: "Comp", type: "module", signals: { exact: 1, text: 1, graph: 1 }, rank: 0.049, admitted: true },
    { id: "op::add_bus", name: "add_bus", type: "op", signals: { exact: 0, text: 1, graph: 1 }, rank: 0.031, admitted: true },
    { id: "finding::sidechain-backwards-passes-validator", name: "LABS §71", type: "finding", signals: { exact: 0, text: 1, graph: 1 }, rank: 0.03, admitted: true },
    { id: "param::comp#sidechain_gain", name: "sidechain gain", type: "param", signals: { exact: 0, text: 1, graph: 0 }, rank: 0.015, admitted: true },
  ],
  parts: { rules: 1_150, song: 2_240, modules: 1_020, findings: 310, ops: 760, request: 40 },
  packedIds: ["module::comp", "op::add_bus", "finding::sidechain-backwards-passes-validator"],
  dropped: ["param::comp#sidechain_gain"],
};
const song = psyTemplate();
const success = { commands, explanation: "Add two returns.", receipt, cites: { 0: ["module::comp", "op::add_bus"], 1: ["op::add_bus"] }, songId: song.id, request: "Add returns", baseRevision: song.revision } as any;
const clarify = { kind: "clarify" as const, problem: "Which track, module or parameter do you mean?", candidates: [receipt.hits[0], receipt.hits[3]], songId: song.id, request: "Make it faster", baseRevision: song.revision } as any;
const noop = { kind: "noop" as const, code: "already_done" as const, problem: "Bass already has a Comp in its chain.", receipt, songId: song.id, request: "Put a compressor on bass", baseRevision: song.revision } as any;
const withheld = { kind: "withheld" as const, problem: "Comp has no parameter called sidechain gain.", proposal: { commands, explanation: "The rejected proposal." }, unresolved: ["param::comp#sidechain_gain"], cites: { 0: ["finding::sidechain-backwards-passes-validator", "param::comp#sidechain_gain"] }, findings: ["finding::sidechain-backwards-passes-validator"], receipt, songId: song.id, request: "Duck bass", baseRevision: song.revision } as any;
const refusal = { problem: "Name the track you want to change.", songId: song.id, request: "Make it better", baseRevision: song.revision } as any;

beforeEach(() => {
  director.clear();
  useCopilot.setState({ request: "Add Space", provider: "local", preview: undefined, outcome: undefined, history: [], busy: false, problem: undefined }, true);
  useLocalModel.setState({ calls: 0, health: { state: "off", reason: "Model is down", start: START_LOCAL } }, true);
});
afterEach(() => { synthStore.setState(initial, true); workspaceStore.setState(workspaceInitial, true); vi.unstubAllGlobals(); });

const markup = (outcome: any, preview = false) => renderToStaticMarkup(<CopilotContent health={{ state: "on", start: START_LOCAL }} state={{ ...useCopilot.getState(), outcome, preview: preview ? outcome : undefined }} song={song} saved />);

describe("desk Copilot", () => {
  it("is a single window with a Windows menu command and keeps the request accessible while local Qwen is down", () => {
    expect(WINDOWS.find((window) => window.type === "copilot")).toMatchObject({ multi: false, status: "built" });
    expect(COMMANDS.find((command) => command.id === "window.copilot")).toMatchObject({ menu: "Windows" });
    const html = renderToStaticMarkup(<CopilotWindow />);
    expect(html).toContain("Local model: off"); expect(html).toContain("serve-qwen.sh iq4"); expect(html).toContain('id="copilot-request"'); expect(html).toContain("Ask");
  });

  it("renders each server result shape without a model call", () => {
    const cases: [string, any, boolean, string[]][] = [
      ["proposal", success, true, ["2 changes proposed", "Apply 2 changes", "Comp", "add_bus", "Receipt"]],
      ["clarify", clarify, false, ["Which one do you mean?", "Which track, module or parameter", "Comp"]],
      ["nothing to do", noop, false, ["Nothing to change", "Already done", "Open Comp"]],
      ["withheld", withheld, false, ["Proposal withheld", "LABS §71", "sidechain gain", "Nothing was applied."]],
      ["refusal", refusal, false, ["Could not propose a change", "Name the track you want to change."]],
    ];
    for (const [name, outcome, preview, words] of cases) {
      const html = markup(outcome, preview);
      for (const word of words) expect(html, name).toContain(word);
    }
  });

  it("shows command-derived cite chips beside each proposal step", () => {
    const html = markup(success, true);
    expect(html).toContain("module::comp"); expect(html).toContain("op::add_bus");
    expect((html.match(/desk-copilot-cites/g) ?? [])).toHaveLength(2);
  });

  it("keeps receipt arithmetic and the provider limit pure", () => {
    expect(receiptTotal(receipt)).toBe(5_520);
    expect(promptLimit("local")).toBe(7_900); expect(promptLimit("cloud")).toBe(32_000);
    expect(findingLabel("finding::sidechain-backwards-passes-validator", { id: "sidechain-backwards-passes-validator", section: "71", status: "ESTABLISHED", evidence: { source: "LABS.md#71" } })).toBe("LABS §71");
  });

  it("builds a clarification re-ask from the original wording and candidate name", () => {
    expect(clarifiedRequest("make it faster", { name: "LFO rate" })).toBe("make it faster LFO rate");
  });

  it("records the documented journey stages for every result shape", () => {
    expect(journeyStages(success).map((stage) => stage.name)).toEqual(["retrieve", "gate", "model", "cite", "validate"]);
    expect(journeyStages(clarify).map((stage) => stage.name)).toEqual(["retrieve", "gate"]);
    expect(journeyStages(noop).map((stage) => stage.name)).toEqual(["retrieve", "gate", "model"]);
    expect(journeyStages(withheld).map((stage) => stage.name)).toEqual(["retrieve", "gate", "model", "cite"]);
    expect(journeyStages(refusal).map((stage) => stage.name)).toEqual(["retrieve", "gate", "model"]);
    expect(journeyStages(withheld).at(-1)).toMatchObject({ name: "cite", ok: false });
  });

  it("applies several commands in exactly one undo step and rejects a stale or switched preview", () => {
    const fresh = psyTemplate(), store = createSynthStore(fresh);
    const batch = [...commands, { op: "add_send" as const, owner: { kind: "channel" as const, id: "bass" }, bus: "space-new", levelDb: -12, pre: false, on: true }];
    const preview = { commands: batch, explanation: "Space send", baseRevision: fresh.revision, songId: fresh.id, request: "Add Space" };
    useCopilot.setState({ preview }); expect(applyPreview(store)).toBe(true);
    expect(store.getState().undoStack).toHaveLength(1); expect(store.getState().song.buses.some((bus) => bus.id === "space-new")).toBe(true);
    store.getState().undo(); expect(store.getState().song.buses).toEqual(fresh.buses);
    useCopilot.setState({ preview }); expect(applyPreview(store)).toBe(false);
    useCopilot.setState({ preview: { ...preview, baseRevision: store.getState().song.revision, songId: "another-song" } }); expect(applyPreview(store)).toBe(false);
  });

  it("discard changes no song and clears the visible outcome", () => {
    const current = synthStore.getState().song;
    useCopilot.setState({ preview: { commands, explanation: "Add", baseRevision: current.revision, songId: current.id, request: "Add Space" }, outcome: success, history: [{ request: "Add Space", songId: current.id, status: "preview" }] });
    discardPreview(); expect(synthStore.getState().song).toBe(current); expect(useCopilot.getState().preview).toBeUndefined(); expect(useCopilot.getState().outcome).toBeUndefined(); expect(useCopilot.getState().history[0].status).toBe("discarded");
  });

  it("describes placement after an effect in words", () => {
    const draft = psyTemplate(); draft.channels[0].inserts.nodes.push({ id: "delay1", module: { id: "delay", version: "0.1.0" }, state: { params: {}, data: {} }, bypass: false });
    draft.channels[0].inserts.edges = [{ id: "last", kind: "audio", from: { node: "delay1", port: "out" }, to: { node: "out", port: "in" }, delaySamples: 0 }];
    const command = SongCommand.parse({ op: "add_insert", owner: { kind: "channel", id: "kick" }, node: { id: "filter1", module: { id: "profilter", version: "0.1.0" } } });
    expect(describeCommand(draft, command)).toBe("Add Pro Filter to Kick, after Delay");
  });

  it("uses the studio API and reports a command journey only after a result arrives", async () => {
    const current = psyTemplate(); synthStore.getState().loadSong(current, { sync: "server" });
    const response = { ...success, songId: current.id, baseRevision: current.revision };
    const fetch = vi.fn(async (url: string) => new Response(JSON.stringify(url.endsWith("/health") ? { state: "on", start: START_LOCAL } : response))); vi.stubGlobal("fetch", fetch);
    workspaceStore.getState().load({ version: 1, windows: [], layouts: [], cableMode: "full", browserWidth: 240, snap: true, selection: {}, keymap: {} });
    workspaceStore.getState().open("mixer"); workspaceStore.getState().open("plugin");
    await proposeCurrent();
    expect(fetch).toHaveBeenCalledWith(`/api/songs/${current.id}/copilot`, expect.objectContaining({ body: JSON.stringify({ request: "Add Space", baseRevision: current.revision, provider: "local", context: { focusedWindow: "w:plugin", openWindows: ["w:mixer", "w:plugin"] } }) }));
    expect(useCopilot.getState().outcome?.songId).toBe(current.id);
    expect(director.getState().journeys.at(-1)?.stages.map((stage) => stage.name)).toEqual(["retrieve", "gate", "model", "cite", "validate"]);
  });

  it("a cloud ask shows its price first and sends only the price the user saw", async () => {
    const current = psyTemplate(); synthStore.getState().loadSong(current, { sync: "server" });
    const response = { ...success, songId: current.id, baseRevision: current.revision };
    const fetch = vi.fn(async (url: string) => new Response(JSON.stringify(url.endsWith("/estimate") ? { spends: true, usd: 0.0123 } : response))); vi.stubGlobal("fetch", fetch);
    useCopilot.setState({ provider: "cloud", price: undefined });
    expect(renderToStaticMarkup(<CopilotContent health={{ state: "on", start: START_LOCAL }} state={useCopilot.getState()} song={current} saved />)).toContain("Ask, pricing");
    await proposeCurrent(); // no price seen yet: it fetches the estimate and asks nothing
    expect(fetch).toHaveBeenCalledTimes(1); expect(String(fetch.mock.calls[0]![0])).toMatch(/\/copilot\/estimate$/);
    expect(useCopilot.getState().outcome).toBeUndefined();
    expect(renderToStaticMarkup(<CopilotContent health={{ state: "on", start: START_LOCAL }} state={useCopilot.getState()} song={current} saved />)).toContain("Ask, about $0.012");
    await proposeCurrent();
    expect(JSON.parse(((fetch.mock.calls as unknown as [string, { body: string }][])[1]![1]).body)).toMatchObject({ provider: "cloud", confirmUsd: 0.0123 });
  });
});
