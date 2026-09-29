// Monitoring: MONO and DIM on the master. They change what you HEAR, never the song and never the
// export: DIM is the transport's post-buffer master gain (transport.setMaster, -20 dB), MONO sums
// the two channels in the page's audio graph after the engine (audio.ts). Neither goes through the
// command path, so neither is undoable, saved, or in a render.
import { create } from "zustand";

export const DIM_DB = -20;

export type MonitorState = { mono: boolean; dim: boolean };
export const useMonitor = create<MonitorState>()(() => ({ mono: false, dim: false }));

export const setMono = (mono: boolean) => useMonitor.setState({ mono });
export const setDim = (dim: boolean) => useMonitor.setState({ dim });

/** The linear gain the transport's master gets: unity, or -20 dB when dimmed. */
export const monitorGain = (dim: boolean): number => (dim ? 10 ** (DIM_DB / 20) : 1);
