import { liveSag } from "../../desk/sag/live.ts";
import { liveReadings } from "../../desk/ears/state.ts";
// The real BridgeHost: the transport in audio.ts, the song store, and the page's DOM. This is the
// only file that ties the bridge to the running tab; the logic around it is in bridge-handler.ts.
import { inspectRegion } from "@creation-studio/synth";
import { appliedValue, observe, panic, play, requireReady, seek, snapshot, stop, useAudio } from "./audio.ts";
import type { BridgeHost } from "./bridge-handler.ts";
import { synthStore } from "./store.ts";

/** The text a control shows right now: its value text, its state, or its label. */
function valueText(el: Element): string {
  const attr = (n: string) => el.getAttribute(n);
  if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return el.value;
  const parts = [attr("aria-valuetext") ?? attr("aria-valuenow") ?? (el.textContent ?? "").replace(/\s+/g, " ").trim()];
  if (attr("aria-pressed") !== null) parts.push(attr("aria-pressed") === "true" ? "(on)" : "(off)");
  if (el instanceof HTMLButtonElement && el.disabled) parts.push("(disabled)");
  return parts.filter((p) => p !== "").join(" ").slice(0, 120);
}

const MAX_CONTROLS = 500;

export function createLiveHost(): BridgeHost {
  const store = () => synthStore.getState();
  const undoRedo = (which: "undo" | "redo") => {
    const before = store();
    if ((which === "undo" ? before.undoStack : before.redoStack).length === 0) return { ok: false as const, error: `Nothing to ${which}.` };
    before[which]();
    const after = store();
    return after.song === before.song ? { ok: false as const, error: after.error ?? `The ${which} was refused.` } : { ok: true as const, revision: after.song.revision, changes: after.log.at(-1)?.changes ?? 0 };
  };
  return {
    play() {
      requireReady();
      play();
    },
    stop() {
      requireReady();
      stop();
    },
    panic() {
      requireReady();
      panic();
    },
    seek,
    stats: () => ({ audio: { status: useAudio.getState().status, playing: useAudio.getState().playing }, ...snapshot() }),
    observe,
    liveReadings,
    appliedValue,
    songGet() {
      const s = store();
      return { revision: s.song.revision, savedRevision: s.savedRevision, unsent: s.pending.length, sync: s.sync, undoDepth: s.undoStack.length, redoDepth: s.redoStack.length, song: s.song };
    },
    songInspect: (from, to) => inspectRegion(store().song, from, to),
    songApply: (envelope) => store().commitEnvelope(envelope, "agent"),
    songUndo: () => undoRedo("undo"),
    songRedo: () => undoRedo("redo"),
    surface: (filter, report) => report ? liveSag().report() : liveSag().surface(filter),
    find: (words) => liveSag().find(words),
    open: (id) => liveSag().open(id),
    act: (id, action) => liveSag().act(id, action),
    controls() {
      const out: { id: string; value: string }[] = [];
      for (const el of document.querySelectorAll("[data-ctl]")) {
        out.push({ id: el.getAttribute("data-ctl")!, value: valueText(el) });
        if (out.length >= MAX_CONTROLS) break;
      }
      return out;
    },
  };
}
