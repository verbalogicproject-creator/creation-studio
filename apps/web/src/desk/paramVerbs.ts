// The knob verbs (verbs.ts: param.*): the parameter menu's actions, run on a parameter named by a right-click, the palette
// or a key. They go through the same studio bridge a plugin face uses, so an edit is one undo step with the same journey.
import { addressKey, allNodes, type ModuleSpec, type NodeAddress, type Song } from "@creation-studio/synth";
import { create } from "zustand";
import { synthStore } from "../pages/Synth/store.ts";
import { studioBridge } from "../pages/Synth/pluginbridge.ts";
import { useLastTouched } from "../pages/Synth/lasttouched.ts";
import { specOf } from "./catalog.ts";
import { useCopilot } from "./copilot/model.ts";
import type { VerbTarget } from "./verbs.ts";
import { workspaceStore } from "./workspace.ts";

export type ParamRef = { address: NodeAddress; spec: ModuleSpec; param: string };

/** The parameter a verb acts on: the right-clicked knob, else the last control touched. Plain failure words when neither exists. */
export function paramRef(song: Song, target: VerbTarget | undefined): ParamRef {
  const touched = useLastTouched.getState().target;
  let address: NodeAddress | undefined, param: string | undefined;
  if (target?.node !== undefined && target.param !== undefined) {
    address = [...allNodes(song)].find((n) => addressKey(n.address) === target.node)?.address; param = target.param;
  } else if (touched?.kind === "param") {
    address = { owner: touched.owner, patch: touched.patch, node: touched.node, ...(touched.canvas ? { canvas: touched.canvas } : {}) }; param = touched.param;
  } else throw new Error("Right-click a knob, or touch one first.");
  const found = address && [...allNodes(song)].find((n) => addressKey(n.address) === addressKey(address!));
  const spec = found && specOf(found.node.module.id);
  if (!address || !spec || !spec.params.some((p) => p.name === param)) throw new Error("That control is no longer in the song.");
  return { address, spec, param: param! };
}

async function withBridge<T>(ref: ParamRef, use: (bridge: ReturnType<typeof studioBridge>["bridge"]) => T | Promise<T>): Promise<T> {
  const bound = studioBridge(ref.address, ref.spec);
  try { return await use(bound.bridge); } finally { bound.dispose(); }
}

/** Runs one parameter-menu item; its refusal is the user's message. */
async function menuItem(ref: ParamRef, id: string): Promise<void> {
  const result = await withBridge(ref, (bridge) => bridge.menu.run(ref.param, id));
  if (result === true) return;
  throw new Error(result === false ? "This action was refused. The control may not take it." : result.problem);
}

export const paramVerbs: Readonly<Record<string, (target: VerbTarget | undefined) => Promise<void>>> = {
  "param.link": (t) => menuItem(paramRef(synthStore.getState().song, t), "midi:learn"),
  "param.modulate": (t) => menuItem(paramRef(synthStore.getState().song, t), "new:lfo"),
  "param.automate": (t) => menuItem(paramRef(synthStore.getState().song, t), "automate"),
  "param.reset": async (t) => {
    const ref = paramRef(synthStore.getState().song, t);
    const spec = ref.spec.params.find((p) => p.name === ref.param)!;
    if (!(await withBridge(ref, (bridge) => bridge.set(ref.param, spec.default)))) throw new Error("The value was refused.");
  },
  "param.type": async (t) => { useValueEntry.setState({ ref: paramRef(synthStore.getState().song, t) }); },
  "param.ask": async (t) => {
    const song = synthStore.getState().song;
    const ref = paramRef(song, t);
    const owner = ref.address.owner.kind === "master" ? "the master" : [...song.channels, ...song.buses].find((o) => o.id === (ref.address.owner as { id: string }).id)?.name ?? "this track";
    const label = ref.spec.params.find((p) => p.name === ref.param)?.label ?? ref.param;
    useCopilot.setState({ request: `On ${owner}, ${ref.spec.name}: change ${label} to ` });
    workspaceStore.getState().open("copilot");
  },
};

/** The "Type a value" dialog's subject; Desk draws it (ValueEntry.tsx). */
export const useValueEntry = create<{ ref?: ParamRef }>(() => ({}));

/** Sets the typed value, clamped to the parameter's range, as one edit. */
export async function commitValue(ref: ParamRef, value: number): Promise<void> {
  const spec = ref.spec.params.find((p) => p.name === ref.param)!;
  if (!Number.isFinite(value)) throw new Error("Type a number.");
  const clamped = Math.max(spec.min, Math.min(spec.max, value));
  if (!(await withBridge(ref, (bridge) => bridge.set(ref.param, clamped)))) throw new Error("The value was refused.");
}
