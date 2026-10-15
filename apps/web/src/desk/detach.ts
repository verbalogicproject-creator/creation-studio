// Detach (workspace-spec §6 step 7): a desk window drawn in its own browser window, for a second monitor.
// The popup has no app of its own. The main page renders the window's body into the popup's document with a React portal
// (Window.tsx), so the stores, the engine and the session stay the same objects and the audio keeps playing in the main page.
// This file holds the popup's lifecycle and the pure parts: the style copy, the key forwarding and the reload rule.
import type { Workspace } from "@creation-studio/synth";

// ---- The reload rule ------------------------------------------------------------------------------------------------

/**
 * A browser blocks `window.open` without a tap, so a reload cannot reopen popups. A saved workspace that says `detached`
 * comes back docked; the ids that were detached are returned so each window can offer "Open in its own window".
 */
export function dockAfterReload(ws: Workspace): { workspace: Workspace; reopen: string[] } {
  const reopen = ws.windows.filter((w) => w.detached).map((w) => w.id);
  if (reopen.length === 0) return { workspace: ws, reopen };
  return { workspace: { ...ws, windows: ws.windows.map((w) => w.detached ? { ...w, detached: false } : w) }, reopen };
}

// ---- Copying the page's styles into the popup -------------------------------------------------------------------------

/** What copyStyles needs of an element; a real Element satisfies it, and so does a fake in a test. */
export type StyleNode = {
  tagName: string;
  textContent: string | null;
  getAttribute(name: string): string | null;
  /** A link's absolute address (the popup is an about:blank page, so a relative address would not resolve). */
  href?: string;
};
export type StyleTarget = StyleNode & { setAttribute(name: string, value: string): void; remove(): void };
export type StyleDoc = {
  head: { children: ArrayLike<StyleNode>; append(node: StyleTarget): void };
  createElement(tag: string): StyleTarget;
};

/** Every stylesheet link and style element: the rules and the @font-face of the page. */
export function isStyleNode(node: StyleNode): boolean {
  const tag = node.tagName.toLowerCase();
  return tag === "style" || (tag === "link" && (node.getAttribute("rel") ?? "").toLowerCase().split(/\s+/).includes("stylesheet"));
}

const watchHead = (head: unknown, onChange: () => void): (() => void) => {
  const Observer = (head as Node).ownerDocument?.defaultView?.MutationObserver ?? MutationObserver;
  const observer = new Observer(onChange);
  observer.observe(head as Node, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["href", "media", "rel"] });
  return () => observer.disconnect();
};

/**
 * Copies the main page's stylesheets into the popup's head and keeps them in step: a style Vite injects later is copied, one it
 * removes is removed, one it rewrites is rewritten. `watch` is how a change is noticed (a MutationObserver by default).
 */
export function copyStyles(from: StyleDoc, to: StyleDoc, watch: (head: StyleDoc["head"], onChange: () => void) => () => void = watchHead): { sync(): void; stop(): void } {
  const copies = new Map<StyleNode, { clone: StyleTarget; text: string | null; href: string | null }>();
  let order: StyleTarget[] = [];
  const sync = () => {
    const sources = Array.from(from.head.children).filter(isStyleNode);
    for (const [source, copy] of copies) if (!sources.includes(source)) { copy.clone.remove(); copies.delete(source); }
    for (const source of sources) {
      const link = source.tagName.toLowerCase() === "link";
      const text = link ? null : source.textContent, href = link ? (source.href ?? source.getAttribute("href")) : null;
      let copy = copies.get(source);
      if (!copy) {
        const clone = to.createElement(link ? "link" : "style");
        if (link) clone.setAttribute("rel", "stylesheet");
        const media = source.getAttribute("media");
        if (media) clone.setAttribute("media", media);
        copy = { clone, text: null, href: null };
        copies.set(source, copy);
      }
      if (link && href !== copy.href && href) copy.clone.setAttribute("href", href);
      if (!link && text !== copy.text) copy.clone.textContent = text;
      copy.text = text; copy.href = href;
    }
    // Keep the source order: the cascade depends on it.
    const next = sources.map((s) => copies.get(s)!.clone);
    if (next.length !== order.length || next.some((c, i) => c !== order[i])) for (const clone of next) to.head.append(clone);
    order = next;
  };
  sync();
  const unwatch = watch(from.head, sync);
  return { sync, stop() { unwatch(); for (const copy of copies.values()) copy.clone.remove(); copies.clear(); order = []; } };
}

// ---- Keys typed in the popup ------------------------------------------------------------------------------------------

/**
 * The desk's command keys (Space plays, Ctrl+Z undoes) live on the desk root in the main window. Keys typed in a popup never
 * reach it, so the popup's document gets the same handler. Returns the function that removes it.
 */
