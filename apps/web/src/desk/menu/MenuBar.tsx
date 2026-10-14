import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { session, useSession } from "../../pages/Synth/session.ts";
import { useSynth } from "../../pages/Synth/store.ts";
import { COMMANDS } from "../registry.ts";
import { useWorkspace } from "../workspace.ts";
import { currentSupport, trackEditor } from "./edit.ts";
import { loadRecent, noteOpened, openRecent } from "./files.ts";
import { host, useMenuHost } from "./host.ts";
import { MENU_ORDER, menuEntries, type MenuState } from "./model.ts";
import { MenuPanel } from "./MenuPanel.tsx";
import "./menu.css";

/** The conventional menu bar: File, Edit, View, Transport, Windows and Help. Every item is a registry command, run by `run`. */
export function MenuBar({ run }: { run(id: string): void }) {
  const nav = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<string>();
  const [edit, setEdit] = useState<MenuState["edit"]>(() => currentSupport());
  const songId = useSession("songId"), save = useSession("save");
  const canUndo = useSynth((s) => s.undoStack.length > 0), canRedo = useSynth((s) => s.redoStack.length > 0);
  const recent = useMenuHost((s) => s.recent);
  const keymap = useWorkspace((s) => s.keymap);
  useEffect(() => { const root = nav.current?.closest<HTMLElement>(".desk"); return root ? trackEditor(root) : undefined; }, []);
  // Remember each song as it opens (or is renamed), for Open recent.
  useEffect(() => {
    let last = "";
    return session.onSong((song, id) => { const key = `${id}\n${song.title}`; if (id !== undefined && key !== last) { last = key; noteOpened(id, song.title); } });
  }, []);
  const close = useCallback(() => setOpen(undefined), []);
  const toggle = (group: string) => {
    if (open === group) return close();
    setEdit(currentSupport());
    if (group === "File") void loadRecent().then((list) => useMenuHost.getState().setRecent(list));
    setOpen(group);
  };
  const state: MenuState = useMemo(() => ({ songId, saved: save === "saved", canUndo, canRedo, edit, recent, keymap }), [songId, save, canUndo, canRedo, edit, recent, keymap]);
  const choose = useCallback((id: string) => {
    if (id.startsWith("file.recent:")) { void openRecent(id.slice("file.recent:".length)).catch((e: unknown) => host.say(e instanceof Error ? e.message : String(e), "fault")); return; }
    run(id);
  }, [run]);
  return <div ref={nav} className="desk-menubar" role="presentation" style={{ display: "contents" }}>
    {MENU_ORDER.filter((group) => COMMANDS.some((c) => c.menu === group)).map((group) => <div className="desk-menu-anchor" key={group}>
      <button type="button" aria-haspopup="menu" aria-expanded={open === group} onClick={() => toggle(group)}>{group}</button>
      {open === group && <MenuPanel label={group} entries={menuEntries(group, state)} run={choose} onClose={close} />}
    </div>)}
  </div>;
}
