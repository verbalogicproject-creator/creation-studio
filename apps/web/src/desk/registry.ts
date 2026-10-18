// The desk's registries (DK1e, `docs/reviews/how-it-works-2026-10-11.md` §2): the ONE list of window types, the pinned
// parts, the command registry (P2.3), the drag payloads and the plugin opener. Data and types only: lane B (DK2) builds
// the window manager on them and mounts each window's component; until a window is built its `status` is "planned".
// `registry.test.ts` checks that every file in pages/Synth/parts and controls has a home here, in a face, in
// `deferred.ts` or in `phone.ts`, and that every window is reachable from a command and a menu.
import type { NodeAddress } from "@creation-studio/synth";
import { DESK_VERBS } from "./verbs.ts";

export type WindowType =
  | "playlist" | "roll" | "steps" | "rack" | "mixer" | "routing" | "plugin" | "instrument" | "modulators" | "macros"
  | "shape" | "cables" | "sounds" | "samples" | "magic" | "forge" | "designer" | "export" | "history" | "project" | "dev" | "sing" | "copilot" | "midi" | "mididevices" | "journeys" | "findings" | "glassbox" | "ears"
  | "shortcuts" | "whatsnew" | "about";

export type WindowDef = {
  type: WindowType;
  title: string;
  /** Several at once (one per node, channel or pattern), or a single window. */
  multi: boolean;
  /** Its size when first opened, at 1080p (plugin windows: the face's base size). */
  size: { w: number; h: number };
  /** The command that opens it (in COMMANDS) and where it sits in the menus. */
  command: string;
  /** Today's files it wraps, relative to pages/Synth/ (DK2–DK4 move them in, logic kept). */
  wraps: string[];
  /** The DK stage that builds it. */
  stage: "DK3" | "DK4" | "DK5" | "W5";
  /** "planned" until its stage mounts it. A hidden window has no menu entry yet (Sing, until W5). */
  status: "planned" | "built" | "hidden";
};

