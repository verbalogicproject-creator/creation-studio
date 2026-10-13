import { HqFxView } from "./parts/HqFxView.tsx";
// The Synth tab: header, transport bar, one view at a time, the view navigation, and the sheets
// (Dev panel, Sing). It takes the whole screen; the app hides its own masthead and dock here, so
// there is only one bottom bar.
//
// Before the audio has started the Rack view shows the first-run "tap to start audio" state; a
// browser that can't run the engine gets one screen saying what is missing.
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useAudio } from "./audio.ts";
import { MIGRATION_NOTICE, migrationCommands, needsMigration } from "./bay.ts";
import { setAgentControl } from "./bridge-control.ts";
import { synthStore } from "./store.ts";
import { mountCanvasCompiler } from "./canvasCompile.ts";
import { session } from "./session.ts";
import { checkSupport } from "./support.ts";
import { DevPanel } from "./parts/DevPanel.tsx";
import { EmptyView } from "./parts/EmptyView.tsx";
import { DrumsView } from "./parts/DrumKitPanel.tsx";
import { Header } from "./parts/Header.tsx";
import { MacrosView } from "./parts/MacrosView.tsx";
import { MixerView } from "./parts/MixerView.tsx";
import { RackView } from "./parts/RackView.tsx";
import { RollView } from "./parts/RollView.tsx";
import { SingSheet } from "./parts/SingSheet.tsx";
import { StartAudio } from "./parts/StartAudio.tsx";
import { SyncNotice } from "./parts/SyncNotice.tsx";
import { TransportBar } from "./parts/TransportBar.tsx";
import { Unsupported } from "./parts/Unsupported.tsx";
import { ViewNav, type ViewId } from "./parts/ViewNav.tsx";
import { WireBar, WireHost } from "./parts/Wire.tsx";
import { PlaylistView } from "./parts/PlaylistView.tsx";
import { openBlockInRoll } from "./playlistui.ts";
import "./synth.css";
import "./wire.css";
import "./playlist.css";

type Sheets = "dev" | "sing" | null;

// The desktop workspace (DK2–DK5) is built behind a switch until its parity lists reach zero: `?desk=1` in the address,
// or `#synth?desk=1`. The phone page below stays what it is.
const Desk = lazy(() => import("../../desk/Desk.tsx"));
/**
 * The desk is the desktop's Synth tab (DK5): on a wide screen with a mouse it opens by default; the phone keeps the page.
 * `?desk=1` forces the desk anywhere, `?desk=0` forces the page (in the search or after the hash).
 */
export function deskWanted(loc: { search: string; hash: string } | undefined = globalThis.location, desktop: () => boolean = isDesktop): boolean {
  if (loc === undefined) return false;
  const flag = new URLSearchParams(loc.search).get("desk") ?? new URLSearchParams(loc.hash.split("?")[1] ?? "").get("desk");
  if (flag === "1") return true;
  if (flag === "0") return false;
  return desktop();
}

/** A desktop: a wide screen and a fine pointer (a mouse or trackpad). */
export const isDesktop = (): boolean => typeof matchMedia === "function" && matchMedia("(min-width: 1100px) and (pointer: fine)").matches;

/** Ctrl/Cmd+Z undoes, Shift+Ctrl/Cmd+Z and Ctrl+Y redo, except while typing in a field. */
function useUndoKeys(on: boolean) {
  useEffect(() => {
    // The desk has its own key map (desk/commands.ts): two listeners would undo twice.
    if (!on) return;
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
  }, [on]);
}

/**
 * A song saved before the patch bay keeps macro targets in its patches and track colours in node data. Whenever the open song has any,
 * move them onto the table (and onto `Channel.colour`) in ONE envelope, without an undo step, and say so once.
 */
function useMigration() {
  useEffect(() => {
    const run = () => {
      const state = synthStore.getState();
      if (!needsMigration(state.song)) return;
      const commands = migrationCommands(state.song);
      if (commands.length > 0) state.migrate("Move connections onto the song's table", commands, MIGRATION_NOTICE);
    };
    run();
    return synthStore.subscribe((state, previous) => {
      if (state.song !== previous.song) run();
    });
  }, []);
}

/** How often the tab looks for changes made elsewhere (an agent through MCP, another tab) while it is visible and nothing is unsaved. */
const REFRESH_MS = 4000;

/** Open the last song from the server, and keep watching it. */
function useSongSync() {
  useEffect(() => {
    void session.open();
    const look = () => {
      if (document.visibilityState === "visible") void session.refresh();
    };
    const id = window.setInterval(look, REFRESH_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
}

export default function Synth({ onBack }: { onBack: () => void }) {
  const missing = useMemo(() => checkSupport(), []);
  const [view, setView] = useState<ViewId>("rack");
  const [sheet, setSheet] = useState<Sheets>(null);
  const [silent, setSilent] = useState(false);
  const ready = useAudio((s) => s.status === "ready");
  useEffect(() => {
    const open = () => setView("fx");
    window.addEventListener("synth:open-hqfx", open);
    return () => window.removeEventListener("synth:open-hqfx", open);
  }, []);
  const desk = useMemo(() => missing.length === 0 && deskWanted(), [missing]);
  useUndoKeys(!desk);
  useSongSync();
  useMigration();
  useEffect(() => mountCanvasCompiler(synthStore), []);
  // Leaving the tab keeps the session (P2.1): the engine and the transport belong to it, so playback carries on and the
  // dock shows it. Agent control goes off: it is only ever on while the tab is open and the user allowed it.
  useEffect(() => () => setAgentControl(false), []);

  if (desk) {
    return (
      <Suspense fallback={<p className="empty" style={{ padding: 24 }}>Loading the desk...</p>}>
        <Desk onBack={onBack} />
      </Suspense>
    );
  }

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
    <div className="cs-app" data-ctl="synth" data-view={view}>
      <Header onBack={onBack} onDev={() => setSheet("dev")} />
      <TransportBar />
      <main className="cs-view" id="synth-view">
        <WireBar />
        <SyncNotice />
        {view === "rack" ? ready || silent ? <RackView /> : <StartAudio onSilent={() => setSilent(true)} /> : view === "fx" ? <HqFxView /> : view === "mixer" ? <MixerView /> : view === "drums" ? <DrumsView /> : view === "roll" ? <RollView onLeave={() => setView("rack")} /> : view === "mod" ? <MacrosView /> : view === "playlist" ? <PlaylistView onOpen={(t) => setView(openBlockInRoll(t))} /> : <EmptyView id={view} onRack={() => setView("rack")} />}
      </main>
      <ViewNav view={view} onView={setView} onSing={() => setSheet("sing")} />
      <WireHost />
      <SingSheet open={sheet === "sing"} onClose={() => setSheet(null)} />
      <DevPanel open={sheet === "dev"} onClose={() => setSheet(null)} />
    </div>
  );
}
