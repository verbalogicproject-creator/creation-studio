// The Help menu's windows: Keyboard shortcuts (every key the registry binds), What's new, and About (AboutWindow.tsx).
import { COMMANDS } from "../registry.ts";
import { registerBody } from "../bodies.ts";
import { NEWS } from "../menu/about.ts";
import { AboutWindow } from "./AboutWindow.tsx";
import "../menu/menu.css";

/** The shortcuts table: the desk's bound keys, then the keys the focused editor answers. */
export function shortcutRows(commands: readonly { id: string; label: string; menu: string; keys?: string; native?: string }[] = COMMANDS) {
  const row = (c: (typeof commands)[number], keys: string) => ({ id: c.id, menu: c.menu, label: c.label, keys });
  return {
    bound: commands.filter((c) => c.keys).map((c) => row(c, c.keys!)),
    editor: commands.filter((c) => c.native).map((c) => row(c, c.native!)),
  };
}
export function ShortcutsWindow() {
  const { bound, editor } = shortcutRows();
  return <div className="desk-help" aria-label="Keyboard shortcuts">
    <p>Keys work when the desk has focus and you are not typing in a field.</p>
    <table><tbody>{bound.map((r) => <tr key={r.id}><td>{r.menu}: {r.label}</td><td><kbd>{r.keys}</kbd></td></tr>)}</tbody></table>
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
