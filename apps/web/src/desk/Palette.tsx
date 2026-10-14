import { sagIds } from "./sag/ids.ts";
import { useEffect, useRef, useState } from "react";
import { COMMANDS } from "./registry.ts";
import { keysFor } from "./verbs.ts";
import { useWorkspace } from "./workspace.ts";
export const filterCommands = (query: string) => COMMANDS.filter((c) => `${c.label} ${c.menu} ${c.id}`.toLowerCase().includes(query.trim().toLowerCase()));
export function Palette({ onRun, onClose }: { onRun(id: string): void; onClose(): void }) {
  const [query, setQuery] = useState("");
  const keymap = useWorkspace((s) => s.keymap);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const commands = filterCommands(query);
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" }); }, [active]);
  const run = (id: string) => { onClose(); onRun(id); };
  return <div className="desk-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-label="Command palette" className="desk-palette" onKeyDown={(e) => {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
      if (e.key === "Tab") { e.preventDefault(); input.current?.focus(); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setActive((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + Math.max(1, commands.length)) % Math.max(1, commands.length)); }
      if (e.key === "Home" && !query) { e.preventDefault(); setActive(0); }
      if (e.key === "End" && !query) { e.preventDefault(); setActive(Math.max(0, commands.length - 1)); }
      if (e.key === "Enter" && commands[active]) { e.preventDefault(); run(commands[active].id); }
    }}>
      <label htmlFor="desk-palette-search">Command palette</label>
      <input ref={input} id="desk-palette-search" role="combobox" aria-expanded="true" aria-controls="desk-command-list" aria-autocomplete="list" aria-activedescendant={commands[active] ? `desk-command-${commands[active].id}` : undefined} value={query} placeholder="Find a command" onChange={(e) => { setQuery(e.target.value); setActive(0); }} />
      <div id="desk-command-list" role="listbox" aria-label="Commands" ref={list}>
        {commands.map((c, i) => <div data-sag-id={sagIds.command(c.id)} role="option" id={`desk-command-${c.id}`} aria-selected={active === i} key={c.id} onPointerMove={() => setActive(i)} onClick={() => run(c.id)}><span>{c.menu}: {c.label}</span><span className="desk-shortcut">{keysFor(c.id, c.keys, keymap)}</span></div>)}
        {commands.length === 0 && <p>No commands match. Try a shorter name.</p>}
      </div>
    </section>
  </div>;
}
