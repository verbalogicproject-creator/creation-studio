// What the menu bar's commands ask the desk to show: a dialog (new project, save as, a pack folder, the recent list) and a
// short notice. A command handler cannot render, so it sets this store and `MenuHost.tsx` draws it.
import { create } from "zustand";
import type { RecentEntry } from "./model.ts";

export type MenuDialog =
  | { kind: "new-unsaved" }
  | { kind: "saveas"; title: string }
  | { kind: "pack" }
  | { kind: "recent" }
  | { kind: "templates" };
export type MenuNotice = { text: string; tone: "ok" | "fault"; at: number };
type HostState = {
  dialog: MenuDialog | undefined;
  notice: MenuNotice | undefined;
  /** The recent list the menu and the dialog show (newest first), refreshed when a menu opens. */
  recent: readonly RecentEntry[];
  show(dialog: MenuDialog | undefined): void;
  say(text: string, tone?: MenuNotice["tone"]): void;
  clearNotice(): void;
  setRecent(recent: readonly RecentEntry[]): void;
};
export const useMenuHost = create<HostState>((set) => ({
  dialog: undefined, notice: undefined, recent: [],
  show: (dialog) => set({ dialog }),
  say: (text, tone = "ok") => set({ notice: { text, tone, at: Date.now() } }),
  clearNotice: () => set({ notice: undefined }),
  setRecent: (recent) => set({ recent }),
}));
export const host = { show: (d: MenuDialog | undefined) => useMenuHost.getState().show(d), say: (t: string, tone?: MenuNotice["tone"]) => useMenuHost.getState().say(t, tone) };
