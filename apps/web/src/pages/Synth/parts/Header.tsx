// The Synth tab's header: back to the studio, the project name on tape, undo and redo, the
// revision badge, and the small Dev key.
import { IconBack, IconCheck, IconDev, IconRedo, IconUndo } from "../controls/icons.tsx";
import { Key } from "../controls/Key.tsx";
import { LiveLamp } from "./LiveLamp.tsx";
import { Tape } from "../controls/Tape.tsx";
import { useBridge } from "../bridge-client.ts";
import { saveBadge, synthStore, useSynth } from "../store.ts";

function RevisionBadge() {
  const kind = useSynth((s) => saveBadge(s).kind);
  const text = useSynth((s) => saveBadge(s).text);
  return (
    <span className={`cs-rev cs-rev--${kind}`} data-ctl="header.revision" role="status">
      {kind === "saved" && <IconCheck />}
      {kind === "unsaved" && <i className="cs-rev__ring" aria-hidden="true" />}
      <span>{text}</span>
    </span>
  );
}

/** Visible whenever "Allow agent control" is on: an agent can drive this tab. */
function AgentIndicator() {
  const enabled = useBridge((s) => s.enabled);
  const connected = useBridge((s) => s.connected);
  if (!enabled) return null;
  return (
    <span className={`cs-agent${connected ? " is-live" : ""}`} data-ctl="header.agent" role="status" title="An agent may play, seek and edit this tab. Switch it off in the Dev panel.">
      <i className="cs-agent__lamp" aria-hidden="true" />
      <span>{connected ? "Agent on" : "Agent…"}</span>
    </span>
  );
}

export function Header({ onBack, onDev }: { onBack: () => void; onDev?: () => void }) {
  const title = useSynth((s) => s.song.title);
  const canUndo = useSynth((s) => s.undoStack.length > 0);
  const canRedo = useSynth((s) => s.redoStack.length > 0);
  return (
    <header className="cs-hdr">
      <Key ctl="header.back" variant="ghost" ariaLabel="Back to Fractal Creation Studio" icon={<IconBack />} label="Studio" className="cs-hdr__back" onClick={onBack} />
      <h1 className="cs-hdr__title">Synth</h1>
      <span className="cs-hdr__name">
        <Tape size="s" ctl="header.title" title={title}>
          {title}
        </Tape>
      </span>
      <Key ctl="header.undo" variant="ghost" square ariaLabel="Undo" title="Undo" icon={<IconUndo />} disabled={!canUndo} onClick={() => synthStore.getState().undo()} />
      <Key ctl="header.redo" variant="ghost" square ariaLabel="Redo" title="Redo" icon={<IconRedo />} disabled={!canRedo} onClick={() => synthStore.getState().redo()} />
      <LiveLamp />
      <AgentIndicator />
      <RevisionBadge />
      {onDev !== undefined && <Key ctl="header.dev" variant="ghost" square ariaLabel="Developer panel" title="Developer panel" icon={<IconDev />} onClick={onDev} />}
    </header>
  );
}
