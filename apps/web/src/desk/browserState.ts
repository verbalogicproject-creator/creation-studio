import { create } from "zustand";

/** Whether the Browser panel is shown (F8, View > Browser). A view setting: never saved in the song. */
export const useBrowserShown = create<{ shown: boolean }>(() => ({ shown: true }));
export const toggleBrowser = (): void => useBrowserShown.setState((s) => ({ shown: !s.shown }));
