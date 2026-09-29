// The Synth tab: header, transport bar, one view at a time, the view navigation, and the sheets
// (Dev panel, Sing). It takes the whole screen; the app hides its own masthead and dock here, so
// there is only one bottom bar.
//
// Before the audio has started the Rack view shows the first-run "tap to start audio" state; a
// browser that can't run the engine gets one screen saying what is missing.
import { useEffect, useMemo, useState } from "react";
import { disposeAudio, useAudio } from "./audio.ts";
import { synthStore } from "./store.ts";
import { checkSupport } from "./support.ts";
import { DevPanel } from "./parts/DevPanel.tsx";
import { EmptyView } from "./parts/EmptyView.tsx";
import { Header } from "./parts/Header.tsx";
import { RackView } from "./parts/RackView.tsx";
import { SingSheet } from "./parts/SingSheet.tsx";
import { StartAudio } from "./parts/StartAudio.tsx";
import { TransportBar } from "./parts/TransportBar.tsx";
import { Unsupported } from "./parts/Unsupported.tsx";
import { ViewNav, type ViewId } from "./parts/ViewNav.tsx";
import "./synth.css";

type Sheets = "dev" | "sing" | null;

/** Ctrl/Cmd+Z undoes, Shift+Ctrl/Cmd+Z and Ctrl+Y redo, except while typing in a field. */
function useUndoKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) synthStore.getState().undo();
      else if ((k === "z" && e.shiftKey) || k === "y") synthStore.getState().redo();
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}

export default function Synth({ onBack }: { onBack: () => void }) {
  const missing = useMemo(() => checkSupport(), []);
  const [view, setView] = useState<ViewId>("rack");
  const [sheet, setSheet] = useState<Sheets>(null);
  const [silent, setSilent] = useState(false);
  const ready = useAudio((s) => s.status === "ready");
  useUndoKeys();
  // Leaving the tab frees the audio thread and the worker; coming back starts from a tap again.
  useEffect(() => () => disposeAudio(), []);

  if (missing.length > 0) {
    return (
      <div className="cs-app cs-app--unsupported">
        <Header onBack={onBack} />
        <main className="cs-view">
          <Unsupported missing={missing} />
        </main>
      </div>
    );
  }

  return (
    <div className="cs-app" data-ctl="synth">
      <Header onBack={onBack} onDev={() => setSheet("dev")} />
      <TransportBar />
      <main className="cs-view" id="synth-view">
        {view === "rack" ? ready || silent ? <RackView /> : <StartAudio onSilent={() => setSilent(true)} /> : <EmptyView id={view} onRack={() => setView("rack")} />}
      </main>
      <ViewNav view={view} onView={setView} onSing={() => setSheet("sing")} />
      <SingSheet open={sheet === "sing"} onClose={() => setSheet(null)} />
      <DevPanel open={sheet === "dev"} onClose={() => setSheet(null)} />
    </div>
  );
}