export const WINDOWS: readonly WindowDef[] = [
  { type: "ears", title: "Ears", multi: false, size: { w: 640, h: 660 }, command: "window.ears", wraps: [], stage: "DK5", status: "built" },
  { type: "glassbox", title: "Glassbox", multi: false, size: { w: 1080, h: 760 }, command: "window.glassbox", wraps: [], stage: "DK5", status: "built" },
  { type: "journeys", title: "Journeys", multi: false, size: { w: 780, h: 520 }, command: "window.journeys", wraps: [], stage: "DK5", status: "built" },
  { type: "findings", title: "Findings", multi: false, size: { w: 980, h: 640 }, command: "window.findings", wraps: [], stage: "DK5", status: "built" },
  { type: "copilot", title: "Copilot", multi: false, size: { w: 620, h: 600 }, command: "window.copilot", wraps: [], stage: "DK4", status: "built" },
  { type: "playlist", title: "Playlist", multi: false, size: { w: 1200, h: 520 }, command: "window.playlist", wraps: ["parts/PlaylistView.tsx", "parts/StemsSheet.tsx", "parts/AutoClip.tsx", "parts/ClipPopover.tsx", "parts/PlaylistBlock.tsx"], stage: "DK3", status: "built" },
  { type: "roll", title: "Piano roll", multi: true, size: { w: 1100, h: 560 }, command: "window.roll", wraps: ["parts/RollView.tsx", "parts/RollGrid.tsx"], stage: "DK3", status: "built" },
  { type: "steps", title: "Step sequencer", multi: true, size: { w: 900, h: 420 }, command: "window.steps", wraps: ["parts/DrumRoll.tsx"], stage: "DK3", status: "built" },
  { type: "rack", title: "Channel rack", multi: false, size: { w: 760, h: 520 }, command: "window.rack", wraps: ["parts/RackView.tsx", "parts/AddTrackSheet.tsx"], stage: "DK3", status: "built" },
  { type: "mixer", title: "Mixer", multi: false, size: { w: 1280, h: 560 }, command: "window.mixer", wraps: ["parts/MixerView.tsx", "parts/TrackFxSheet.tsx", "parts/HqFxView.tsx", "parts/FxControls.tsx", "parts/FitLamp.tsx"], stage: "DK3", status: "built" },
  { type: "routing", title: "Routing", multi: false, size: { w: 1100, h: 640 }, command: "window.routing", wraps: [], stage: "DK4", status: "built" },
  { type: "plugin", title: "Plugin", multi: true, size: { w: 960, h: 600 }, command: "window.plugin", wraps: ["parts/ProEqEditor.tsx", "parts/ProFilterEditor.tsx", "parts/ProCompEditor.tsx", "parts/VowelSection.tsx"], stage: "DK3", status: "built" },
  { type: "instrument", title: "Instrument", multi: true, size: { w: 960, h: 600 }, command: "window.instrument", wraps: ["parts/InstrumentPanel.tsx", "parts/FmFlow.tsx", "parts/DrumKitPanel.tsx", "parts/WavePreview.tsx", "parts/SampleBlock.tsx", "parts/EnvelopeEditor.tsx", "parts/MacroRow.tsx", "parts/HitsPanel.tsx"], stage: "DK3", status: "built" },
  { type: "modulators", title: "Modulators", multi: false, size: { w: 720, h: 420 }, command: "window.modulators", wraps: ["parts/ModulatorPanel.tsx"], stage: "DK4", status: "built" },
  { type: "macros", title: "Macros", multi: false, size: { w: 900, h: 560 }, command: "window.macros", wraps: ["parts/MacrosView.tsx", "parts/SurfaceControls.tsx", "parts/MarkedSheet.tsx"], stage: "DK4", status: "built" },
  { type: "shape", title: "Shape", multi: true, size: { w: 900, h: 480 }, command: "window.shape", wraps: ["parts/ShapeEditor.tsx", "controls/XYPad.tsx"], stage: "DK4", status: "built" },
  { type: "cables", title: "Cables", multi: false, size: { w: 640, h: 560 }, command: "window.cables", wraps: ["parts/CableSheet.tsx", "parts/Wire.tsx"], stage: "DK4", status: "built" },
  { type: "sounds", title: "Sounds", multi: false, size: { w: 520, h: 640 }, command: "window.sounds", wraps: ["parts/SoundSheet.tsx"], stage: "DK4", status: "built" },
  { type: "samples", title: "Samples and kits", multi: false, size: { w: 640, h: 640 }, command: "window.samples", wraps: ["parts/SamplePicker.tsx", "parts/PackPanel.tsx"], stage: "DK4", status: "built" },
  { type: "magic", title: "Magic", multi: false, size: { w: 520, h: 560 }, command: "window.magic", wraps: ["parts/MagicSheet.tsx"], stage: "DK4", status: "built" },
  { type: "forge", title: "Forge", multi: false, size: { w: 1000, h: 620 }, command: "window.forge", wraps: ["parts/ForgeView.tsx"], stage: "DK4", status: "built" },
  { type: "designer", title: "Lyria designer", multi: false, size: { w: 760, h: 640 }, command: "window.designer", wraps: ["parts/PromptDesigner.tsx"], stage: "DK4", status: "built" },
  { type: "export", title: "Export", multi: false, size: { w: 560, h: 520 }, command: "file.export", wraps: ["parts/ExportSheet.tsx"], stage: "DK4", status: "built" },
  { type: "mididevices", title: "MIDI devices", multi: false, size: { w: 820, h: 640 }, command: "window.mididevices", wraps: [], stage: "DK5", status: "built" },
  { type: "midi", title: "MIDI and keys", multi: false, size: { w: 560, h: 520 }, command: "window.midi", wraps: [], stage: "DK5", status: "built" },
  { type: "history", title: "History", multi: false, size: { w: 900, h: 420 }, command: "window.history", wraps: [], stage: "DK5", status: "built" },
  { type: "project", title: "Project", multi: false, size: { w: 640, h: 560 }, command: "file.project", wraps: [], stage: "DK4", status: "built" },
  { type: "dev", title: "Dev", multi: false, size: { w: 640, h: 600 }, command: "window.dev", wraps: ["parts/DevPanel.tsx", "parts/Bench.tsx"], stage: "DK4", status: "built" },
  { type: "shortcuts", title: "Keyboard shortcuts", multi: false, size: { w: 520, h: 560 }, command: "help.shortcuts", wraps: [], stage: "DK5", status: "built" },
  { type: "whatsnew", title: "What's new", multi: false, size: { w: 520, h: 420 }, command: "help.whatsnew", wraps: [], stage: "DK5", status: "built" },
  { type: "about", title: "About Fractal Creation Studio", multi: false, size: { w: 560, h: 720 }, command: "help.about", wraps: [], stage: "DK5", status: "built" },
  { type: "sing", title: "Sing an idea", multi: false, size: { w: 720, h: 520 }, command: "window.sing", wraps: ["parts/SingSheet.tsx"], stage: "W5", status: "hidden" },
];

