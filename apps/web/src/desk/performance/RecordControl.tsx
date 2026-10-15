import { IconRecord } from "../../pages/Synth/controls/icons.tsx";
import { Key } from "../../pages/Synth/controls/Key.tsx";
import { Choice } from "../editors/Choice.tsx";
import { answerVoiceKey, configure, toggleRecord, usePerformance } from "./controller.ts";
import "./record.css";

export function VoiceKeyOffer() {
  const offer = usePerformance((s) => s.keyOffer);
  if (!offer) return null;
  return <span className="desk-record__offer cs-banner" role="status">Your hum is in {offer.name}. Set the song key?
    <button type="button" data-ctl="record.key.accept" onClick={() => answerVoiceKey(true)}>Set song key</button>
    <button type="button" data-ctl="record.key.decline" onClick={() => answerVoiceKey(false)}>No thanks</button>
  </span>;
}

/** Kept beside Record so Voice can be chosen without opening a settings window. */
export function RecordControl({ enabled }: { enabled: boolean }) {
  const source = usePerformance((s) => s.source), recording = usePerformance((s) => s.recording);
  return <div className="desk-record">
    <Key ctl="transport.record" toggle lamp="tally" on={enabled && recording !== "off"} square disabled={!enabled || recording === "finishing"} icon={<IconRecord />} ariaLabel="Record" title={enabled ? `Record ${source === "voice" ? "Voice" : "notes"} (R)` : "Note recording is available on the desk"} onClick={() => void toggleRecord()} />
    {enabled && <>
      <div className="desk-record__source">
      <Choice aria-label="Record source" data-ctl="record.source" disabled={recording !== "off"} value={source} onChange={(e) => configure({ source: e.target.value === "voice" ? "voice" : "keys" })}>
        <option value="keys">Keys</option><option value="voice">Voice</option>
      </Choice>
      {source === "voice" && <small title="The click and song can bleed into the mic. Voice uses a one-bar count-in, then mutes the click.">Headphones advised</small>}
      </div>
      {recording === "finishing" && <span role="status">Turning your hum into notes…</span>}
      <VoiceKeyOffer />
    </>}
  </div>;
}
