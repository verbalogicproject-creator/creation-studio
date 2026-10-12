import type { OpenTarget } from "../../pages/Synth/playlist.ts";
import { synthStore } from "../../pages/Synth/store.ts";
import { workspaceStore } from "../workspace.ts";
import { memoryFor } from "./memory.ts";
import type { DropPlan } from "./drops.ts";

export function openEditorTarget(target: Extract<OpenTarget, { kind: "roll" | "drums" }>): string {
  const type = target.kind === "drums" ? "steps" : "roll";
  const id = workspaceStore.getState().open(type, { kind: "pattern", id: target.pattern });
  const memory = memoryFor(synthStore.getState().song, { id, ref: { kind: "pattern", id: target.pattern } });
  memory.roll.setState({ pattern: target.pattern, channel: target.channel, block: target.block, selected: [] });
  return id;
}
export function openPatternEditor(type: "roll" | "steps", pattern: string, channel?: string): void {
  const id = workspaceStore.getState().open(type, { kind: "pattern", id: pattern });
  memoryFor(synthStore.getState().song, { id, ref: { kind: "pattern", id: pattern } }).roll.setState({ pattern, channel, block: undefined, selected: [], view: undefined });
}
export function commitDrop(plan: DropPlan): boolean {
  const store = synthStore.getState();
  if ("problem" in plan) { store.setNotice(plan.problem); return false; }
  const ok = store.edit(plan.label, plan.commands);
  synthStore.getState().setNotice(ok ? undefined : synthStore.getState().error ?? "This drop was refused.");
  return ok;
}
