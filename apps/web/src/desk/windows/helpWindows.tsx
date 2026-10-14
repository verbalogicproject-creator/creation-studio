// The Help menu's windows: Keyboard shortcuts (every key the registry binds), What's new, and About (AboutWindow.tsx).
import { useState } from "react";
import { COMMANDS, type DeskCommand } from "../registry.ts";
import { bindings, keysOfEvent, rebind, type Binding } from "../keymap.ts";
import { useWorkspace, workspaceStore } from "../workspace.ts";
import { registerBody } from "../bodies.ts";
import { NEWS } from "../menu/about.ts";
import { AboutWindow } from "./AboutWindow.tsx";
import "../menu/menu.css";

/** The shortcuts table: the keys the desk answers (with the user's changes), then the keys the focused editor answers itself. */
export function shortcutRows(commands: readonly DeskCommand[] = COMMANDS, keymap: Readonly<Record<string, string>> = {}) {
  const rows = bindings(keymap, commands);
  return {
    bound: rows.filter((r) => r.keys !== undefined),
    unbound: rows.filter((r) => r.keys === undefined),
    editor: commands.filter((c) => c.native).map((c) => ({ id: c.id, menu: c.menu, label: c.label, keys: c.native! })),
  };
}

/** Binds a command to a key (or unbinds it with ""), writing the workspace's keymap. Returns the refusal in words, or undefined. */
export function applyRebind(id: string, text: string, store: Pick<typeof workspaceStore, "getState" | "setState"> = workspaceStore): string | undefined {
  const result = rebind(store.getState().keymap, id, text);
  if ("problem" in result) return result.problem;
  store.setState({ keymap: result.keymap });
  return undefined;
}

function KeyCell({ row }: { row: Binding }) {
  const [capturing, setCapturing] = useState(false);
  const [problem, setProblem] = useState<string>();
  const done = (text: string) => { setProblem(applyRebind(row.id, text)); setCapturing(false); };
  return <td>
    {capturing
      ? <input readOnly autoFocus aria-label={`Press the new keys for ${row.label}`} placeholder="Press the keys" onBlur={() => setCapturing(false)} onKeyDown={(e) => {
        e.preventDefault(); e.stopPropagation();
        if (e.key === "Escape") { setCapturing(false); return; }
        const keys = keysOfEvent(e);
        if (keys !== undefined) done(keys);
      }} />
      : <><kbd>{row.keys ?? "None"}</kbd> <button type="button" onClick={() => { setProblem(undefined); setCapturing(true); }}>Change</button>
        {row.keys !== undefined && <button type="button" onClick={() => done("")}>Unbind</button>}
        {row.changed && <button type="button" onClick={() => { const { [row.id]: _gone, ...rest } = workspaceStore.getState().keymap; workspaceStore.setState({ keymap: rest }); setProblem(undefined); }}>Reset</button>}</>}
    {problem && <p role="alert">{problem}</p>}
  </td>;
}

export function ShortcutsWindow() {
  const keymap = useWorkspace((s) => s.keymap);
  const { bound, unbound, editor } = shortcutRows(COMMANDS, keymap);
  const table = (rows: Binding[]) => <table><tbody>{rows.map((r) => <tr key={r.id}><td>{r.menu}: {r.label}{r.scope === "editor" ? " (in the playlist, roll or steps)" : ""}</td><KeyCell row={r} /></tr>)}</tbody></table>;
  return <div className="desk-help" aria-label="Keyboard shortcuts">
    <p>Keys work when the desk has focus and you are not typing in a field. They follow FL Studio; choose Change to set your own.</p>
    {table(bound)}
    <h2>No key yet</h2>
    {table(unbound)}
    <h2>In a text field or the piano roll</h2>
    <table><tbody>{editor.map((r) => <tr key={r.id}><td>{r.label}</td><td><kbd>{r.keys}</kbd></td></tr>)}</tbody></table>
    <p>Press Ctrl+Shift+P for the command palette: every menu item is in it.</p>
  </div>;
}
export function WhatsNewWindow() {
  return <div className="desk-help" aria-label="What's new">
    <ul>{NEWS.map((n) => <li key={n.title}><strong>{n.title}</strong> <time dateTime={n.date}>{n.date}</time><br />{n.text}</li>)}</ul>
  </div>;
}
registerBody("shortcuts", ShortcutsWindow);
registerBody("whatsnew", WhatsNewWindow);
registerBody("about", () => <AboutWindow />);
