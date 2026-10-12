import { installDevDirector } from "../debug/dev-director.ts";
import { installSag } from "./sag/live.ts";
import { sagIds } from "./sag/ids.ts";
import { mountPerformance, performanceKey, releaseAll } from "./performance/controller.ts";
import { useCallback, useEffect, useRef, useState } from "react";
import { TransportBar } from "../pages/Synth/parts/TransportBar.tsx";
import { session, useSession } from "../pages/Synth/session.ts";
import { COMMANDS, PINNED, WINDOWS } from "./registry.ts";
import { reconcileWorkspace, useWorkspace, workspaceStore } from "./workspace.ts";
import type { WindowState } from "@creation-studio/synth";
import { bodyFor } from "./bodies.ts";
import "./windows/index.ts";
import { windowTitle } from "./titles.ts";
import { useSynth } from "../pages/Synth/store.ts";
import { commandContext, handleDeskKey, runCommand } from "./commands.ts";
import { closeAllDetached, openDetached, popupOf, syncDetached } from "./detach.ts";
import { Window } from "./Window.tsx";
import { CableLayer } from "./cables/CableLayer.tsx";
import { WiringMode } from "./cables/WiringMode.tsx";
import { useWire } from "../pages/Synth/wire.ts";
import { Browser } from "./Browser.tsx";
import { StatusBar } from "./StatusBar.tsx";
import { ContextMenu } from "./ContextMenu.tsx";
import { Palette } from "./Palette.tsx";
import type { Guide } from "./layout.ts";
import "../pages/Synth/synth.css";
import "./desk.css";

/** A built window's body (bodies.ts); the rest show their placeholder (Window.tsx) until their stage builds them. */
function bodyOf(w: WindowState) {
  const Body = bodyFor(w.type);
  return Body ? <Body window={w} /> : undefined;
}

