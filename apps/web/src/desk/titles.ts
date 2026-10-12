// A window's title from what it shows: "Bass, Comp" for a plugin, "Lead, Acid" for an instrument, "Piano roll, Verse" for a
// pattern. Pure; Desk.tsx passes it to the window chrome.
import { nodeAt, type Song, type WindowState } from "@creation-studio/synth";
import { headNode, moduleLabel } from "../pages/Synth/params.ts";
import { WINDOWS } from "./registry.ts";

export function windowTitle(w: Pick<WindowState, "type" | "ref">, song: Song): string {
  const base = WINDOWS.find((d) => d.type === w.type)?.title ?? w.type;
  const ref = w.ref;
  if (ref.kind === "node") {
    const node = nodeAt(song, ref.address);
    const owner = ref.address.owner;
    const who = owner.kind === "master" ? "Master" : owner.kind === "bus" ? song.buses.find((b) => b.id === owner.id)?.name : song.channels.find((c) => c.id === owner.id)?.name;
    return node ? `${who ?? base}, ${moduleLabel(node.module.id)}` : base;
  }
  if (ref.kind === "channel") {
    const channel = song.channels.find((c) => c.id === ref.id);
    if (!channel) return base;
    const head = headNode(channel);
    return w.type === "instrument" && head ? `${channel.name}, ${moduleLabel(head.module.id)}` : `${base}, ${channel.name}`;
  }
  if (ref.kind === "pattern") {
    const pattern = song.patterns.find((p) => p.id === ref.id);
    return pattern ? `${base}, ${pattern.name}` : base;
  }
  if (ref.kind === "shape") {
    const shape = song.shapes.find((s) => s.id === ref.id);
    return shape?.name ? `${base}, ${shape.name}` : base;
  }
  return base;
}
