// The normalized module spec (DK1a, `docs/reviews/how-it-works-2026-10-11.md` §7.3): one shape for
// every module, Faust or native, read from its descriptor.json (WAM-style: `parameters`,
// `hasAudioInput`, `isInstrument`, `native`) and, for Faust, its DSP metadata (input and output
// counts). The browser loader, the Node loader, validation, the browser's catalog and the plugin
// faces all read this one shape, so a port or a capability is decided in one place.
//
// Pure: no fetch, no fs. Callers pass the parsed JSON.

/** What a module is for. `utility` is for routing helpers (Blend, Mix, Crossover, Utility). */
export type ModuleCategory = "instrument" | "effect" | "modulator" | "utility";

/** A named port. `role: "key"` is a sidechain key: never summed into the main input. */
export type PortSpec = {
  name: string;
  kind: "audio" | "event" | "mod";
  direction: "in" | "out";
  /** Audio ports: channel count (1 mono, 2 stereo). */
  channels: number;
  role: "main" | "key";
  /** An optional input may stay unconnected; an unconnected key falls back to the module's own detector. */
  optional: boolean;
};

/**
 * What a host may do with a parameter. Exactly one of these describes who writes it:
 * the user (`editable`), the host (`hostOwned`: tempo, slide retrigger), the notes (`noteDriven`:
 * an instrument's gate, gain and frequency) or nobody (`readOnly`: a meter).
 * `cablable` means a patch-bay cable may target it; structural data (samples, pads, sources) is
 * not a parameter at all and so never appears here.
 */
export type ParamCaps = {
  editable: boolean;
  automatable: boolean;
  cablable: boolean;
  hostOwned: boolean;
  noteDriven: boolean;
  readOnly: boolean;
};

export type ParamSpecN = {
  /** The short name the song, the engine and a plugin host use ("cutoff", "pad3/tune"). Never renamed after shipping. */
  name: string;
  min: number;
  max: number;
  default: number;
  step?: number;
  unit?: string;
  curve: "lin" | "log";
  /** `continuous` (a knob or switch), `button` (momentary), `meter` (a readout). */
  control: "continuous" | "button" | "meter";
  label?: string;
  plate?: string;
  caps: ParamCaps;
};

export type ModuleSpec = {
  id: string;
  name: string;
  version: string;
  category: ModuleCategory;
  runtime: "faust" | "native";
  native?: "sampler" | "samplesynth" | "wavetable" | "modulator" | "chaincanvas" | "oracle";
  voices: number;
  latencySamples: number;
  ports: PortSpec[];
  params: ParamSpecN[];
  licence?: string;
};

/** Parameters the host writes (`bpm` from the tempo, `retrig` on a slide, `song_time`): never knobs, never cable targets. */
export const HOST_WRITTEN: readonly string[] = ["bpm", "retrig", "song_time"];
/** An instrument's per-note parameters, written by the notes themselves. Only instruments have them: an effect's `gain` is a real control. */
export const NOTE_DRIVEN: readonly string[] = ["gate", "gain", "freq"];
/** Modulators whose `retrig` is a user control (on an instrument it is host-written). */
const USER_RETRIG = new Set(["lfo", "random"]);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);

/** Faust DSP metadata the spec needs: how many audio inputs and outputs the compiled module has. */
export type DspCounts = { inputs: number; outputs: number };

function audioPorts(direction: "in" | "out", count: number): PortSpec[] {
  // Two channels form the main stereo port; channels beyond the first pair become further ports:
  // on an input that is the sidechain key, on an output a further output (a Crossover's bands).
  const ports: PortSpec[] = [];
  if (count <= 0) return ports;
  ports.push({ name: direction === "in" ? "in" : "out", kind: "audio", direction, channels: Math.min(2, count), role: "main", optional: false });
  let left = count - 2, i = 2;
  while (left > 0) {
    const ch = Math.min(2, left);
    ports.push(direction === "in"
      ? { name: i === 2 ? "key" : `key${i / 2}`, kind: "audio", direction, channels: ch, role: "key", optional: true }
      : { name: `out${i / 2 + 1}`, kind: "audio", direction, channels: ch, role: "main", optional: false });
    left -= ch; i += 2;
  }
  return ports;
}

function explicitPorts(raw: unknown): PortSpec[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PortSpec[] = [];
  for (const p of raw) {
    if (!isRecord(p)) continue;
    const name = str(p.name), kind = p.kind, direction = p.direction;
    if (name === undefined || (kind !== "audio" && kind !== "event" && kind !== "mod") || (direction !== "in" && direction !== "out")) continue;
    out.push({ name, kind, direction, channels: num(p.channels) ?? 2, role: p.role === "key" ? "key" : "main", optional: p.optional === true || p.role === "key" });
  }
  return out;
}

