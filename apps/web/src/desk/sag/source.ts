import type { Gesture } from "@creation-studio/plugin-ui";
import { synthStore, type SynthStore } from "../../pages/Synth/store.ts";
import { macroValueCommand, macrosOf } from "../../pages/Synth/macros.ts";
import { controlValueCommand } from "../../pages/Synth/surface.ts";
import { driveLive, touching } from "../../pages/Synth/live.ts";
import { cableSourceChoices } from "../panels/model.ts";
import { sourceAnchor } from "../cables/anchors.ts";
import { sagIds } from "./ids.ts";

/** The Macros window's existing gesture path, in normalized source units (0..1). */
export function sourceGesture(id: string, store: SynthStore = synthStore, preview = driveLive, touch = touching) {
  const song = store.getState().song;
  const source = cableSourceChoices(song).find((s) => sagIds.source(sourceAnchor(s.source)) === id)?.source;
  if (!source || (source.kind !== "macro" && source.kind !== "control")) throw new Error("This source has no editable base value.");
  const control = source.kind === "control" ? song.surface.controls.find((c) => c.id === source.ref) : undefined;
  const initial = source.kind === "macro" ? macrosOf(song, source.channel).find((m) => m.id === source.ref)!.value : source.axis === "y" ? control?.value2 ?? 0 : control?.value ?? 0;
  let value = initial, open = true;
  const touchingSource = touch([source]); touchingSource(true);
  const close = () => { open = false; touchingSource(false); };
  const gesture: Gesture = {
    set(_param, next) {
      if (!open || !Number.isFinite(next) || next < 0 || next > 1) throw new Error("Source value must be between 0 and 1.");
      value = next; preview(store.getState().song, [{ source, value }]);
    },
    commit() {
      if (!open) return false;
      const now = store.getState().song;
      if (now.id !== song.id) { gesture.cancel(); return false; }
      const current = source.kind === "control" ? now.surface.controls.find((c) => c.id === source.ref) : undefined;
      const command = source.kind === "macro" ? macroValueCommand(now, source.channel, source.ref, value) : !current ? undefined : source.axis === "y" ? controlValueCommand(source.ref, current.value, value) : controlValueCommand(source.ref, value, current.value2);
      if (!command || !store.getState().edit("Desk source value", [command], "agent")) { gesture.cancel(); return false; }
      close(); return true;
    },
    cancel() { if (open) { preview(store.getState().song, [{ source, value: initial }]); close(); } },
  };
  return { gesture, param: "value", get: () => value };
}
