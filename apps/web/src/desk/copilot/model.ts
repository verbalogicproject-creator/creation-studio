import { workspaceSnapshot, workspaceStore } from "../workspace.ts";
import { sagIds } from "../sag/ids.ts";
import type { CopilotContext, CopilotResult } from "@creation-studio/synth/node";
import { director } from "../../debug/director.ts";
import { cableJourney } from "../../debug/reporters.ts";
import type { Command, NodeAddress, OwnerRef, Song } from "@creation-studio/synth";
import { addressKey, applyCommands, instrumentRoot, nodeAt, patchAt } from "@creation-studio/synth";
import { create } from "zustand";
import { moduleFacts } from "../../pages/Synth/modules.ts";
import { synthStore, type SynthStore } from "../../pages/Synth/store.ts";
import { localApi, withLocalBusy } from "./localModel.ts";

export type Preview = { commands: Command[]; explanation: string; baseRevision: number };
/** A server result tied to the song and wording that produced it. Every result shape stays visible in the window. */
export type CopilotOutcome = CopilotResult & { songId: string; request: string; baseRevision: number };
export type Entry = { request: string; songId: string; status: "proposing" | "preview" | "applied" | "discarded" | "problem"; detail?: string };
export type Provider = "local" | "cloud";
const PROVIDER_KEY = "creation-studio.copilot.provider";
const savedProvider = (): Provider => { try { return localStorage.getItem(PROVIDER_KEY) === "cloud" ? "cloud" : "local"; } catch { return "local"; } };
/** What a cloud ask is shown to cost before it is made: both model rounds, for exactly this song, revision and wording. */
export type Price = { key: string; usd: number | null; spends: boolean };
export const priceKey = (songId: string, revision: number, request: string) => `${songId}@${revision}:${request.trim()}`;
export const priceLabel = (price: Price | undefined) => price === undefined ? "pricing…" : !price.spends ? "free, no model needed" : price.usd === null ? "price unknown" : `about $${price.usd < 0.01 ? price.usd.toFixed(4) : price.usd.toFixed(3)}`;
export const useCopilot = create<{ request: string; provider: Provider; price?: Price; preview?: Preview & { songId: string; request: string }; outcome?: CopilotOutcome; history: Entry[]; busy: boolean; problem?: string }>(() => ({ request: "", provider: savedProvider(), history: [], busy: false }));
/** Local Qwen (free, nothing leaves the PC) or Claude Haiku 5.5 (paid per ask). Remembered per browser. */
export function setProvider(provider: Provider) {
  useCopilot.setState({ provider });
  try { localStorage.setItem(PROVIDER_KEY, provider); } catch { /* the choice still holds for this session */ }
}
const ownerName = (song: Song, owner: OwnerRef) => owner.kind === "master" ? "Master" : (owner.kind === "channel" ? song.channels : song.buses).find((o) => o.id === owner.id)?.name ?? owner.id;
const moduleName = (module: string) => moduleFacts(module)?.name ?? ({ profilter: "Pro Filter", proeq: "Pro EQ", phaser: "Phaser", comp: "Compressor", delay: "Delay", reverb: "Reverb", eq3: "EQ3" } as Record<string, string>)[module] ?? module;
const nodeName = (song: Song, a: NodeAddress) => { const n = nodeAt(song, a); return n ? moduleName(n.module.id) : a.node; };
const where = (song: Song, a: NodeAddress) => `${nodeName(song, a)} on ${ownerName(song, a.owner)}`;
export function describeCommand(song: Song, c: Command): string {
  switch (c.op) {
    case "add_insert": {
      const p = patchAt(song, c.owner, c.patch), edge = p?.edges.find((e) => e.id === c.onEdge);
      const previous = edge ? p?.nodes.find((n) => n.id === edge.from.node) : p?.nodes.find((n) => p.edges.some((e) => e.from.node === n.id && e.to.node === "out"));
      return `Add ${moduleName(c.node.module.id)} to ${ownerName(song, c.owner)}${previous ? `, after ${moduleName(previous.module.id)}` : ", at the end of its inserts"}`;
    }
    case "remove_insert": return `Remove ${where(song, c.address)}`;
    case "move_insert": return `Move ${where(song, c.address)} to wire ${c.onEdge}`;
    case "add_branch": return `Add ${moduleName(c.node.module.id)} in parallel on ${ownerName(song, c.owner)}, with a 50% Blend`;
    case "set_params": return `Set ${where(song, c.address)}: ${Object.entries(c.params).map(([k, v]) => `${k} = ${v}`).join(", ")}`;
    case "set_bypass": return `${c.on ? "Bypass" : "Enable"} ${where(song, c.address)}`;
    case "set_key": return c.from ? `Sidechain ${where(song, c.address)} from ${ownerName(song, c.from)} (${c.tap}-fader)` : `Clear the sidechain on ${where(song, c.address)}`;
    case "add_bus": return `Add ${c.bus.kind} bus ${c.bus.name}`;
    case "add_send": return `Send ${ownerName(song, c.owner)} to ${song.buses.find((b) => b.id === c.bus)?.name ?? c.bus} at ${c.levelDb} dB (${c.pre ? "pre" : "post"}-fader${c.on ? "" : ", disabled"})`;
    case "set_send": return `Change the send from ${ownerName(song, c.owner)} to ${c.bus}: ${[c.levelDb === undefined ? "" : `${c.levelDb} dB`, c.pre === undefined ? "" : `${c.pre ? "pre" : "post"}-fader`, c.on === undefined ? "" : c.on ? "enabled" : "disabled"].filter(Boolean).join(", ")}`;
    case "set_output": return `Route ${ownerName(song, c.owner)} to ${c.to === null ? "Master" : song.buses.find((b) => b.id === c.to)?.name ?? c.to}`;
    case "set_pad_output": return c.source ? `Route pad ${c.source.pad} of ${ownerName(song, { kind: "channel", id: c.source.channel })} to ${ownerName(song, { kind: "channel", id: c.channel })}` : `Return ${c.channel}'s pad to its kit`;
    case "apply_preset": return `Apply ${c.preset.name} to ${where(song, c.address)} (${Object.entries(c.preset.params).map(([k, v]) => `${k} = ${v}`).join(", ")}; other parameters return to defaults)`;
    case "add": {
      const item = c.item as unknown as Song["connections"][number], s = item.source, t = item.target;
      const source = `${s.kind} ${s.ref}${"channel" in s ? ` on ${s.channel}` : ""}`;
      const target = t.kind === "instrument" ? `${t.channel}.${t.param}` : t.kind === "insert" ? `${t.owner}/${t.node}.${t.param}` : t.kind === "strip" ? `${t.owner}.${t.param}` : `${t.kind} ${t.ref}`;
      return `Connect ${source} to ${target}, ${item.min}–${item.max} (${item.mode}, depth ${item.depth}, ${item.curve}${item.invert ? ", inverted" : ""}, smoothing ${item.smoothMs} ms${item.on ? "" : ", disabled"})`;
    }
    default: return `Unsupported command: ${c.op}`;
  }
}
export function describeProposal(song: Song, commands: Command[]): string[] {
  let draft = song;
  return commands.map((command) => {
    const description = describeCommand(draft, command);
    try { draft = applyCommands(draft, [command]).song; } catch { /* A stale preview stays readable; Apply refuses it. */ }
    return description;
  });
}

