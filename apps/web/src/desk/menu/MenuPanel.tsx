import { sagIds } from "../sag/ids.ts";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { MenuEntry, MenuItem, MenuSub } from "./model.ts";

/** The label the menu shows for a shortcut: the desk's own key, else the key the focused editor answers. */
const keyOf = (i: MenuItem) => i.keys ?? i.native;

function Item({ item, run }: { item: MenuItem; run(id: string): void }) {
  const off = item.disabled !== undefined;
  return <>
    {item.separator && <div className="desk-menu-sep" role="separator" />}
    <button type="button" role="menuitem" data-sag-id={item.id.startsWith("file.recent:") ? undefined : sagIds.command(item.id)} aria-disabled={off || undefined} title={item.disabled} data-hint={item.disabled ?? item.label} className={off ? "is-off" : undefined}
      onClick={() => { if (!off) run(item.id); }}>
      <span>{item.label}</span><span className="desk-shortcut">{keyOf(item)}</span>
    </button>
  </>;
}

function Sub({ sub, run, openSub, setOpenSub }: { sub: MenuSub; run(id: string): void; openSub: string | undefined; setOpenSub(id: string | undefined): void }) {
  const open = openSub === sub.id;
  return <>
    {sub.separator && <div className="desk-menu-sep" role="separator" />}
    <div className="desk-submenu-anchor" onPointerEnter={() => setOpenSub(sub.id)}>
      <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open} data-hint={`${sub.label} submenu`} onClick={() => setOpenSub(open ? undefined : sub.id)}
        onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); setOpenSub(sub.id); requestAnimationFrame(() => (e.currentTarget.parentElement?.querySelector('[role="menu"] button') as HTMLElement | null)?.focus()); } }}>
        <span>{sub.label}</span><span className="desk-shortcut" aria-hidden="true">&#9656;</span>
      </button>
      {open && <div className="desk-menu desk-submenu" role="menu" aria-label={sub.label} onKeyDown={(e) => navigate(e, () => setOpenSub(undefined))}>
        {sub.items.map((i) => i.kind === "item" ? <Item key={i.id} item={i} run={run} /> : null)}
      </div>}
    </div>
  </>;
}

/** Arrow, Home and End move between the buttons of this menu level; ArrowLeft leaves a submenu. */
function navigate(e: KeyboardEvent<HTMLElement>, leave?: () => void) {
  const level = e.currentTarget;
  const buttons = [...level.querySelectorAll<HTMLButtonElement>(":scope > button, :scope > .desk-submenu-anchor > button")];
  const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (e.key === "ArrowLeft" && leave) { e.preventDefault(); e.stopPropagation(); const parent = level.parentElement?.querySelector<HTMLButtonElement>(":scope > button"); leave(); parent?.focus(); return; }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  e.preventDefault(); e.stopPropagation();
  const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
  buttons[next]?.focus();
}

/** One open menu of the menu bar: items, separators, submenus. A disabled item stays in the list, dimmed, and its title says why. */
export function MenuPanel({ label, entries, run, onClose }: { label: string; entries: readonly MenuEntry[]; run(id: string): void; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [openSub, setOpenSub] = useState<string>();
  useEffect(() => {
    const before = document.activeElement;
    ref.current?.querySelector<HTMLButtonElement>(":scope > button")?.focus();
    const outside = (e: PointerEvent) => { if (e.target instanceof Node && !ref.current?.contains(e.target) && !ref.current?.parentElement?.contains(e.target)) onClose(); };
    document.addEventListener("pointerdown", outside);
    return () => { document.removeEventListener("pointerdown", outside); if (before instanceof HTMLElement && before.isConnected) before.focus(); };
  }, [onClose]);
  const choose = (id: string) => { onClose(); run(id); };
  return <div ref={ref} className="desk-menu" role="menu" aria-label={label} onKeyDown={(e) => { if (e.key === "Escape" || e.key === "Tab") { e.stopPropagation(); onClose(); return; } navigate(e); }}>
    {entries.map((e) => e.kind === "item" ? <Item key={e.id} item={e} run={choose} /> : <Sub key={e.id} sub={e} run={choose} openSub={openSub} setOpenSub={setOpenSub} />)}
  </div>;
}
