import { channelFreezeHash, freezeProblem, freezeSchemaReady, freezeStatus, setFreezeCommand } from "@creation-studio/synth";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { CtxItem } from "./controls/ContextSheet.tsx";
import { synthStore, useSynth, type SynthStore } from "./store.ts";
import { waitForExportSave } from "./exportSave.ts";
import { runFreeze } from "./freezeApi.ts";

type Status = { working?: boolean; line: string; error?: boolean };
const statuses = createStore<Record<string, Status>>(() => ({}));
const statusKey = (song: string, channel: string | undefined) => `${song}/${channel}`;
const setStatus = (key: string, status: Status) => statuses.setState({ [key]: status });

export async function freezeTrack(id: string, store: SynthStore = synthStore): Promise<void> {
  const original = store.getState().song, key = statusKey(original.id, id);
  if (statuses.getState()[key]?.working) return;
  setStatus(key, { working: true, line: "Saving before freezing…" });
  try {
    if (!freezeSchemaReady()) throw new Error("Track freezing needs the studio's song format update.");
    const problem = freezeProblem(original, id);
    if (problem) throw new Error(problem);
    await waitForExportSave(original.id, store);
    const snapshot = store.getState().song;
    const frozen = await runFreeze(snapshot, id, (job) => setStatus(key, { working: true,
      line: `${job.status === "queued" ? "Freeze queued" : "Freezing"} · ${Math.round(job.progress * 100)}%`,
    }));
    const latest = store.getState();
    if (latest.song.id !== snapshot.id || channelFreezeHash(latest.song, id) !== frozen.hash) throw new Error("The track changed during rendering. Freeze it again; the rendered asset is in the library.");
    if (!latest.edit("Freeze track", [setFreezeCommand(id, frozen)])) throw new Error(store.getState().error ?? "The freeze could not be applied.");
    setStatus(key, { line: "Frozen · mix controls stay live" });
  } catch (e) { setStatus(key, { error: true, line: e instanceof Error ? e.message : String(e) }); }
}

export function unfreezeTrack(id: string, store: SynthStore = synthStore): void {
  const state = store.getState(), key = statusKey(state.song.id, id);
  const ok = state.edit("Unfreeze track", [setFreezeCommand(id, null)]);
  setStatus(key, ok ? { line: "Live processing" } : { error: true, line: store.getState().error ?? "The track could not be unfrozen." });
}

/** Shared by the Rack context menu and the desk's strip menu. */
export function freezeMenu(id: string, store: SynthStore = synthStore): CtxItem[] {
  const song = store.getState().song, status = freezeStatus(song, id), working = statuses.getState()[statusKey(song.id, id)]?.working;
  const problem = freezeProblem(song, id);
  const render: CtxItem = { id: "freeze", label: status === "stale" ? "Refreeze" : "Freeze", keepOpen: true,
    disabled: !!working || !!problem, reason: working ? "The track is rendering." : problem,
    hint: status === "stale" ? "Freeze is stale. Live processing is playing." : "Render notes and sound; keep mix controls live.", onSelect: () => { void freezeTrack(id, store); },
  };
  return status === "live" ? [render] : [...(status === "stale" ? [render] : []), {
    id: "unfreeze", label: "Unfreeze", disabled: !!working, reason: working ? "The track is rendering." : undefined,
    hint: "Return to live notes and sound. Undo restores the freeze.", onSelect: () => unfreezeTrack(id, store),
  }];
}

/** A primitive selector also keeps an open context menu's subtitle in step with the job. */
export function useFreezeMessage(channel?: string): string | undefined {
  const song = useSynth((s) => s.song), key = statusKey(song.id, channel);
  const line = useStore(statuses, (s) => s[key]?.line), error = useStore(statuses, (s) => !!s[key]?.error);
  const working = useStore(statuses, (s) => !!s[key]?.working);
  if (!channel) return undefined;
  const status = freezeStatus(song, channel);
  return working ? line : status === "stale" ? "Freeze stale · live processing is playing · Refreeze in the track menu"
    : error ? line : status === "frozen" ? "Frozen · mix controls stay live" : line === "Live processing" ? line : undefined;
}

export function FreezeLine({ channel }: { channel: string }) {
  const words = useFreezeMessage(channel), songId = useSynth((s) => s.song.id);
  const error = useStore(statuses, (s) => !!s[statusKey(songId, channel)]?.error);
  return words ? <p role={error ? "alert" : "status"} data-ctl={`freeze.${channel}.status`}>{words}</p> : null;
}
