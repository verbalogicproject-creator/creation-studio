// SPDX-License-Identifier: Apache-2.0
import { create } from "zustand";
import { LIVE_PROVENANCE, type LiveReadings } from "@creation-studio/analysis/live";

export type EarsSource = "track" | "master" | "microphone";
export type EarsState = { source: EarsSource; status: "off" | "permission" | "starting" | "running" | "error"; readings: LiveReadings | null; receivedAt: number | null; message: string; identifying: boolean; match: string };
const initial: EarsState = { source: "track", status: "off", readings: null, receivedAt: null, message: "Start the audio engine to listen", identifying: false, match: "" };
export const useEars = create<EarsState>(() => initial);
/** JSON numbers only. Reading never starts an AudioContext, stream, analysis or identification. */
export function liveReadings() {
  const { source, status, readings, receivedAt } = useEars.getState();
  return { schema: "listen.live/v1", source, status, stale: receivedAt === null || Date.now() - receivedAt > 1000, receivedAt, readings, provenance: LIVE_PROVENANCE };
}