/** Parts that are not windows: always on screen, or shown before the desk can run. */
export const PINNED: Readonly<Record<string, string[]>> = {
  transport: ["parts/TransportBar.tsx", "parts/CpuReadout.tsx"],
  "window bar and menus": ["parts/Header.tsx"],
  "status bar": ["parts/LiveLamp.tsx", "parts/SyncNotice.tsx"],
  "before audio starts": ["parts/StartAudio.tsx", "parts/Unsupported.tsx"],
  /** The kit's controls replace these on the desk; the dialogs and menus reuse the sheet and context pieces as popovers. */
  "dialogs and menus": ["controls/ConfirmSheet.tsx", "controls/ContextSheet.tsx", "controls/Sheet.tsx"],
};

// ---------- the command registry (P2.3) ----------

/** One action: menus, the key map, context menus and the command palette are all built from this list. */
export type DeskCommand = {
  id: string; label: string; menu: string; keys?: string;
  /** A submenu of the menu it sits in (File: Import, Export). */
  sub?: string;
  /** A key the browser or the focused editor handles itself (Ctrl+C in the roll): shown in menus, never bound by the desk. */
  native?: string;
  /** Where the key works: "desk" (anywhere, the default) or "editor" (only while the playlist, roll or steps window has focus). */
  scope?: "desk" | "editor";
};