/** The category a descriptor declares, or the one its flags imply. */
function categoryOf(d: Record<string, unknown>): ModuleCategory {
  if (d.category === "utility" || d.category === "effect" || d.category === "instrument" || d.category === "modulator") return d.category;
  if (d.native === "modulator") return "modulator";
  if (d.isInstrument === true) return "instrument";
  return "effect";
}

function capsOf(name: string, control: ParamSpecN["control"], category: ModuleCategory, moduleId: string, hidden: boolean): ParamCaps {
  const readOnly = control === "meter";
  // A descriptor's `hidden` tag marks a parameter the host writes (kick's `accent_on`).
  const hostOwned = !readOnly && (hidden || (HOST_WRITTEN.includes(name) && !(name === "retrig" && USER_RETRIG.has(moduleId))));
  const noteDriven = !readOnly && !hostOwned && category === "instrument" && NOTE_DRIVEN.includes(name);
  const editable = !readOnly && !hostOwned && !noteDriven;
  return { editable, automatable: editable && control === "continuous", cablable: editable && control === "continuous", hostOwned, noteDriven, readOnly };
}

/**
 * The spec of one module from its descriptor.json and, for Faust modules, its DSP counts.
 * Malformed parts are skipped, never thrown on. Explicit `ports` in the descriptor win; otherwise
 * ports are derived from the module's kind and its audio counts.
 */
export function moduleSpec(id: string, descriptor: unknown, dsp?: DspCounts): ModuleSpec {
  const d = isRecord(descriptor) ? descriptor : {};
  const category = categoryOf(d);
  const native = d.native === "sampler" || d.native === "samplesynth" || d.native === "wavetable" || d.native === "modulator" || d.native === "chaincanvas" || d.native === "oracle" ? d.native : undefined;
  const meta = isRecord(d.faustMeta) ? d.faustMeta : {};

  let ports = explicitPorts(d.ports);
  if (ports === undefined) {
    ports = [];
    if (category === "modulator") ports.push({ name: "out", kind: "mod", direction: "out", channels: 1, role: "main", optional: false });
    else {
      if (d.hasMidiInput === true && category === "instrument") ports.push({ name: "notes", kind: "event", direction: "in", channels: 1, role: "main", optional: false });
      const inputs = category === "instrument" ? 0 : (dsp?.inputs ?? (d.hasAudioInput === true ? 2 : 0));
      const outputs = native !== undefined ? 2 : (dsp?.outputs ?? (d.hasAudioOutput === false ? 0 : 2));
      ports.push(...audioPorts("in", inputs), ...audioPorts("out", outputs));
    }
  }

  const params: ParamSpecN[] = [];
  for (const raw of Array.isArray(d.parameters) ? d.parameters : []) {
    if (!isRecord(raw)) continue;
    const address = str(raw.address);
    const min = num(raw.min), max = num(raw.max), def = num(raw.default);
    if (min === undefined || max === undefined) continue;
    const name = str(raw.name) ?? address?.replace(/^\/[^/]+\//, "");
    if (name === undefined) continue;
    const control: ParamSpecN["control"] = raw.type === "button" ? "button" : raw.type === "hbargraph" || raw.type === "vbargraph" ? "meter" : "continuous";
    const step = num(raw.step), unit = str(raw.unit), label = str(raw.label), plate = str(raw.plate);
    params.push({
      name, min, max, default: def ?? min, curve: raw.curve === "log" ? "log" : "lin", control,
      ...(step === undefined ? {} : { step }), ...(unit === undefined ? {} : { unit }),
      ...(label === undefined ? {} : { label }), ...(plate === undefined ? {} : { plate }),
      caps: capsOf(name, control, category, id, raw.hidden === true),
    });
  }

  const latency = num(d.latency) ?? (isRecord(d.latencySamples) ? num(d.latencySamples.eco) : undefined) ?? 0;
  const licence = str(d.licence);
  return {
    id, name: str(d.name) ?? id, version: str(d.version) ?? "1.0.0", category,
    runtime: native === undefined ? "faust" : "native", ...(native === undefined ? {} : { native }),
    voices: num(meta.voices) ?? 0, latencySamples: latency, ports, params,
    ...(licence === undefined ? {} : { licence }),
  };
}

/** The ports of a spec, filtered. */
export const portsOf = (s: ModuleSpec, direction: PortSpec["direction"], kind?: PortSpec["kind"]) =>
  s.ports.filter((p) => p.direction === direction && (kind === undefined || p.kind === kind));

/** The parameters a patch-bay cable may target. */
export const cablableParams = (s: ModuleSpec) => s.params.filter((p) => p.caps.cablable);
