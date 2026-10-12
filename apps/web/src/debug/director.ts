// The DAW's console director: the reusable `@creation-studio/director` with Creation Studio's own journey kinds (the paths a signal takes
// through the DAW). The Journey console (the debug window) displays it; `collaborativeReport()` is its Copy report.
import { collaborativeReport as reportOf, createDirector, journeyText, type DirectorState, type Journey as AnyJourney, type Stage } from "@creation-studio/director";
import { useDirectorState } from "@creation-studio/director/react";

export type JourneyKind = "note" | "cc" | "gesture" | "command" | "cable" | "arm" | "engine" | "record" | "system";
export type Journey = AnyJourney<JourneyKind>;
export type { Stage };

export const MAX_JOURNEYS = 200;
export const JOURNEY_TIMEOUT_MS = 3000;

export const director = createDirector<JourneyKind>({ maxJourneys: MAX_JOURNEYS, timeoutMs: JOURNEY_TIMEOUT_MS });

/** The director's history in a component: `useDirector((s) => s.journeys)`; also `useDirector.getState()` outside React. */
export const useDirector = Object.assign(<T,>(select: (s: DirectorState<JourneyKind>) => T): T => useDirectorState(director, select), { getState: () => director.getState() });

export { journeyText };
/** The collaborative report for the DAW (Copy report). */
export const collaborativeReport = (opts: { last?: number; when?: Date; where?: string } = {}) => reportOf(director, { title: "Creation Studio", ...opts });
