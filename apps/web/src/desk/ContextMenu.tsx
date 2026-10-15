import { sagIds } from "./sag/ids.ts";
import { useEffect, useRef, type KeyboardEvent } from "react";
import type { DeskCommand } from "./registry.ts";
import { keysFor } from "./verbs.ts";

/** A desktop popover with the same registry entries as menus and the palette. */
export function ContextMenu({ commands, onRun, onClose, label, x, y, keymap = {} }: {
  commands: readonly DeskCommand[]; onRun(id: string): void; onClose(): void; label: string; x?: number; y?: number;
  /** The workspace's key overrides, so each item shows the key it really answers to. */
  keymap?: Readonly<Record<string, string>>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The menu may be drawn in a popup's document: use the document it is in, not the main page's.
    const doc = ref.current?.ownerDocument ?? document;
    const before = doc.activeElement;
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const outside = (e: PointerEvent) => { if (e.target instanceof Node && !ref.current?.contains(e.target)) onClose(); };
    doc.addEventListener("pointerdown", outside);
    return () => { doc.removeEventListener("pointerdown", outside); if (before instanceof HTMLElement && before.isConnected) before.focus(); };
  }, [onClose]);
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const i = buttons.indexOf((ref.current?.ownerDocument ?? document).activeElement as HTMLButtonElement);
    if (e.key === "Escape" || e.key === "Tab") { e.stopPropagation(); onClose(); }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      e.preventDefault(); e.stopPropagation();
      const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
    }
  };
  return <div ref={ref} className="desk-menu" role="menu" aria-label={label} onKeyDown={key} style={x === undefined ? undefined : { left: x, top: y }}>
    {commands.map((c) => <button type="button" key={c.id} data-sag-id={sagIds.command(c.id)} role="menuitem" onClick={() => { onClose(); onRun(c.id); }} data-hint={c.label}>
      <span>{c.label}</span><span className="desk-shortcut">{keysFor(c.id, c.keys, keymap) ?? c.native}</span>
    </button>)}
  </div>;
}
