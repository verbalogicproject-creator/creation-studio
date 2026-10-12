// A face can be drawn into another browser window (the desk's Detach). Code that reads `window` or `document` globals then
// talks to the wrong window: keys typed in the popup never reach the main window, its animation frames follow the main
// window's display, its pixel ratio is the other monitor's. These helpers find the window an element is drawn in.
import { useEffect, useRef, type RefObject } from "react";

/** The window the element is drawn in (a detached window's popup), or the page's own window without an element. */
export function viewOf(el: Node | null | undefined): Window {
  return el?.ownerDocument?.defaultView ?? (globalThis as unknown as Window);
}

/** Keys pressed anywhere in the window the element is drawn in. The listener follows the element into a popup. */
export function useViewKeydown(host: RefObject<Node | null>, onKey: (e: KeyboardEvent) => void): void {
  const latest = useRef(onKey);
  latest.current = onKey;
  useEffect(() => {
    const view = viewOf(host.current);
    const listener = (e: KeyboardEvent) => latest.current(e);
    view.addEventListener("keydown", listener);
    return () => view.removeEventListener("keydown", listener);
  }, [host]);
}

/** Whether the element's window asks for reduced motion. */
export function prefersStill(el: Node | null | undefined): boolean {
  const view = viewOf(el);
  return typeof view.matchMedia === "function" && view.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
