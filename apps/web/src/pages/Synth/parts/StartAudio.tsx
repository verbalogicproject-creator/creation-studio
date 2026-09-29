// The first-run state (design: StartAudio). Chrome keeps sound off until a tap, so the Rack waits
// behind one big speaker key. While the engine loads it shows that it is working; if it fails, it
// says why and what to do. "Edit without sound" opens the Rack anyway: edits are saved in the song
// and the engine picks them up when audio starts.
import { startAudio, useAudio, type AudioStatus } from "../audio.ts";
import { IconSpeaker } from "../controls/icons.tsx";
import { Key } from "../controls/Key.tsx";
import { Tape } from "../controls/Tape.tsx";
import { useSynth } from "../store.ts";
import type { AudioIssue } from "../support.ts";

export type StartAudioViewProps = {
  status: AudioStatus;
  issue: AudioIssue | undefined;
  title: string;
  revision: number;
  onStart: () => void;
  onSilent: () => void;
};

/** The presentation, without the stores (so the states can be rendered in tests). */
export function StartAudioView({ status, issue, title, revision, onStart, onSilent }: StartAudioViewProps) {
  const starting = status === "starting";
  return (
    <section className="cs-start" data-ctl="view.start" aria-label="Start audio" aria-busy={starting}>
      <Tape size="l">{title}</Tape>
      <p className="cs-start__meta">Opened in this browser {"·"} revision r{revision}</p>
      <button type="button" className="cs-bigkey" data-ctl="start.audio" disabled={starting} aria-label={starting ? "Starting the sound engine" : "Start audio"} onClick={onStart}>
        <IconSpeaker />
      </button>
      <h2 className="cs-start__head">{starting ? "Starting the sound engine…" : status === "error" ? "The sound didn't start" : "Tap to start audio"}</h2>
      {starting && (
        <div className="cs-progress" role="progressbar" aria-label="Loading the sound engine">
          <i />
        </div>
      )}
      {status === "error" && issue !== undefined ? (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="start.error">
          <b>{issue.title}.</b> {issue.fix}
          {issue.detail !== undefined && <span className="cs-banner__detail">{issue.detail}</span>}
        </div>
      ) : (
        <p className="cs-start__text">Chrome keeps sound off until you tap once. Your song is loaded and ready.</p>
      )}
      <dl className="cs-plate cs-start__info">
        <div>
          <dt className="cs-lbl">Output</dt>
          <dd>Default device</dd>
        </div>
        <div>
          <dt className="cs-lbl">Mode</dt>
          <dd>Steady playback {"·"} 48 kHz</dd>
        </div>
      </dl>
      <Key ctl="start.silent" variant="ghost" label="Edit without sound" onClick={onSilent} />
    </section>
  );
}

export function StartAudio({ onSilent }: { onSilent: () => void }) {
  const status = useAudio((s) => s.status);
  const issue = useAudio((s) => s.issue);
  const title = useSynth((s) => s.song.title);
  const revision = useSynth((s) => s.song.revision);
  return <StartAudioView status={status} issue={issue} title={title} revision={revision} onStart={() => void startAudio()} onSilent={onSilent} />;
}
