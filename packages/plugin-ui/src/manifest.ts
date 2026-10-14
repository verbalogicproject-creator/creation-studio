// The face manifest (DK1e, `docs/reviews/how-it-works-2026-10-11.md` §2.1 test 1 and §7.6): every shipped module and
// how its plugin face is made. `face: "auto"` is AutoFace built from the module's layout (layouts/); `custom` names a
// hand-made glass. `notYet` lists the cablable parameters the layout does not place yet: the test fails if the list is
// wrong in either direction, so it only ever shrinks, to zero by DK5. A generic "More" plate never counts as placed.

/** The bezel tint (plugin-spec §1). Effects and modulators without their own use graphite. */
export const TINTS = {
  procomp: "#55574F",
  // The FX wave (2026-10-12): the gate pairs with procomp's pewter; the delay and the pan share a cool space tone.
  progate: "#4A4E46", chaincanvas: "#3D4B49", delay3d: "#3F4A55", autopan: "#46505A",
  polish: "#5A5446", proeq: "#6B5236", profilter: "#6E4231", grind: "#3E4A57", squash: "#55574F", instrument: "#4E4A5E", graphite: "#45484C",
} as const;

export type FaceEntry = {
  module: string;
  face: "auto" | "custom";
  /** The hand-made glass, for `custom`: what it draws. */
  custom?: string;
  tint: string;
  /** Where the layout comes from: an instrument or plugin map, the effect item lists, a modulator's items, or the Drum Kit's per-pad map. */
  layout: "map" | "fx-items" | "mod-items" | "pads";
  /** Non-numeric settings the face edits through `ParamBridge.action` (never cable targets). */
  actions: string[];
  /** Cablable parameters not yet placed by the layout (DK obligations, see the header). */
  notYet: string[];
};

const auto = (module: string, layout: FaceEntry["layout"], tint: string = TINTS.graphite, notYet: string[] = [], actions: string[] = []): FaceEntry =>
  ({ module, face: "auto", tint, layout, actions, notYet });
const custom = (module: string, what: string, tint: string, layout: FaceEntry["layout"], actions: string[] = [], notYet: string[] = []): FaceEntry =>
  ({ module, face: "custom", custom: what, tint, layout, actions, notYet });

export const FACES: readonly FaceEntry[] = [
  // Instruments (the smoked tint).
  custom("acid", "the filter ride over the step lane", TINTS.instrument, "map"),
  custom("fm", "the operator flow (FmFlow)", TINTS.instrument, "map"),
  custom("psyfx", "the note sweeps and five sequencer lanes", TINTS.instrument, "map", ["seq"]),
  custom("drumkit", "eight pads with their waveforms", TINTS.instrument, "pads", ["pad-sample", "pad-name", "pad-recipe"],
    ["pad1/mute", "pad2/mute", "pad3/mute", "pad4/mute", "pad5/mute", "pad6/mute", "pad7/mute", "pad8/mute", "accent_gain"]),
  custom("perc", "the percussion envelope and filter shape", TINTS.instrument, "map"),
  auto("kick", "map", TINTS.instrument),
  auto("psybass", "map", TINTS.instrument),
  auto("litesynth", "map", TINTS.instrument),
  custom("wavetable", "the table frame stack and warped cycle", TINTS.instrument, "map", ["table"]),
  auto("samplesynth", "map", TINTS.instrument, [], ["sample", "root", "loop"]),
  // Oracle (C2): the clip grid with the eye monitor, and the eye-centred view; its actions are the grid's verbs.
  custom("oracle", "the clip grid (rows by columns, cell states, stem switch) with the eye monitor, or the eye in the centre", TINTS.instrument, "map",
    ["oracle-launch", "oracle-stop", "oracle-scene", "oracle-view", "oracle-quantize", "oracle-warm-up", "oracle-arm", "oracle-keys"]),
  // The plugin line.
  custom("proeq", "the eight-band curve with the band strip", TINTS.proeq, "map"),
  custom("profilter", "the response curve, the vowel pair and the note envelope", TINTS.profilter, "map"),
  custom("procomp", "the transfer curve, live levels and scrolling gain reduction", TINTS.procomp, "map"),
  // Effects.
  auto("drive", "map"),
  // The FX wave (2026-10-12): each lane turns its own line into custom(...) when its face lands.
  custom("delay3d", "the horizontal listener, draggable taps and beat ruler", TINTS.delay3d, "map"),
  custom("progate", "the input, hysteresis and gain time strip with transfer inset", TINTS.progate, "map"),
  custom("promb", "the band washes, two crossover handles, the live spectrum and a gain column per band", TINTS.squash, "map"),
  custom("autopan", "the live pan strip over its DSP motion curve", TINTS.autopan, "map"),
  // Polish (2026-10-13): the master module; the DSP lane adds its AutoFace line, this custom line replaces it.
  custom("polish", "one big Amount knob, four character keys, the output section and a compact band view with an Advanced tab", TINTS.polish, "map"),
  auto("eq3", "fx-items"),
  auto("comp", "fx-items"),
  auto("limiter", "fx-items"),
  auto("delay", "fx-items", TINTS.graphite, ["sync"]),
  auto("room", "fx-items", TINTS.graphite, ["wet"]),
  auto("zita", "fx-items", TINTS.graphite, ["wet"]),
  auto("space", "fx-items", TINTS.graphite, ["wet"]),
  auto("space3d", "map"),
  auto("vowel", "map", TINTS.graphite, [], ["syllable"]),
  auto("phaser", "map"),
  auto("flanger", "map"),
  auto("chorus", "map"),
  auto("shifter", "map"),
  // Utilities (DK2 C): the parts a routing graph is built from.
  auto("blend", "map"),
  auto("utility", "map"),
  auto("crossover", "map"),
  auto("mix", "map"),
  // Chain Canvas (2026-10-13): the inner graph as nodes and cables, the macro strip and the spectrum on a cable.
  custom("chaincanvas", "the inner graph of effects as nodes and cables, with the macro strip and a spectrum on each cable", TINTS.chaincanvas, "map"),
  // Modulators.
  auto("lfo", "mod-items"),
  auto("envfollow", "mod-items", TINTS.graphite, [], ["source-channel"]),
  auto("random", "mod-items"),
];

export const faceOf = (module: string): FaceEntry | undefined => FACES.find((f) => f.module === module);
