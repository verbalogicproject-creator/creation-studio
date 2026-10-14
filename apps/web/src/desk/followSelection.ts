// What the selection bus (workspace.selection, design rule R3) does for lane D2's windows: a right-click or a strip click
// writes it, and the mixer, the rack, the modulators, the cables, the Copilot and Ears read it. Lane D1's selection.ts owns
// the setters; this file reads the channel and routes the menus' and the mixer's writes through them.
import type { Song } from "@creation-studio/synth";
import { workspaceStore, useWorkspace } from "./workspace.ts";
import { selectChannel, selectLane, setSelection } from "./selection.ts";

/** The selected channel's id, or undefined. A primitive, so it is a safe selector. */
export const useSelectedChannel = (): string | undefined => useWorkspace((s) => s.selection.channel);

/** Puts what was clicked on the bus through lane D1's setters: a lane or a track fills in its clip the same way a click does. */
export function selectOnBus(parts: { channel?: string; pattern?: string; lane?: string }): void {
  const current = workspaceStore.getState().selection;
  if (parts.pattern !== undefined) { if (parts.pattern !== current.pattern || parts.lane !== current.lane || parts.channel !== current.channel) setSelection({ ...current, ...parts }); }
  else if (parts.lane !== undefined) selectLane(parts.lane);
  else if (parts.channel !== undefined && parts.channel !== current.channel) selectChannel(parts.channel);
}

/** The selected channel's name for headers ("this track"), or undefined when none is selected or it is gone. */
export function selectedChannelName(song: Song, channel: string | undefined): string | undefined {
  return channel === undefined ? undefined : song.channels.find((c) => c.id === channel)?.name;
}

/** Items of the selected channel first, the rest in their order. */
export function channelFirst<T>(items: readonly T[], channel: string | undefined, channelOf: (item: T) => string | undefined): T[] {
  if (channel === undefined) return [...items];
  return [...items.filter((i) => channelOf(i) === channel), ...items.filter((i) => channelOf(i) !== channel)];
}

const cssString = (value: string) => value.replace(/["\\]/g, "\\$&");
/** The rule that marks the selected channel's rack row and mixer strip wherever they are drawn. */
export function selectionCss(channel: string): string {
  const id = cssString(channel);
  return `[data-ctl="channel.${id}"], [data-strip="channel:${id}"] { box-shadow: inset 3px 0 0 var(--pulse); }`;
}
