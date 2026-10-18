// The state and service registry (DK1a, `docs/reviews/how-it-works-2026-10-11.md` §7.9): every
// store and engine-side service the Synth page has, with who owns it on the desk, how long it
// lives, whether it is saved, and what happens to it when the project changes. The window
// registry says where things are seen; this says where their state lives. `state.test.ts` fails
// when a store exists that is not listed here.

/** Who owns the state on the desk. */
export type StateOwner =
  /** The song session: one per open project; owns the engine and the transport (P2.1). */
  | "session"
  /** The workspace store: windows, layouts, cable mode; saved in `.csp` as `workspace`. */
  | "workspace"
  /** One window instance: keyed by the window's id or its subject's address, never global. */
  | "window"
  /** The viewer's preferences: kept in this browser, the same for every project. */
  | "prefs"
  /** Caches of server data: shared by every window, refreshed, never saved in a project. */
  | "cache"
  /** A pop-up tool's own work (Forge, the Lyria designer): kept while minimised, asked about on close. */
  | "tool";

export type StateEntry = {
  /** The exported store (or factory) name. */
  name: string;
  /** File under `apps/web/src/pages/Synth/`. */
  file: string;
  owner: StateOwner;
  /** Saved where: the song (on the server), the project file, the browser, or nowhere. */
  saved: "song" | "project" | "browser" | "none";
  /** On a project switch: kept, reset, or reloaded for the new song. */
  onProjectSwitch: "keep" | "reset" | "reload";
  /** For window-owned state: what the instance key is on the desk (today's store is one global value). */
  instanceKey?: string;
  note: string;
};

export const STATE: readonly StateEntry[] = [
  { name: "createSynthStore", file: "store.ts", owner: "session", saved: "song", onProjectSwitch: "reload", note: "The song, undo and redo, pending envelopes, the save badge. The journal (P1.1) hangs off its envelopes." },
  { name: "useAudio", file: "audio.ts", owner: "session", saved: "none", onProjectSwitch: "reload", note: "Engine status, transport, meters and applied values. The session starts and stops it, not a mounted view (P2.1)." },
  { name: "useLive", file: "audio.ts", owner: "session", saved: "none", onProjectSwitch: "reset", note: "The armed track and live notices; disarmed on a project switch." },
  { name: "useLastTouched", file: "lasttouched.ts", owner: "session", saved: "none", onProjectSwitch: "reset", note: "The last control a gesture touched (FL's link last tweaked): the target Ctrl+L links to a controller. Never in the song." },
  { name: "useMidiLearn", file: "midilearn.ts", owner: "prefs", saved: "browser", onProjectSwitch: "keep", note: "Viewer MIDI CC mappings. Pending learn and gesture previews are cleared on project switch; mappings never enter the song." },
  { name: "createOraclePlayStore", file: "oracle.ts", owner: "session", saved: "none", onProjectSwitch: "reset", note: "What each Oracle grid is playing (cells, bar progress, pending launches, generating), fed by the engine; never in the song." },
  { name: "useMonitor", file: "monitor.ts", owner: "session", saved: "none", onProjectSwitch: "keep", note: "Mono and Dim on the master output." },
  { name: "useModules", file: "modules.ts", owner: "cache", saved: "none", onProjectSwitch: "keep", note: "Module descriptors. Becomes the ModuleSpec cache (schema/spec.ts) in DK1e." },
  { name: "useSamples", file: "samples.ts", owner: "cache", saved: "none", onProjectSwitch: "reload", note: "Sample peaks and the missing list; the missing list feeds the Missing media dialog (DK2 A)." },
  { name: "useSounds", file: "sounds.ts", owner: "cache", saved: "none", onProjectSwitch: "keep", note: "The Sound list (factory and user)." },
  { name: "useFileNames", file: "filehandle.ts", owner: "prefs", saved: "browser", onProjectSwitch: "keep", note: "The file each song was saved to (Save as through the browser dialog); the handles live in IndexedDB, the names here for the title bar. Never in the song." },
  { name: "usePresetPrefs", file: "sounds.ts", owner: "prefs", saved: "browser", onProjectSwitch: "keep", note: "Open instruments on their presets." },
  { name: "useRoll", file: "rollui.ts", owner: "window", saved: "browser", onProjectSwitch: "reset", instanceKey: "piano roll window id", note: "Pattern, channel, zoom and scroll. The drum roll shares its pattern today; on the desk each window has its own, with a shared selection only when linked." },
  { name: "useDroll", file: "drollui.ts", owner: "window", saved: "browser", onProjectSwitch: "reset", instanceKey: "step sequencer window id", note: "Step view memory." },
  { name: "usePlaylist", file: "playlistui.ts", owner: "window", saved: "browser", onProjectSwitch: "reset", instanceKey: "playlist window id", note: "Zoom, scroll, the painting pattern." },
  { name: "useTools", file: "toolsui.ts", owner: "prefs", saved: "browser", onProjectSwitch: "keep", note: "Which tool panels are open." },
  { name: "useDrums", file: "drumkit.ts", owner: "window", saved: "none", onProjectSwitch: "reset", instanceKey: "the Drum Kit's NodeAddress", note: "The selected pad. Two Drum Kit windows never share it." },
  { name: "useHqFx", file: "hqfxui.ts", owner: "window", saved: "none", onProjectSwitch: "reset", instanceKey: "the plugin window's NodeAddress", note: "The FX view's chosen target; on the desk each plugin window is bound to one address." },
  { name: "useAb", file: "ab.ts", owner: "window", saved: "none", onProjectSwitch: "reset", instanceKey: "NodeAddress (effects too, not only instruments)", note: "A/B parameter slots, scoped per address by ParamBridge (§7.7)." },
  { name: "useFxMemory", file: "fx.ts", owner: "session", saved: "none", onProjectSwitch: "reset", note: "The last duck depth per channel, to restore when duck is switched back on." },
  { name: "useModRec", file: "modrec.ts", owner: "session", saved: "none", onProjectSwitch: "reset", note: "Which macros and surface controls are armed to record their moves, and whether a take is running. The takes stay in memory until the transport stops." },
  { name: "useWire", file: "wire.ts", owner: "session", saved: "browser", onProjectSwitch: "reload", note: "Wiring mode, marks (in this browser, per song) and a pending source. A mode for making cables, separate from the cable visibility mode (workspace)." },
  { name: "useFineMode", file: "controls/fine.ts", owner: "prefs", saved: "none", onProjectSwitch: "keep", note: "Fine drag. On the desk, Shift does this; the toggle stays for touch." },
  { name: "bridgeStore", file: "bridge-client.ts", owner: "session", saved: "none", onProjectSwitch: "keep", note: "The agent bridge. Off unless the user switches it on, per page load; the desk never extends that consent." },
  { name: "createBridgeClient", file: "bridge-client.ts", owner: "session", saved: "none", onProjectSwitch: "keep", note: "The bridge's WebSocket client (a service over bridgeStore). Started only when the user allows agent control." },
  { name: "createForge", file: "forgeStore.ts", owner: "tool", saved: "none", onProjectSwitch: "keep", note: "Forge's work. Kept while minimised; closing with unsaved work asks; its preview audio stops on close." },
  { name: "createDesigner", file: "designer.ts", owner: "tool", saved: "none", onProjectSwitch: "keep", note: "The Lyria designer's work. Same rules as Forge; its Generate key stays a priced click." },
];
