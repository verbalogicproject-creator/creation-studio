import { installDevDirector } from "../debug/dev-director.ts";
import { installSag } from "./sag/live.ts";
import { sagIds } from "./sag/ids.ts";
import { mountPerformance, performanceKey, releaseAll } from "./performance/controller.ts";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TransportBar } from "../pages/Synth/parts/TransportBar.tsx";
import { session, useSession } from "../pages/Synth/session.ts";
import { COMMANDS, PINNED, WINDOWS } from "./registry.ts";
import { MenuBar } from "./menu/MenuBar.tsx";
import { MenuHost } from "./menu/MenuHost.tsx";
import { APP_NAME, BRAND } from "../brand.ts";
import { reconcileWorkspace, useWorkspace, workspaceStore } from "./workspace.ts";
import type { WindowState } from "@creation-studio/synth";
import { bodyFor } from "./bodies.ts";
import "./windows/index.ts";
import { windowTitle } from "./titles.ts";
import { synthStore, useSynth } from "../pages/Synth/store.ts";
import { commandContext, handleDeskKey, runCommand } from "./commands.ts";
import { closeAllDetached, menuPlacement, openDetached, popupOf, syncDetached } from "./detach.ts";
import { Window } from "./Window.tsx";
import { CableLayer } from "./cables/CableLayer.tsx";
import { WiringMode } from "./cables/WiringMode.tsx";
import { useWire } from "../pages/Synth/wire.ts";
import { Browser } from "./Browser.tsx";
import { StatusBar } from "./StatusBar.tsx";
import { ContextMenu } from "./ContextMenu.tsx";
import { contextAction, menuFor, routeOf, type Probe, type Route } from "./contextmenu.ts";
import { selectOnBus } from "./followSelection.ts";
import { SelectionMarks } from "./SelectionMarks.tsx";
import { ValueEntry } from "./ValueEntry.tsx";
import { useBrowserShown } from "./browserState.ts";
import type { VerbTarget } from "./verbs.ts";
import { Palette } from "./Palette.tsx";
import type { Guide } from "./layout.ts";
import { FileNameTag } from "./menu/FileNameTag.tsx";
import "../pages/Synth/synth.css";
import "./desk.css";

/** A built window's body (bodies.ts); the rest show their placeholder (Window.tsx) until their stage builds them. */
function bodyOf(w: WindowState) {
  const Body = bodyFor(w.type);
  return Body ? <Body window={w} /> : undefined;
}

