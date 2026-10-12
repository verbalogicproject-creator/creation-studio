// Layout maps (moved from apps/web/src/pages/Synth/layouts.ts in DK1e, so the plugin faces can read them without the
// web app): per module, which parameter goes on which plate, in which order, under which label, as which control and on
// which taper. Pure data; the web app's panel builder (buildPanel) and the faces' AutoFace both join them to the module's
// descriptor. A parameter the map does not place lands on "More" in the panel; the face manifest (manifest.ts) lists it.

/** `steps`: a stepped parameter shown as segmented keys, one per value from the minimum up, with the words in `choices`. `stepper`: the same for many values (a note value): a minus key, the name, a plus key. */
export type ControlKind = "knob" | "fader" | "switch" | "entry" | "steps" | "stepper";
export type TaperKind = "lin" | "log";

export type Item = {
  /** The parameter's short name: "cutoff". */
  param: string;
  label: string;
  control?: ControlKind;
  /** Frequencies and times are log; everything else is linear. Leave it out to follow that rule. */
  taper?: TaperKind;
  /** A 0..1 value shown and typed as 0..100 %. */
  percent?: boolean;
  /** A display unit for a unitless value ("×" for a gain factor). */
  unit?: string;
  /** A pitch in Hz: "show" prints the nearest note and cents beside the value (and accepts a note name); "accept" only accepts the name. */
  note?: "show" | "accept";
  /** For `steps`: the words of each value, from the parameter's minimum up ("Saw", "Pulse", ...). */
  choices?: string[];
};

/** The parameter names of the amp envelope. `hold` is optional: when the module has none, the hold point is absent. */
export type EnvelopeStages = {
  attack: string;
  hold?: string;
  decay: string;
  sustain: string;
  release: string;
  /** Tempo sync (psybass 0.3.0): the `sync` switch, and decay and release as shares of the step (`sync_decay`, `sync_release`). All three or none. */
  sync?: string;
  syncDecay?: string;
  syncRelease?: string;
};

/** A plate that collapses when a switch is on: the `hides` parameters are left out and `text` says why. */
export type PlateLink = { param: string; hides: string[]; text: string };

export type PlateDef = {
  id: string;
  title: string;
  /** One quiet line beside the title ("saw to square"). */
  hint?: string;
  items?: Item[];
  /** This plate is the envelope editor instead of a row of controls. */
  envelope?: EnvelopeStages;
  /** This plate is ONE envelope editor with a tab key per envelope (the FM synth's amp, M1 and M2 depth): only the chosen one is drawn. */
  tabs?: { label: string; envelope: EnvelopeStages }[];
  /** The plate collapses to one line while the switch `link.param` is on. */
  link?: PlateLink;
  /** This plate is drawn as a diagram of its controls instead of a row (`fm`: the operator flow of the FM synth, parts/FmFlow.tsx). */
  diagram?: "fm";
};

/**
 * `quick` is the Quick plate: the few knobs that matter most, shown at the top of the panel. A Quick knob is the same
 * target as its home knob on the full plates (both are live), so this list only says which parameters, under which
 * label. A later module needs only its list.
 */
export type LayoutMap = { module: string; plates: PlateDef[]; quick?: Item[] };
