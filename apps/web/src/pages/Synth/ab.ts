// Preset A/B (a kept idea from the Stitch review): two slots per instrument instance, each a
// complete parameter set of that instrument. A/B switches between them; "copy A to B" copies. The
// slots live in the page's memory only (nothing is saved; there is no preset library yet).
//
// Switching is ONE undoable edit that sets every parameter that differs. The pure part is here
// (what to set, and the new slots); the store at the bottom runs it against the song store.
import { create } from "zustand";
import type { Song } from "@creation-studio/synth";
import { headNode } from "./params.ts";
import { visibleParams } from "./layouts.ts";
import type { ModuleFacts } from "./modules.ts";
import { synthStore, type SynthStore } from "./store.ts";

/** A complete parameter set: every parameter the panel can offer, by short name. */
export type Params = Record<string, number>;
export type Slot = "a" | "b";
export type AbState = { a: Params; b: Params; active: Slot };

/** The full set a channel's instrument has now: the song's value where it has one, else the module's default. */
export function currentParams(song: Song, channelId: string, facts: ModuleFacts): Params {
  const channel = song.channels.find((c) => c.id === channelId);
  const set = (channel === undefined ? undefined : headNode(channel))?.state.params ?? {};
  const out: Params = {};
  for (const p of visibleParams(facts)) out[p.name] = set[p.name] ?? p.default;
  return out;
}

const same = (a: Params, b: Params) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
};

/** What has to be set to turn `from` into `to`: the entries of `to` that differ. */
export function diffParams(from: Params, to: Params): Params {
  const out: Params = {};
  for (const [k, v] of Object.entries(to)) if (from[k] !== v) out[k] = v;
  return out;
}

/** Both slots start as the sound the instrument has now, A active. */
export const initialAb = (current: Params): AbState => ({ a: { ...current }, b: { ...current }, active: "a" });

/**
 * Which slot the instrument is on. The remembered one, unless the sound now equals only the other slot
 * (an undo or a redo moved it there). `edited` is true when it matches neither: it has been changed since.
 */
export function resolveActive(state: AbState, current: Params): { active: Slot; edited: boolean } {
  if (same(state[state.active], current)) return { active: state.active, edited: false };
  const other: Slot = state.active === "a" ? "b" : "a";
  if (same(state[other], current)) return { active: other, edited: false };
  return { active: state.active, edited: true };
}

export type AbStep = { state: AbState; /** The parameters to set, as one edit. Empty when nothing has to change. */ set: Params };

/** A/B: keep what is on the instrument in the slot it came from, then load the other slot. */
export function switchAb(state: AbState, current: Params): AbStep {
  const { active } = resolveActive(state, current);
  const other: Slot = active === "a" ? "b" : "a";
  const kept: AbState = { ...state, [active]: { ...current } };
  return { state: { ...kept, active: other }, set: diffParams(current, kept[other]) };
}

/**
 * Copy A to B. When A is the one on the instrument, B just becomes the same sound. When B is on the
 * instrument, B is overwritten and the instrument takes A's sound (one edit).
 */
export function copyAToB(state: AbState, current: Params): AbStep {
  const { active } = resolveActive(state, current);
  const a = active === "a" ? { ...current } : state.a;
  return { state: { a, b: { ...a }, active }, set: active === "b" ? diffParams(current, a) : {} };
}

// ---------- the page's memory ----------

type AbStore = {
  /** By channel id. A channel gets its slots the first time its panel is opened. */
  slots: Record<string, AbState>;
};

export const useAb = create<AbStore>()(() => ({ slots: {} }));

/** The slots for a channel, made from the sound it has now the first time. */
export function slotsFor(channelId: string, current: Params): AbState {
  const have = useAb.getState().slots[channelId];
  if (have !== undefined) return have;
  const fresh = initialAb(current);
  useAb.setState((s) => ({ slots: { ...s.slots, [channelId]: fresh } }));
  return fresh;
}

const channelName = (song: Song, id: string) => song.channels.find((c) => c.id === id)?.name ?? id;

/** Switch A/B on a channel: ONE undoable edit with every changed parameter. Returns true if the song changed. */
export function runSwitch(channelId: string, facts: ModuleFacts, store: SynthStore = synthStore): boolean {
  const song = store.getState().song;
  const current = currentParams(song, channelId, facts);
  const step = switchAb(slotsFor(channelId, current), current);
  useAb.setState((s) => ({ slots: { ...s.slots, [channelId]: step.state } }));
  return store.getState().setInstrumentParams(channelId, step.set, `${channelName(song, channelId)} A/B: ${step.state.active.toUpperCase()}`);
}

/** Copy A to B on a channel. */
export function runCopyAToB(channelId: string, facts: ModuleFacts, store: SynthStore = synthStore): boolean {
  const song = store.getState().song;
  const current = currentParams(song, channelId, facts);
  const step = copyAToB(slotsFor(channelId, current), current);
  useAb.setState((s) => ({ slots: { ...s.slots, [channelId]: step.state } }));
  return store.getState().setInstrumentParams(channelId, step.set, `${channelName(song, channelId)} copy A to B`);
}

/** Forget every channel's slots (a new song was loaded). */
export const resetAb = () => useAb.setState({ slots: {} });