export function forwardKeys(doc: Pick<Document, "addEventListener" | "removeEventListener">, handle: (event: KeyboardEvent) => unknown): () => void {
  const listener = (event: KeyboardEvent) => { handle(event); };
  doc.addEventListener("keydown", listener, true); doc.addEventListener("keyup", listener);
  return () => { doc.removeEventListener("keydown", listener, true); doc.removeEventListener("keyup", listener); };
}

/**
 * Right-click in a popup. The desk's context menu belongs to the main bench; a click in a popup has no bench, so the popup's
 * document gets its own listener and the desk answers with a menu drawn inside the popup. Returns the function that removes it.
 */
export function forwardContextMenu(doc: Pick<Document, "addEventListener" | "removeEventListener">, handle: (event: MouseEvent) => unknown): () => void {
  const listener = (event: MouseEvent) => { handle(event); };
  doc.addEventListener("contextmenu", listener, true);
  return () => { doc.removeEventListener("contextmenu", listener, true); };
}

/** Where a menu opens in the popup's own coordinates: at the pointer, kept inside the popup's viewport. */
export function menuPlacement(view: { innerWidth: number; innerHeight: number }, at: { clientX: number; clientY: number }, size = 260): { x: number; y: number } {
  return { x: Math.max(0, Math.min(at.clientX, view.innerWidth - size)), y: Math.max(0, Math.min(at.clientY, view.innerHeight - size)) };
}

// ---- The popup ----------------------------------------------------------------------------------------------------------

/** `window.open` features for a popup sized to the desk window (inner size, with a floor so it stays usable). */
export const popupFeatures = (rect: { w: number; h: number }): string => `width=${Math.max(360, Math.round(rect.w))},height=${Math.max(240, Math.round(rect.h))}`;

export type DetachedPopup = {
  readonly id: string;
  readonly view: Window;
  /** Where the window's body is rendered (a portal target in the popup's document). */
  readonly container: HTMLElement;
  setTitle(title: string): void;
  /** Close the popup without reporting it as the user's doing. */
  close(): void;
};
export type OpenOptions = {
  id: string; title: string; rect: { w: number; h: number };
  /** The popup's keydown and keyup handler (desk commands and held notes). */
  onKey(event: KeyboardEvent): unknown;
  /** A right-click in the popup (the desk draws its context menu inside the popup). */
  onContextMenu?(event: MouseEvent): unknown;
  /** Release held notes when focus leaves or the popup closes. */
  onBlur?(): void;
  /** The user closed the popup (or it went away): the window comes back. */
  onClosed(): void;
};

const popups = new Map<string, DetachedPopup>();
const listeners = new Set<() => void>();
const changed = () => { for (const l of listeners) l(); };
export const subscribePopups = (listener: () => void): (() => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const popupOf = (id: string): DetachedPopup | undefined => popups.get(id);

/** Opens the popup. Call it from the click that asked for it, or the browser blocks it. Undefined when the browser refused. */
export function openDetached(o: OpenOptions): DetachedPopup | undefined {
  const old = popups.get(o.id);
  if (old && !old.view.closed) { old.view.focus(); return old; }
  const view = window.open("", `desk-${o.id}`, popupFeatures(o.rect));
  if (!view) return undefined;
  const doc = view.document;
  doc.title = o.title;
  doc.body.className = "desk";
  const container = doc.createElement("div");
  container.className = "desk-detached";
  container.style.position = "relative";
  doc.body.append(container);
  const styles = copyStyles(document as unknown as StyleDoc, doc as unknown as StyleDoc);
  const stopKeys = forwardKeys(doc, o.onKey);
  const stopMenu = o.onContextMenu ? forwardContextMenu(doc, o.onContextMenu) : () => {};
  const lostFocus = () => o.onBlur?.();
  view.addEventListener("blur", lostFocus);
  let done = false;
  const finish = (byUser: boolean) => {
    if (done) return;
    done = true;
    view.removeEventListener("pagehide", onHide); view.removeEventListener("blur", lostFocus);
    lostFocus();
    stopKeys(); stopMenu(); styles.stop();
    popups.delete(o.id);
    if (!byUser && !view.closed) view.close();
    changed();
    if (byUser) o.onClosed();
  };
  const onHide = () => finish(true);
  view.addEventListener("pagehide", onHide);
  const popup: DetachedPopup = { id: o.id, view, container, setTitle(title) { doc.title = title; }, close() { finish(false); } };
  popups.set(o.id, popup);
  changed();
  return popup;
}

export const closeDetached = (id: string): void => { popups.get(id)?.close(); };
export const closeAllDetached = (): void => { for (const p of [...popups.values()]) p.close(); };
/** Popups whose window is gone, docked again or no longer detached close. */
export const syncDetached = (windows: readonly { id: string; detached: boolean }[]): void => {
  for (const id of [...popups.keys()]) if (!windows.some((w) => w.id === id && w.detached)) closeDetached(id);
};
// Closing or reloading the main page closes the popups with it.
if (typeof window !== "undefined") window.addEventListener("pagehide", closeAllDetached);
