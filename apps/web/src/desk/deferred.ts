// Approved deferrals and phone-only parts (DK1e, `how-it-works-2026-10-11.md` §2.1). A part listed here is not
// forgotten: it has a reason and the plan step that brings it to the desk. These lists stay after DK5; the DK
// obligations (windows still "planned", faces and presets on their not-yet lists) are what must reach zero.

/** Features that wait for a later plan step, with where they live today. */
export const DEFERRED: readonly { what: string; files: string[]; plan: string; reason: string }[] = [
  { what: "Sing an idea", files: ["parts/SingSheet.tsx"], plan: "W5", reason: "A stub until the mouth pad and syllables (a hidden registry window)." },
  { what: "The Record key", files: [], plan: "P4.6", reason: "Recording waits for the hardware decision (Q6)." },
  { what: "MIDI input and learn", files: [], plan: "P4.1", reason: "The engine parts exist; the page has none yet." },
  { what: "The keys strip and note recording", files: [], plan: "P4.2", reason: "Live input is the roll's keys and the pads until then." },
  { what: "Pattern from a pack", files: [], plan: "P3.2", reason: "Waits for the MIDI drum-pattern reader in the drum roll." },
  { what: "The modulation recorder and the Create automation clip menu item", files: [], plan: "P4.4", reason: "Shape blocks themselves are a DK obligation; only recording waits." },
  { what: "The Freesound tab in the sample picker", files: [], plan: "P5.1", reason: "Moves into the unified browser." },
];

/** Parts the phone page keeps and the desk does not use. */
export const PHONE_ONLY: readonly { file: string; reason: string }[] = [
  { file: "parts/ViewNav.tsx", reason: "The phone's tab bar; the desk uses the Windows menu and the window bar." },
  { file: "parts/ParamControl.tsx", reason: "The phone's parameter control; on the desk the kit's controls through ParamBridge do this." },
  { file: "parts/EmptyView.tsx", reason: "The phone's Patch placeholder; the desk has the Routing window." },
  { file: "controls/Knob.tsx", reason: "The phone's knob; the desk uses the plugin kit's Knob everywhere." },
  { file: "controls/Fader.tsx", reason: "The phone's fader; the desk's mixer strips are rebuilt in P2.4." },
  { file: "controls/Meter.tsx", reason: "The phone's meter; the kit has its own." },
  { file: "controls/Key.tsx", reason: "The phone's key; the desk uses the kit's Latch and Segments." },
  { file: "controls/Stepper.tsx", reason: "The phone's stepper; the kit's Segments replace it." },
  { file: "controls/Tape.tsx", reason: "The phone's labels; the desk uses its own type scale." },
  { file: "controls/NumberEntry.tsx", reason: "The phone's number entry; the kit's number entry replaces it." },
  { file: "controls/TextEntry.tsx", reason: "The phone's text entry; desk dialogs use plain inputs in workspace style." },
  { file: "controls/icons.tsx", reason: "The phone's icon set; the desk draws its own glyphs." },
  { file: "controls/index.ts", reason: "An unused barrel file (dead code); removed in DK5." },
];
