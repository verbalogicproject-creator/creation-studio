import { workspaceSnapshot } from "../workspace.ts";
import { sagIds } from "../sag/ids.ts";
import type { CopilotContext } from "@creation-studio/synth/node";
import { cableJourney } from "../../debug/reporters.ts";
import type { Command, NodeAddress, OwnerRef, Song } from "@creation-studio/synth";
import { applyCommands, nodeAt, patchAt } from "@creation-studio/synth";
import { create } from "zustand";
import { moduleFacts } from "../../pages/Synth/modules.ts";
import { synthStore, type SynthStore } from "../../pages/Synth/store.ts";
import { localApi, withLocalBusy } from "./localModel.ts";

export type Preview = { commands: Command[]; explanation: string; baseRevision: number };
export type Entry = { request: string; songId: string; status: "proposing" | "preview" | "applied" | "discarded" | "problem"; detail?: string };
export type Provider = "local" | "cloud";
const PROVIDER_KEY = "creation-studio.copilot.provider";
const savedProvider = (): Provider => { try { return localStorage.getItem(PROVIDER_KEY) === "cloud" ? "cloud" : "local"; } catch { return "local"; } };
export const useCopilot = create<{ request: string; provider: Provider; preview?: Preview & { songId: string; request: string }; history: Entry[]; busy: boolean; problem?: string }>(() => ({ request: "", provider: savedProvider(), history: [], busy: false }));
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
function historyStatus(status: Entry["status"], detail?: string) {
  useCopilot.setState((s) => ({ history: s.history.map((entry, i) => i === s.history.length - 1 ? { ...entry, status, detail } : entry) }));
}
export function workspaceCopilotContext(): CopilotContext {
  const workspace = workspaceSnapshot(), focused = workspace.windows.find((w) => w.id === workspace.focused);
  return { ...(focused ? { focusedWindow: sagIds.window(focused.type) } : {}), openWindows: [...new Set(workspace.windows.map((w) => sagIds.window(w.type)))].slice(0, 40) };
}
export async function proposeCurrent(context: CopilotContext = workspaceCopilotContext()) {
  if (useCopilot.getState().busy) return;
  const editor = synthStore.getState(), request = useCopilot.getState().request.trim();
  if (!request) return;
  if (editor.savedRevision !== editor.song.revision || editor.pending.length) { useCopilot.setState({ problem: "Wait for the song to save before proposing." }); return; }
  const songId = editor.song.id, baseRevision = editor.song.revision;
  if (useCopilot.getState().preview) historyStatus("discarded");
  useCopilot.setState((s) => ({ busy: true, problem: undefined, preview: undefined, history: [...s.history, { request, songId, status: "proposing" }] }));
  try {
    const provider = useCopilot.getState().provider;
    const ask = () => localApi<Preview | { problem: string }>(`/songs/${encodeURIComponent(songId)}/copilot`, { request, baseRevision, provider, context });
    const result = provider === "cloud" ? await ask() : await withLocalBusy(ask);
    if ("problem" in result) { useCopilot.setState({ problem: result.problem }); historyStatus("problem", result.problem); }
    else if (synthStore.getState().song.id !== songId || synthStore.getState().song.revision !== baseRevision || result.baseRevision !== baseRevision) {
      const problem = "The song changed while the model was thinking. Propose again.";
      useCopilot.setState({ problem }); historyStatus("problem", problem);
    } else { useCopilot.setState({ preview: { ...result, songId, request } }); historyStatus("preview", result.explanation); }
  } catch (error) {
    const problem = error instanceof Error ? error.message : "The local model could not answer.";
    useCopilot.setState({ problem }); historyStatus("problem", problem);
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
  if (ok) { useCopilot.setState({ preview: undefined, problem: undefined }); historyStatus("applied", preview.explanation); }
  else useCopilot.setState({ problem: store.getState().error ?? "The edit was refused." });
  return ok;
}
export function discardPreview() { useCopilot.setState({ preview: undefined, problem: undefined }); historyStatus("discarded"); }