export const isProposal = (result: CopilotResult): result is Extract<CopilotResult, { commands: Command[] }> => "commands" in result;
export const isWithheld = (result: CopilotResult): result is Extract<CopilotResult, { kind: "withheld" }> => "kind" in result && result.kind === "withheld";
export const isClarify = (result: CopilotResult): result is Extract<CopilotResult, { kind: "clarify" }> => "kind" in result && result.kind === "clarify";
export const isNoop = (result: CopilotResult): result is Extract<CopilotResult, { kind: "noop" }> => "kind" in result && result.kind === "noop";

export type CopilotJourneyStage = { name: "retrieve" | "gate" | "model" | "cite" | "validate"; ok: boolean | null; detail: string };
/** The UI receives the result after the server has already run these gates, so it records a complete, truthful journey. */
export function journeyStages(result: CopilotResult): CopilotJourneyStage[] {
  if (isClarify(result)) return [
    { name: "retrieve", ok: true, detail: `${result.candidates.length} candidate${result.candidates.length === 1 ? "" : "s"} retrieved` },
    { name: "gate", ok: false, detail: "A named target is needed before asking the model." },
  ];
  const stages: CopilotJourneyStage[] = [
    { name: "retrieve", ok: true, detail: result.receipt ? `${result.receipt.hits.length} facts retrieved` : "Grounded retrieval completed." },
    { name: "gate", ok: true, detail: "Evidence gate passed." },
  ];
  if (isProposal(result)) return [...stages,
    { name: "model", ok: true, detail: "The model returned a proposal." },
    { name: "cite", ok: true, detail: "Every command cite resolved in the packed prompt." },
    { name: "validate", ok: true, detail: "The proposal passed validation." },
  ];
  if (isNoop(result)) return [...stages, { name: "model", ok: true, detail: "The model found no change to make." }];
  if (isWithheld(result)) {
    const citeFailure = result.unresolved.length > 0 || (result.unpacked?.length ?? 0) > 0;
    return [...stages,
      { name: "model", ok: true, detail: "The model returned a proposal." },
      { name: "cite", ok: !citeFailure, detail: citeFailure ? "A cite was missing or outside the packed prompt." : "Every cite resolved in the packed prompt." },
      ...(citeFailure ? [] : [{ name: "validate" as const, ok: false, detail: result.problem }]),
    ];
  }
  return [...stages, { name: "model", ok: false, detail: result.problem }];
}

