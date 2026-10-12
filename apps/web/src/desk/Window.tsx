import { sagIds, windowRefKey } from "./sag/ids.ts";
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { WindowState } from "@creation-studio/synth";
import { WINDOWS } from "./registry.ts";
import { clampGestureRect, minimumSize, resizeRect, snapRect, type Bench, type Edges, type Guide, type Rect } from "./layout.ts";
import { useWorkspace, workspaceStore } from "./workspace.ts";
import { popupOf, subscribePopups } from "./detach.ts";

export function PlaceholderWindow({ type }: { type: string }) {
  const def = WINDOWS.find((w) => w.type === type);
  return <div className="desk-placeholder"><h2>{def?.title ?? type}</h2><p>{def?.wraps.length ? `Will hold ${def.wraps.join(", ")}.` : "Will hold the project's tools and views."}</p><p>{def ? `Built in ${def.stage}` : "Not in the registry"}</p></div>;
}

type Drag = { pointer: number; x: number; y: number; edge: Edges; rect: Rect };
/** Opens the window in its own browser window; false when the browser refused the popup (the desk says why). Called from the click. */
export type DetachWindow = (win: WindowState, title: string) => boolean;
export function Window({ window: win, bench, onGuides, onBenchFocus, onDetach, children, title: given }: {
  window: WindowState; bench: Bench; onGuides(guides: Guide[]): void; onBenchFocus(): void; onDetach: DetachWindow; children?: ReactNode; title?: string;
}) {
  const focused = useWorkspace((s) => s.focused === win.id);
  const reopen = useWorkspace((s) => s.reopen.includes(win.id));
  const popup = useSyncExternalStore(subscribePopups, () => popupOf(win.id), () => undefined);
  const detached = win.detached && popup !== undefined;
  const section = useRef<HTMLElement>(null);
  const titlebar = useRef<HTMLElement>(null);
  const drag = useRef<Drag | undefined>(undefined);
  useEffect(() => {
    if (focused && !win.minimised && !detached && !section.current?.contains(document.activeElement)) titlebar.current?.focus();
  }, [focused, win.minimised, detached]);
  const [dragging, setDragging] = useState(false);
  const def = WINDOWS.find((w) => w.type === win.type);
  const title = given ?? def?.title ?? win.type;
  useEffect(() => { popup?.setTitle(title); }, [popup, title]);
  const rect = win.maximised ? { x: 0, y: 0, ...bench } : win;
  const begin = (e: PointerEvent<HTMLElement>, edge: Edges) => {
    if (e.button !== 0 || win.maximised || (e.target instanceof HTMLElement && e.target.closest("button"))) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, edge, rect: { x: win.x, y: win.y, w: win.w, h: win.h } };
    setDragging(true);
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const start = drag.current;
    if (!start || start.pointer !== e.pointerId) return;
    const state = workspaceStore.getState();
    const min = minimumSize(win.type);
    const raw = clampGestureRect(resizeRect(start.rect, e.clientX - start.x, e.clientY - start.y, start.edge, min), bench, start.edge, min);
    const snapped = state.snap ? snapRect(raw, bench, state.windows.filter((w) => w.id !== win.id && !w.minimised).map((w) => w.maximised ? { x: 0, y: 0, ...bench } : w), start.edge) : { rect: raw, guides: [] };
    const fitted = clampGestureRect(snapped.rect, bench, start.edge, min);
    state.geometry(win.id, fitted);
    onGuides(snapped.guides.filter((g) => g.at === fitted[g.axis] || g.at === fitted[g.axis] + fitted[g.axis === "x" ? "w" : "h"]));
  };
  const end = () => { drag.current = undefined; setDragging(false); onGuides([]); };
  if (detached) {
    // The body is drawn into the popup's document (a portal), so the stores and the engine are the same objects. Events from
    // the popup still bubble through this section in React, which keeps the window focused when it is clicked.
    return <section role="region" aria-label={`${title} window`} data-window={win.type} className={`desk-window is-detached${focused ? " is-focused" : ""}`} style={{ left: win.x, top: win.y, width: win.w, zIndex: win.z + 1 }} onPointerDownCapture={() => workspaceStore.getState().focus(win.id)}>
      <header className="desk-titlebar desk-detached-bar"><h1>{title}</h1><span className="desk-detached-note">Shown in its own window</span><div className="desk-window-actions">
        <button type="button" aria-label={`Bring back ${title}`} data-hint="Dock the window on the bench again" onClick={() => workspaceStore.getState().attach(win.id)}>Bring back</button>
        <button type="button" data-sag-id={sagIds.windowAction("close", win.type, windowRefKey(win.ref))} aria-label={`Close ${title}`} onClick={() => { workspaceStore.getState().close(win.id); onBenchFocus(); }}>×</button>
      </div></header>
      {createPortal(<div className="desk-window-body desk-detached-body" data-window={win.type}>{children ?? <PlaceholderWindow type={win.type} />}</div>, popup.container)}
    </section>;
  }
  // Hide rather than unmount: future Forge/Designer bodies retain their work while minimised.
  return <section ref={section} hidden={win.minimised} role="region" aria-label={`${title} window`} data-window={win.type} className={`desk-window${focused ? " is-focused" : ""}${dragging ? " is-dragging" : ""}`} style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: win.z + 1 }} onPointerDownCapture={() => workspaceStore.getState().focus(win.id)} onFocusCapture={() => { if (workspaceStore.getState().focused !== win.id) workspaceStore.getState().focus(win.id); }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onBenchFocus(); } }}>
    <header data-sag-id={sagIds.window(win.type, windowRefKey(win.ref))} ref={titlebar} className="desk-titlebar" tabIndex={0} aria-label={`Move ${title}`} data-hint="Drag to move. Arrow keys move by 8 px. Shift and arrows resize." onPointerDown={(e) => begin(e, "move")} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} onKeyDown={(e) => {
      if (e.target !== e.currentTarget || !e.key.startsWith("Arrow")) return;
      e.preventDefault(); e.stopPropagation();
      if (win.maximised) return;
      const dx = e.key === "ArrowRight" ? 8 : e.key === "ArrowLeft" ? -8 : 0;
      const dy = e.key === "ArrowDown" ? 8 : e.key === "ArrowUp" ? -8 : 0;
      workspaceStore.getState().geometry(win.id, resizeRect(win, dx, dy, e.shiftKey ? "se" : "move", minimumSize(win.type)));
    }}>
      <h1>{title}</h1><div className="desk-window-actions">
        <button type="button" data-sag-id={sagIds.windowAction("detach", win.type, windowRefKey(win.ref))} aria-label={`Detach ${title}`} data-hint="Show this window in its own browser window, for a second monitor" onClick={() => { onDetach(win, title); }}>Detach</button>
        <button type="button" data-sag-id={sagIds.windowAction("minimise", win.type, windowRefKey(win.ref))} aria-label={`Minimise ${title}`} onClick={() => { workspaceStore.getState().minimise(win.id); onBenchFocus(); }}>−</button>
        <button type="button" data-sag-id={sagIds.windowAction("maximise", win.type, windowRefKey(win.ref))} aria-label={`${win.maximised ? "Restore" : "Maximise"} ${title}`} onClick={() => workspaceStore.getState().maximise(win.id)}>{win.maximised ? "Restore" : "□"}</button>
        <button type="button" data-sag-id={sagIds.windowAction("close", win.type, windowRefKey(win.ref))} aria-label={`Close ${title}`} onClick={() => { workspaceStore.getState().close(win.id); onBenchFocus(); }}>×</button>
      </div>
    </header>
    {reopen && !win.minimised && <div className="desk-reopen" role="status"><span>This window was in its own window.</span><button type="button" onClick={() => { onDetach(win, title); }}>Open in its own window</button><button type="button" aria-label="Dismiss" onClick={() => workspaceStore.getState().forgetReopen(win.id)}>×</button></div>}
    <div className="desk-window-body">{children ?? <PlaceholderWindow type={win.type} />}</div>
    {!win.maximised && (["n", "s", "e", "w", "ne", "nw", "se", "sw"] as const).map((edge) => <div key={edge} tabIndex={-1} className={`desk-resize desk-resize-${edge}`} aria-label={`Resize ${title}`} data-hint="Drag to resize the window" onPointerDown={(e) => begin(e, edge)} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} />)}
  </section>;
}
