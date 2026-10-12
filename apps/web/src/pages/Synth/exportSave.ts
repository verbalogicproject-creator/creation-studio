import { saveBadge, synthStore, type SynthStore } from "./store.ts";

/** Observe the existing sync queue; never send a separate save or export an unacknowledged edit. */
export function waitForExportSave(songId: string, store: SynthStore = synthStore): Promise<number> {
  return new Promise((resolve, reject) => {
    const finish = (error?: string, revision?: number) => {
      unsubscribe();
      clearTimeout(timer);
      if (error) reject(new Error(error));
      else resolve(revision!);
    };
    const check = () => {
      const s = store.getState();
      if (s.song.id !== songId) finish("The open song changed. Open Export again.");
      else if (s.sync !== "server") finish("This song is only in this page. Reconnect to the studio server before exporting.");
      else if (s.saveFailed) finish("The song could not be saved. Wait for the save to succeed, then export again.");
      else if (saveBadge(s).kind === "saved" && s.pending.length === 0) finish(undefined, s.savedRevision!);
    };
    const unsubscribe = store.subscribe((s, previous) => {
      if (previous.pending.length > 0 && s.song !== previous.song && s.savedRevision === s.song.revision && s.pending.length === 0) {
        finish("The song changed while saving. Review it, then export again.");
      } else check();
    });
    const timer = setTimeout(() => finish("The song is still saving. Wait for the save to succeed, then export again."), 30_000);
    check();
  });
}