const windowCommands = COMMANDS.filter((c) => WINDOWS.some((w) => w.status !== "hidden" && w.command === c.id));
const menus = [...new Set(COMMANDS.map((c) => c.menu))];
export default function Desk({ onBack }: { onBack(): void }) {
  const root = useRef<HTMLDivElement>(null);
  const bench = useRef<HTMLDivElement>(null);
  const windows = useWorkspace((s) => s.windows);
  const focused = useWorkspace((s) => s.focused);
  const size = useWorkspace((s) => s.bench);
  const width = useWorkspace((s) => s.browserWidth);
  const cables = useWorkspace((s) => s.cableMode);
  const wiring = useWire((s) => s.on);
  const snap = useWorkspace((s) => s.snap);
  const layouts = useWorkspace((s) => s.layouts);
  const problem = useWorkspace((s) => s.problem);
  const title = useSession("title");
  const song = useSynth((s) => s.song);
  const notice = useSession("notice");
  const [guides, setGuides] = useState<Guide[]>([]);
  const [palette, setPalette] = useState(false);
  const [saveLayout, setSaveLayout] = useState(false);
  const [layoutName, setLayoutName] = useState("");
  const [menu, setMenu] = useState<string>();
  const [context, setContext] = useState<{ x: number; y: number }>();
  const [error, setError] = useState<string>();
  const focusBench = useCallback(() => { workspaceStore.getState().focus(undefined); bench.current?.focus(); }, []);
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const closeContext = useCallback(() => setContext(undefined), []);
  const openPalette = useCallback(() => { setMenu(undefined); setContext(undefined); setPalette(true); }, []);
  const openSave = useCallback(() => { setMenu(undefined); setContext(undefined); setSaveLayout(true); }, []);
  const run = useCallback((id: string) => {
    setError(undefined);
    const result = runCommand(id, commandContext(openPalette, openSave));
    if (result instanceof Promise) result.catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [openPalette, openSave]);
  useEffect(() => installSag(document, (id) => runCommand(id, commandContext(openPalette, openSave))), [openPalette, openSave]);
  useEffect(() => installDevDirector(window), []);
  // Detach: the popup is opened from the click (a browser refuses it otherwise). Its keys go to the desk's command map.
  const detach = useCallback((w: WindowState, windowTitle: string): boolean => {
    const element = root.current;
    if (!element) return false;
    const popup = openDetached({
      id: w.id, title: windowTitle, rect: w,
      onKey: (e) => e.type === "keyup" ? performanceKey(e, false) : handleDeskKey(e, element, commandContext(openPalette, openSave), true),
      onBlur: releaseAll,
      onClosed: () => workspaceStore.getState().attach(w.id),
    });
    if (!popup) { setError("The browser blocked the pop-up window. Allow pop-ups for this site, then press Detach again. The window stays here."); return false; }
    setError(undefined);
    workspaceStore.getState().detach(w.id);
    return true;
  }, [openPalette, openSave]);
  // A popup lives only while its window is detached: closing, docking, a layout or a song change closes it; a detached window
  // with no popup (the desk was left and reopened) is docked again.
  useEffect(() => {
    syncDetached(windows);
    for (const w of windows) if (w.detached && !popupOf(w.id)) workspaceStore.getState().attach(w.id);
  }, [windows]);
  useEffect(() => closeAllDetached, []);
  useEffect(mountPerformance, []);
  useEffect(() => { void session.open().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e))); }, []);
  // The workspace follows the open song: its own layout per song, and windows whose subject is gone are closed.
  useEffect(() => session.onSong((song, id) => reconcileWorkspace(song, id)), []);
  useEffect(() => {
    const element = bench.current;
    if (!element) throw new Error("The desk needs a mounted bench.");
    const measure = () => {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) workspaceStore.getState().setBench({ w: Math.max(280, rect.width), h: Math.max(160, rect.height) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [width]);
  useEffect(() => {
    const element = root.current;
    if (!element) throw new Error("The key map needs a mounted desk root.");
    const keys = (e: KeyboardEvent) => handleDeskKey(e, element, commandContext(openPalette, openSave));
    const release = (e: KeyboardEvent) => performanceKey(e, false);
    const failed = (e: Event) => { const detail: unknown = (e as CustomEvent<unknown>).detail; setError(detail instanceof Error ? detail.message : String(detail)); };
    element.ownerDocument.addEventListener("keyup", release);
    element.addEventListener("keydown", keys, true); element.addEventListener("desk-command-error", failed);
    return () => { element.ownerDocument.removeEventListener("keyup", release); element.removeEventListener("keydown", keys, true); element.removeEventListener("desk-command-error", failed); };
  }, [openPalette, openSave]);
  return <div ref={root} className="desk" data-cable-mode={cables} tabIndex={-1}>
    <div className="desk-transport" data-pinned={PINNED.transport?.join(",")}>
      <button type="button" onClick={onBack} data-hint="Back to Creation Studio">Back</button><span className="desk-song-title">{title}</span><TransportBar enableRecording />
    </div>
    <nav className="desk-windowbar" aria-label="Window bar">
      {menus.map((group) => <div className="desk-menu-anchor" key={group}><button type="button" aria-haspopup="menu" aria-expanded={menu === group} onClick={() => setMenu(menu === group ? undefined : group)}>{group}</button>
        {menu === group && <ContextMenu label={group} commands={group === "Windows" ? windowCommands : COMMANDS.filter((c) => c.menu === group)} onRun={run} onClose={closeMenu} />}
      </div>)}
      {WINDOWS.filter((w) => ["playlist", "roll", "rack", "mixer"].includes(w.type)).map((w) => <button type="button" key={w.type} data-sag-id={sagIds.command(w.command)} aria-pressed={windows.some((win) => win.type === w.type && !win.minimised)} data-hint={`Show or minimise ${w.title}`} onClick={() => {
        const current = windows.find((win) => win.type === w.type && !win.minimised);
        if (current) workspaceStore.getState().minimise(current.id); else run(w.command);
      }}>{w.title}</button>)}
      <span className="desk-bar-spacer" />
      <button type="button" data-sag-id={sagIds.command("view.cables")} onClick={() => run("view.cables")} data-hint="Cycle cable visibility: Full, Dim, Focused, Off">Cables: {cables[0].toUpperCase() + cables.slice(1)}</button>
      <button type="button" aria-pressed={wiring} data-sag-id={sagIds.command("cables.wire")} onClick={() => run("cables.wire")} data-hint="Wiring mode (W). Pick a source and a parameter. Esc drops the pick or leaves wiring.">Wire: {wiring ? "On" : "Off"}</button>
      <button type="button" aria-pressed={snap} data-sag-id={sagIds.command("view.snap")} onClick={() => run("view.snap")} data-hint="Snap window edges within 8 px">Snap</button>
      <button type="button" data-sag-id={sagIds.command("view.tile")} onClick={() => run("view.tile")}>Tile</button>
      <div className="desk-menu-anchor"><button type="button" aria-haspopup="menu" aria-expanded={menu === "Layouts"} onClick={() => setMenu(menu === "Layouts" ? undefined : "Layouts")}>Layouts</button>
        {menu === "Layouts" && <ContextMenu label="Layouts" commands={[...COMMANDS.filter((c) => c.id.startsWith("view.layout.")), ...layouts.map((l) => ({ id: `saved:${l.name}`, label: l.name, menu: "Layouts" }))]} onRun={(id) => { if (id.startsWith("saved:")) workspaceStore.getState().applyLayout(id.slice(6)); else run(id); }} onClose={closeMenu} />}
      </div>
      {windows.filter((w) => w.minimised).map((w) => <button type="button" key={w.id} onClick={() => workspaceStore.getState().restore(w.id)} data-hint="Restore the minimised window">{WINDOWS.find((d) => d.type === w.type)?.title ?? w.type}</button>)}
    </nav>
    {(error || problem || notice) && <div className="desk-notice" role="alert">{error ?? problem ?? notice}</div>}
    <main className="desk-workspace"><Browser /><div className="desk-bench-scroll"><div ref={bench} className="desk-bench" data-wiring={wiring ? "true" : undefined} tabIndex={0} aria-label="Bench" onPointerDown={(e) => { if (e.target === e.currentTarget) focusBench(); }} onContextMenu={(e) => {
      if (e.target !== e.currentTarget) return;
      e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setContext({ x: Math.max(0, Math.min(e.clientX - r.left, size.w - 260)), y: Math.max(0, Math.min(e.clientY - r.top, size.h - 260)) });
    }}>
      <CableLayer bench={bench} />
      <WiringMode bench={bench} />
      {windows.map((w) => <Window key={w.id} window={w} title={windowTitle(w, song)} bench={size} onGuides={setGuides} onBenchFocus={focusBench} onDetach={detach}>{bodyOf(w)}</Window>)}
      {windows.length === 0 && <p className="desk-bench-empty">Open a window from Windows, or choose a layout.</p>}
      {guides.map((g) => <div key={g.axis} className={`desk-guide desk-guide-${g.axis}`} style={g.axis === "x" ? { left: g.at } : { top: g.at }} />)}
      {context && <ContextMenu label="Bench actions" commands={COMMANDS.filter((c) => c.menu === "View")} onRun={run} onClose={closeContext} x={context.x} y={context.y} />}
      {palette && <Palette onRun={run} onClose={() => { setPalette(false); focusBench(); }} />}
      {saveLayout && <div className="desk-overlay"><form className="desk-palette" role="dialog" aria-modal="true" aria-label="Save current layout" onSubmit={(e) => {
        e.preventDefault(); workspaceStore.getState().saveLayout(layoutName); if (!workspaceStore.getState().problem) { setSaveLayout(false); setLayoutName(""); focusBench(); }
      }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") { setSaveLayout(false); focusBench(); } }}>
        <label htmlFor="desk-layout-name">Layout name</label><input autoFocus id="desk-layout-name" maxLength={60} required value={layoutName} onChange={(e) => setLayoutName(e.target.value)} />
        <button type="submit">Save layout</button><button type="button" onClick={() => { setSaveLayout(false); focusBench(); }}>Cancel</button>
      </form></div>}
    </div></div></main>
    <StatusBar root={root} />
    <span className="desk-sr">{focused ? "Window focused" : "Bench focused"}</span>
  </div>;
}