const MENU_LABEL: Record<Route["kind"], string> = { lane: "Lane actions", clip: "Clip actions", note: "Note actions", knob: "Knob actions", strip: "Track actions", rackrow: "Track actions", cable: "Cable actions", window: "Window actions", bench: "Bench actions", range: "Range actions" };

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
  const songId = useSession("songId");
  const song = useSynth((s) => s.song);
  const notice = useSession("notice");
  const [guides, setGuides] = useState<Guide[]>([]);
  const [palette, setPalette] = useState(false);
  const [saveLayout, setSaveLayout] = useState(false);
  const [layoutName, setLayoutName] = useState("");
  const [menu, setMenu] = useState<string>();
  const [context, setContext] = useState<{ x: number; y: number; route: Route }>();
  /** A right-click in a detached window: the menu is drawn inside that popup, in the popup's own coordinates. */
  const [popupMenu, setPopupMenu] = useState<{ id: string; x: number; y: number; route: Route }>();
  const keymap = useWorkspace((s) => s.keymap);
  const browserShown = useBrowserShown((s) => s.shown);
  const [error, setError] = useState<string>();
  const focusBench = useCallback(() => { workspaceStore.getState().focus(undefined); bench.current?.focus(); }, []);
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const closeContext = useCallback(() => setContext(undefined), []);
  const openPalette = useCallback(() => { setMenu(undefined); setContext(undefined); setPalette(true); }, []);
  const openSave = useCallback(() => { setMenu(undefined); setContext(undefined); setSaveLayout(true); }, []);
  const closePopupMenu = useCallback(() => setPopupMenu(undefined), []);
  const openPopupRouted = useCallback((id: string, e: MouseEvent) => {
    const action = contextAction(e.target as unknown as Probe);
    if (action === "native" || action === "own") return;
    e.preventDefault();
    if (action !== "route") return;
    const view = popupOf(id)?.view;
    const state = workspaceStore.getState();
    const owner = state.windows.find((w) => w.id === id);
    const route = routeOf(e.target as unknown as Probe, synthStore.getState().song, owner && { id: owner.id, type: owner.type });
    selectOnBus(route.select);
    setMenu(undefined); setContext(undefined);
    setPopupMenu({ id, ...menuPlacement(view ?? window, e), route });
  }, []);
  // Detach: the popup is opened from the click (a browser refuses it otherwise). Its keys go to the desk's command map.
  const detach = useCallback((w: WindowState, windowTitle: string): boolean => {
    const element = root.current;
    if (!element) return false;
    const popup = openDetached({
      id: w.id, title: windowTitle, rect: w,
      onKey: (e) => e.type === "keyup" ? performanceKey(e, false) : handleDeskKey(e, element, commandContext(openPalette, openSave), true),
      onContextMenu: (e) => openPopupRouted(w.id, e),
      onBlur: releaseAll,
      onClosed: () => workspaceStore.getState().attach(w.id),
    });
    if (!popup) { setError("The browser blocked the pop-up window. Allow pop-ups for this site, then press Detach again. The window stays here."); return false; }
    setError(undefined);
    workspaceStore.getState().detach(w.id);
    return true;
  }, [openPalette, openSave, openPopupRouted]);
  const detachById = useCallback((id: string): boolean => {
    const w = workspaceStore.getState().windows.find((x) => x.id === id);
    if (!w) throw new Error("That window is not open.");
    return detach(w, windowTitle(w, synthStore.getState().song));
  }, [detach]);
  const run = useCallback((id: string, target?: VerbTarget) => {
    setError(undefined);
    let result: void | Promise<void>;
    try { result = runCommand(id, commandContext(openPalette, openSave, { ...(target ? { target } : {}), detach: detachById })); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); return; }
    if (result instanceof Promise) result.catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [openPalette, openSave, detachById]);
  // Right-click anywhere on the desk opens the menu of the object under the cursor (contextmenu.ts), after putting it on the
  // selection bus. Chrome's own menu stays only in text fields; a control that opens its own menu (a knob) is left alone.
  const openRouted = useCallback((e: { target: EventTarget | null; clientX: number; clientY: number }) => {
    const rect = bench.current?.getBoundingClientRect();
    const state = workspaceStore.getState();
    const focusedWindow = state.windows.find((w) => w.id === state.focused);
    const route = routeOf(e.target as unknown as Probe, synthStore.getState().song, focusedWindow && { id: focusedWindow.id, type: focusedWindow.type });
    selectOnBus(route.select);
    setMenu(undefined);
    setContext({ x: Math.max(0, Math.min(e.clientX - (rect?.left ?? 0), size.w - 260)), y: Math.max(0, Math.min(e.clientY - (rect?.top ?? 0), size.h - 260)), route });
  }, [size.w, size.h]);
  // A right-click inside a popup reaches this tree through the portal; the popup's own listener (detach.ts) already answered it.
  const inPopup = (e: React.MouseEvent) => (e.target as Node).ownerDocument !== document;
  const contextCapture = (e: React.MouseEvent) => {
    if (inPopup(e)) return;
    const action = contextAction(e.target as unknown as Probe);
    if (action === "native" || action === "own") return;
    e.preventDefault();
    if (action === "route") { e.stopPropagation(); openRouted(e); }
  };
  useEffect(() => installSag(document, (id) => runCommand(id, commandContext(openPalette, openSave))), [openPalette, openSave]);
  useEffect(() => installDevDirector(window), []);
  // A popup lives only while its window is detached: closing, docking, a layout or a song change closes it; a detached window
  // with no popup (the desk was left and reopened) is docked again.
  useEffect(() => {
    syncDetached(windows);
    setPopupMenu((m) => m && windows.some((w) => w.id === m.id && w.detached) ? m : undefined);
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
    // When a re-render removes the focused control (an undo that closes a clip's editor), focus falls to the page body and keys
    // would no longer reach the desk: with nothing focused, the desk still answers them (Ctrl+Z twice in a row).
    const doc = element.ownerDocument;
    const orphan = (e: KeyboardEvent) => { if (e.target === doc.body || e.target === doc.documentElement) handleDeskKey(e, element, commandContext(openPalette, openSave), true); };
    doc.addEventListener("keyup", release); doc.addEventListener("keydown", orphan);
    element.addEventListener("keydown", keys, true); element.addEventListener("desk-command-error", failed);
    return () => { doc.removeEventListener("keyup", release); doc.removeEventListener("keydown", orphan); element.removeEventListener("keydown", keys, true); element.removeEventListener("desk-command-error", failed); };
  }, [openPalette, openSave]);
  return <div ref={root} className="desk" data-cable-mode={cables} tabIndex={-1} onContextMenuCapture={contextCapture} onContextMenu={(e) => { if (!inPopup(e) && !e.defaultPrevented && contextAction(e.target as unknown as Probe) !== "native") { e.preventDefault(); openRouted(e); } }}>
    <div className="desk-transport" data-pinned={PINNED.transport?.join(",")}>
      <span className="desk-brand"><img src={BRAND.wordmark} alt={APP_NAME} height={26} /></span><button type="button" onClick={onBack} data-hint={`Back to ${APP_NAME}`}>Back</button><span className="desk-song-title">{title}</span><FileNameTag songId={songId} /><TransportBar enableRecording />
    </div>
    <nav className="desk-windowbar" aria-label="Window bar">
      <MenuBar run={run} />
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
        {menu === "Layouts" && <ContextMenu label="Layouts" keymap={keymap} commands={[...COMMANDS.filter((c) => c.id.startsWith("view.layout.")), ...layouts.map((l) => ({ id: `saved:${l.name}`, label: l.name, menu: "Layouts" }))]} onRun={(id) => { if (id.startsWith("saved:")) workspaceStore.getState().applyLayout(id.slice(6)); else run(id); }} onClose={closeMenu} />}
      </div>
      {windows.filter((w) => w.minimised).map((w) => <button type="button" key={w.id} onClick={() => workspaceStore.getState().restore(w.id)} data-hint="Restore the minimised window">{WINDOWS.find((d) => d.type === w.type)?.title ?? w.type}</button>)}
    </nav>
    {(error || problem || notice) && <div className="desk-notice" role="alert">{error ?? problem ?? notice}</div>}
    <main className="desk-workspace">{browserShown && <Browser />}<div className="desk-bench-scroll"><div ref={bench} className="desk-bench" data-wiring={wiring ? "true" : undefined} tabIndex={0} aria-label="Bench" onPointerDown={(e) => { if (e.target === e.currentTarget) focusBench(); }}>
      <CableLayer bench={bench} />
      <WiringMode bench={bench} />
      {windows.map((w) => <Window key={w.id} window={w} title={windowTitle(w, song)} bench={size} onGuides={setGuides} onBenchFocus={focusBench} onDetach={detach}>{bodyOf(w)}</Window>)}
      {windows.length === 0 && <p className="desk-bench-empty">Open a window from Windows, or choose a layout.</p>}
      {guides.map((g) => <div key={g.axis} className={`desk-guide desk-guide-${g.axis}`} style={g.axis === "x" ? { left: g.at } : { top: g.at }} />)}
      {context && <ContextMenu label={MENU_LABEL[context.route.kind]} commands={menuFor(context.route.kind)} keymap={keymap} onRun={(id) => run(id, context.route.target)} onClose={closeContext} x={context.x} y={context.y} />}
      {palette && <Palette onRun={run} onClose={() => { setPalette(false); focusBench(); }} />}
      {saveLayout && <div className="desk-overlay"><form className="desk-palette" role="dialog" aria-modal="true" aria-label="Save current layout" onSubmit={(e) => {
        e.preventDefault(); workspaceStore.getState().saveLayout(layoutName); if (!workspaceStore.getState().problem) { setSaveLayout(false); setLayoutName(""); focusBench(); }
      }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") { setSaveLayout(false); focusBench(); } }}>
        <label htmlFor="desk-layout-name">Layout name</label><input autoFocus id="desk-layout-name" maxLength={60} required value={layoutName} onChange={(e) => setLayoutName(e.target.value)} />
        <button type="submit">Save layout</button><button type="button" onClick={() => { setSaveLayout(false); focusBench(); }}>Cancel</button>
      </form></div>}
    </div></div></main>
    {popupMenu && popupOf(popupMenu.id) && createPortal(<ContextMenu label={MENU_LABEL[popupMenu.route.kind]} commands={menuFor(popupMenu.route.kind)} keymap={keymap} onRun={(id) => run(id, popupMenu.route.target)} onClose={closePopupMenu} x={popupMenu.x} y={popupMenu.y} />, popupOf(popupMenu.id)!.container)}
    <MenuHost />
    <ValueEntry />
    <SelectionMarks root={root} />
    <StatusBar root={root} />
    <span className="desk-sr">{focused ? "Window focused" : "Bench focused"}</span>
  </div>;
}
