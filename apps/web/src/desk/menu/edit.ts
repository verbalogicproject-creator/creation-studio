// Edit menu support. Opening a menu moves focus onto it, so the editor the user was in is remembered (`trackEditor`) and
// each of Cut, Copy, Paste and Select all acts on that editor: a text field through the browser's own editing commands, the
// piano roll's note grid through the same keys its own handler already answers. Anything else is disabled with a reason.
import type { MenuState } from "./model.ts";

export type EditAction = "cut" | "copy" | "paste" | "selectall";
export type EditTarget = { kind: "text"; el: HTMLInputElement | HTMLTextAreaElement } | { kind: "roll"; el: HTMLElement } | undefined;

let last: Element | undefined;
/** The editor to act on: the last focused field or roll grid that is still on the page. */
export const lastEditor = (): Element | undefined => (last?.isConnected ? last : undefined);
export function trackEditor(root: HTMLElement): () => void {
  const note = (e: Event) => {
    const el = e.target as Element | null;
    if (!el || typeof el.closest !== "function" || el.closest('[role="menu"], .desk-windowbar, [role="dialog"]')) return;
    last = el;
  };
  root.addEventListener("focusin", note); root.addEventListener("pointerdown", note, true);
  return () => { root.removeEventListener("focusin", note); root.removeEventListener("pointerdown", note, true); last = undefined; };
}

const TEXT = "input:not([type]), input[type=text], input[type=search], input[type=number], input[type=url], input[type=email], textarea";
/** What an element is to the Edit menu. */
export function targetOf(el: Element | undefined): EditTarget {
  if (!el || typeof el.closest !== "function") return undefined;
  const field = el.closest(TEXT) as HTMLInputElement | HTMLTextAreaElement | null;
  if (field && !field.disabled) return { kind: "text", el: field };
  const roll = el.closest(".cs-roll");
  const grid = roll?.querySelector<HTMLElement>("[tabindex]");
  return roll && grid ? { kind: "roll", el: grid } : undefined;
}
const NONE = "Click into a text field or the piano roll first.";
/** Each action's support for a target: true, or the reason it is off. */
export function editSupport(target: EditTarget): MenuState["edit"] {
  if (target === undefined) return { cut: NONE, copy: NONE, paste: NONE, selectall: NONE };
  if (target.kind === "text") return { cut: true, copy: true, paste: true, selectall: true };
  return { cut: "The piano roll has no Cut yet. Copy, then delete the notes.", copy: true, paste: true, selectall: true };
}
export const currentSupport = (): MenuState["edit"] => editSupport(targetOf(lastEditor()));

const ROLL_KEY: Record<EditAction, string> = { cut: "x", copy: "c", paste: "v", selectall: "a" };
/** Do the action on the remembered editor. Resolves to a sentence when it could not. */
export async function runEdit(action: EditAction, target: EditTarget = targetOf(lastEditor())): Promise<string | undefined> {
  if (target === undefined) return NONE;
  const reason = editSupport(target)[action];
  if (reason !== true) return reason;
  target.el.focus();
  if (target.kind === "roll") {
    target.el.dispatchEvent(new KeyboardEvent("keydown", { key: ROLL_KEY[action], ctrlKey: true, bubbles: true, cancelable: true }));
    return undefined;
  }
  const doc = target.el.ownerDocument;
  if (action === "selectall") { target.el.select(); return undefined; }
  if (action === "paste") {
    const clipboard = doc.defaultView?.navigator.clipboard;
    if (!clipboard?.readText) return "The browser will not let this page read the clipboard. Press Ctrl+V in the field.";
    try { doc.execCommand("insertText", false, await clipboard.readText()); return undefined; } catch { return "The browser refused to paste. Press Ctrl+V in the field."; }
  }
  return doc.execCommand(action) ? undefined : "The browser refused. Press the key in the field.";
}
