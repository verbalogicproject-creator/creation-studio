// A short, plain sentence about saving: working offline, or the song was reloaded because it
// changed somewhere else. It stays until dismissed.
import { Key } from "../controls/Key.tsx";
import { synthStore, useSynth } from "../store.ts";

export function SyncNotice() {
  const notice = useSynth((s) => s.notice);
  if (notice === undefined) return null;
  return (
    <div className="cs-banner cs-sync" role="status" data-ctl="sync.notice">
      <span>{notice}</span>
      <Key ctl="sync.dismiss" label="OK" ariaLabel="Dismiss this message" onClick={() => synthStore.getState().setNotice(undefined)} />
    </div>
  );
}
