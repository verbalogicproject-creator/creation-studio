import type { WindowType } from "../registry.ts";

/** Audited mounts: local studio/static reads are allowed; remote discovery is not.
 * New built windows must deliberately join this set or the refusal table.
 */
export const AGENT_SAFE_WINDOWS: ReadonlySet<WindowType> = new Set<WindowType>([
  "ears", "glassbox", "journeys", "copilot", "playlist", "roll", "steps", "rack", "mixer", "routing",
  "plugin", "instrument", "modulators", "macros", "shape", "cables", "sounds",
  "samples", "magic", "forge", "export", "midi", "mididevices", "history", "project", "dev", "findings", "shortcuts", "whatsnew", "about",
]);
export const AGENT_REFUSED_WINDOWS: Partial<Record<WindowType, string>> = {
  designer: "The Lyria designer discovers remote models on mount. Open it yourself.",
};
export function requireAgentWindow(type: WindowType): void {
  if (!AGENT_SAFE_WINDOWS.has(type)) throw new Error(AGENT_REFUSED_WINDOWS[type] ?? "This window has not been audited for agent opening.");
}