function reportJourney(request: string, result: CopilotResult) {
  const journey = director.begin("command", `Copilot: ${request}`);
  for (const stage of journeyStages(result)) director.stage(journey, stage.name, stage.ok, stage.detail);
  director.end(journey);
}

/** Adds the chosen identity to the original wording, then starts the first model call for a clarification. */
export const clarifiedRequest = (request: string, candidate: { name: string }) => `${request.trim()} ${candidate.name}`.trim();
export function askClarifyCandidate(request: string, candidate: { name: string }, context: CopilotContext = workspaceCopilotContext()) {
  useCopilot.setState({ request: clarifiedRequest(request, candidate), outcome: undefined, problem: undefined });
  // A paid re-ask shows its own price first: the user presses the Ask key, which now says it.
  return useCopilot.getState().provider === "cloud" ? refreshPrice(context) : proposeCurrent(context);
}
function historyStatus(status: Entry["status"], detail?: string) {
  useCopilot.setState((s) => ({ history: s.history.map((entry, i) => i === s.history.length - 1 ? { ...entry, status, detail } : entry) }));
}
/** The identities of the selected track ("this track"): its strip and, when it has one, its instrument's plugin window. */
export function selectedTrackIdentities(song: Song, channel: string | undefined): string[] {
  const found = channel === undefined ? undefined : song.channels.find((c) => c.id === channel);
  if (!found) return [];
  const root = instrumentRoot(found.instrument);
  return [sagIds.strip(`channel:${found.id}`, "volDb"), ...(root ? [sagIds.window("plugin", addressKey({ owner: { kind: "channel", id: found.id }, patch: "instrument", node: root.id }))] : [])];
}
export function workspaceCopilotContext(): CopilotContext {
  // The selection is read from the store: the saved snapshot leaves out the view-only selection bus.
  const workspace = workspaceSnapshot(), focused = workspace.windows.find((w) => w.id === workspace.focused);
  const selection = selectedTrackIdentities(synthStore.getState().song, workspaceStore.getState().selection.channel);
  return { ...(focused ? { focusedWindow: sagIds.window(focused.type) } : {}), openWindows: [...new Set(workspace.windows.map((w) => sagIds.window(w.type)))].slice(0, 40), ...(selection.length ? { selection } : {}) };
}
/** Asks the server what the cloud ask would cost (it spends nothing) and keeps it for the Ask keys. */
export async function refreshPrice(context: CopilotContext = workspaceCopilotContext()) {
  const editor = synthStore.getState(), request = useCopilot.getState().request.trim();
  if (!request || useCopilot.getState().provider !== "cloud") return;
  const songId = editor.song.id, baseRevision = editor.song.revision, key = priceKey(songId, baseRevision, request);
  if (useCopilot.getState().price?.key === key) return;
  try {
    const got = await localApi<{ spends: boolean; usd: number | null }>(`/songs/${encodeURIComponent(songId)}/copilot/estimate`, { request, baseRevision, context });
    if (priceKey(synthStore.getState().song.id, synthStore.getState().song.revision, useCopilot.getState().request) === key) useCopilot.setState({ price: { key, usd: got.usd, spends: got.spends } });
  } catch { /* the Ask key keeps saying it is pricing; asking re-checks */ }
}
export async function proposeCurrent(context: CopilotContext = workspaceCopilotContext()) {
  if (useCopilot.getState().busy) return;
  const editor = synthStore.getState(), request = useCopilot.getState().request.trim();
  if (!request) return;
  if (editor.savedRevision !== editor.song.revision || editor.pending.length) { useCopilot.setState({ problem: "Wait for the song to save before proposing." }); return; }
  const songId = editor.song.id, baseRevision = editor.song.revision;
  // A paid ask is made only at a price the user has seen on the key: fetch it first when the wording or song changed.
  let confirmUsd: number | undefined;
  if (useCopilot.getState().provider === "cloud") {
    if (useCopilot.getState().price?.key !== priceKey(songId, baseRevision, request)) { await refreshPrice(context); return; }
    const price = useCopilot.getState().price!;
    if (price.spends && price.usd === null) { useCopilot.setState({ problem: "The price of the cloud model is unknown, so it was not asked." }); return; }
    confirmUsd = price.spends ? price.usd! : 0;
  }
  if (useCopilot.getState().preview) historyStatus("discarded");
  useCopilot.setState((s) => ({ busy: true, problem: undefined, preview: undefined, outcome: undefined, history: [...s.history, { request, songId, status: "proposing" }] }));
  try {
    const provider = useCopilot.getState().provider;
    const ask = () => localApi<CopilotResult & { baseRevision: number }>(`/songs/${encodeURIComponent(songId)}/copilot`, { request, baseRevision, provider, context, ...(confirmUsd === undefined ? {} : { confirmUsd }) });
    const result = provider === "cloud" ? await ask() : await withLocalBusy(ask);
    if (synthStore.getState().song.id !== songId || synthStore.getState().song.revision !== baseRevision || result.baseRevision !== baseRevision) {
      const problem = "The song changed while the model was thinking. Propose again.";
      useCopilot.setState({ problem }); historyStatus("problem", problem);
    } else {
      const outcome: CopilotOutcome = { ...result, songId, request, baseRevision };
      reportJourney(request, result);
      if (isProposal(result)) {
        useCopilot.setState({ outcome, preview: { ...result, songId, request } });
        historyStatus("preview", result.explanation);
      } else {
        useCopilot.setState({ outcome });
        historyStatus("problem", result.problem);
      }
    }
  } catch (error) {
    const problem = error instanceof Error ? error.message : "The local model could not answer.";
    useCopilot.setState({ problem, price: undefined }); historyStatus("problem", problem); // a refused price is looked up again
  } finally { useCopilot.setState({ busy: false }); }
}
export function applyPreview(store: SynthStore = synthStore): boolean {
  const preview = useCopilot.getState().preview, state = store.getState();
  if (!preview) return false;
  if (state.song.id !== preview.songId || state.song.revision !== preview.baseRevision) {
    const problem = "The song changed since this proposal. Discard it and propose again.";
    for (const command of preview.commands) {
      if (!("coll" in command) || command.coll !== "connections") continue;
      const row = command.op === "add" ? command.item as unknown as Song["connections"][number] : "id" in command ? state.song.connections.find((c) => c.id === command.id) : undefined;
      cableJourney(row?.source ?? "Unavailable source", row?.target ?? "Unavailable target", false, problem);
    }
    useCopilot.setState({ problem }); return false;
  }
  const ok = state.edit(`Copilot: ${preview.request}`.slice(0, 120), preview.commands);
  if (ok) { useCopilot.setState({ preview: undefined, outcome: undefined, problem: undefined }); historyStatus("applied", preview.explanation); }
  else useCopilot.setState({ problem: store.getState().error ?? "The edit was refused." });
  return ok;
}
export function discardPreview() { useCopilot.setState({ preview: undefined, outcome: undefined, problem: undefined }); historyStatus("discarded"); }