const win = (w: WindowDef): DeskCommand => ({ id: w.command, label: w.title, menu: w.command.startsWith("file.") ? "File" : w.command.startsWith("help.") ? "Help" : "Windows" });
export const COMMANDS: readonly DeskCommand[] = [
  ...WINDOWS.filter((w) => w.status !== "hidden").map(win),
  { id: "ears.source.track", label: "Listen to the selected track", menu: "Windows", sub: "Ears" },
  { id: "ears.source.master", label: "Listen to the master", menu: "Windows", sub: "Ears" },
  { id: "file.new", label: "New project", menu: "File", keys: "Ctrl+N" },
  { id: "file.open", label: "Open project…", menu: "File", keys: "Ctrl+O" },
  { id: "file.recent", label: "Open recent…", menu: "File" },
  { id: "file.save", label: "Save", menu: "File", keys: "Ctrl+S" },
  { id: "file.saveas", label: "Save as…", menu: "File", keys: "Ctrl+Shift+S" },
  { id: "file.savecollected", label: "Save collected (.cspz)", menu: "File" },
  { id: "file.import.audio", label: "Audio file…", menu: "File", sub: "Import" },
  { id: "file.import.midi", label: "MIDI file…", menu: "File", sub: "Import" },
  { id: "file.import.project", label: "Project…", menu: "File", sub: "Import" },
  { id: "file.import.wavetable", label: "Wavetable…", menu: "File", sub: "Import" },
  { id: "file.import.pack", label: "Sample pack folder…", menu: "File", sub: "Import" },
  { id: "file.export.mix", label: "Audio mix…", menu: "File", sub: "Export" },
  { id: "file.export.stems", label: "Stems…", menu: "File", sub: "Export" },
  { id: "file.export.midi", label: "MIDI…", menu: "File", sub: "Export" },
  { id: "file.export.project", label: "Project (.csp)…", menu: "File", sub: "Export" },
  { id: "file.export.collected", label: "Project with samples (.cspz)…", menu: "File", sub: "Export" },
  { id: "midi.link", label: "Link to controller…", menu: "Edit", keys: "Ctrl+L" },
  { id: "edit.undo", label: "Undo", menu: "Edit", keys: "Ctrl+Z" },
  { id: "edit.redo", label: "Redo", menu: "Edit", keys: "Ctrl+Y" },
  { id: "edit.cut", label: "Cut", menu: "Edit", native: "Ctrl+X" },
  { id: "edit.copy", label: "Copy", menu: "Edit", native: "Ctrl+C" },
  { id: "edit.paste", label: "Paste", menu: "Edit", native: "Ctrl+V" },
  { id: "edit.selectall", label: "Select all", menu: "Edit", native: "Ctrl+A" },
  { id: "help.journeys", label: "Journey console", menu: "Help" },
  { id: "transport.play", label: "Play or stop", menu: "Transport", keys: "Space" },
  { id: "transport.record", label: "Record notes", menu: "Transport", keys: "R" },
  { id: "transport.tap", label: "Tap tempo", menu: "Transport", keys: "T" },
  { id: "view.keys", label: "Computer Keys", menu: "View", keys: "K" },
  { id: "transport.panic", label: "Stop all sound", menu: "Transport" },
  { id: "view.cables", label: "Cycle cable view", menu: "View", keys: "C" },
  { id: "cables.wire", label: "Wire", menu: "View", keys: "W" },
  { id: "view.browser", label: "Browser", menu: "View" },
  { id: "view.tile", label: "Tile windows", menu: "View" },
  { id: "view.palette", label: "Command palette", menu: "View", keys: "Ctrl+Shift+P" },
  { id: "view.snap", label: "Snap windows", menu: "View" },
  { id: "view.layout.arrange", label: "Arrange layout", menu: "View" },
  { id: "view.layout.mix", label: "Mix layout", menu: "View" },
  { id: "view.layout.sound", label: "Sound design layout", menu: "View" },
  { id: "view.layout.save", label: "Save current layout…", menu: "View" },
  // The object verbs (verbs.ts): right-click, the menu bar, the palette and the keys all run these.
  ...DESK_VERBS,
];

// ---------- opening plugins, and drag payloads ----------

/** Open (or focus) the plugin or instrument window for a node. The window manager implements it; faces and the mixer call it. */
export type OpenPlugin = (address: NodeAddress) => void;

/** What can be dragged between the browser, the rack, the mixer, the Routing view and the playlist (a typed subset of P5.5). */
export type DragPayload =
  | { kind: "module"; module: string; version: string; category: "instrument" | "effect" | "modulator" | "utility" }
  | { kind: "sound"; sound: string; module: string }
  | { kind: "preset"; preset: string; module: string }
  | { kind: "sample"; asset: string }
  | { kind: "pattern"; pattern: string }
  | { kind: "node"; address: NodeAddress }
  /** A song from the library (the browser's Songs): dropped on the bench it opens; on the playlist it is imported later (P5.5). */
  | { kind: "song"; song: string; title: string }
  /** A file in an indexed sample pack, not yet in the library: a drop takes it (`/api/packs/:id/use`), then acts as a sample. MIDI files become patterns. */
  | { kind: "pack-file"; pack: string; path: string; midi: boolean };

/** The MIME type a desk drag carries, so other apps' drops are told apart. */
export const DRAG_MIME = "application/x-creation-studio";
