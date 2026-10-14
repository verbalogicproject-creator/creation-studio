// Facts about a compiled Faust module that the build writes into descriptor.json: which functions it
// imports from JavaScript (and which are allowed), what parameters it really exposes, and its latency.
// Pure functions over the wasm bytes and dsp-meta.json; no Faust compile is needed to test them.
import { FAUST_MATH } from "../../synth/src/engine/core.ts";

/** Import name (as the wasm module spells it, "_powf") to the reason it may stay. */
export type Allow = Record<string, string>;

/**
 * The JavaScript math imports each module may keep. Every import is a call from wasm into JS. A
 * module that calls one PER SAMPLE pays for it on every voice (LABS 23: a `k^2` compiled to a pow()
 * call per sample cost more than the whole filter), so a new import fails the build until someone
 * looks at it and writes down why it stays.
 * The reason says WHERE the call happens: "control rate" means once per 128-frame block or once at
 * init, which costs nothing that matters; "per sample" means the sound needs it.
 */
export const IMPORT_ALLOW: Record<string, Allow> = {
  perc: {
    _expf: "control rate: filter coefficients; init: 5 ms glide pole",
    _powf: "control rate: tune ratio and level dB gain; audio squares use sq",
  },
  drive: {
    _expf: "init: 10 ms parameter/mode glide poles; once at init",
    _powf: "control rate: drive/output/tilt dB gains and Bit depth, once per block; audio-rate powers use drv_sq",
    _tanf: "control rate: pre/post cut warps, once per block; fixed tilt/tape/DC warps at init",
  },
  kick: {
    _expf: "init: the one-pole glide coefficient exp(-1/(tau*SR)), computed once when the voice starts",
    _tanf: "control rate: the click band-pass design (fi.bandpass) from the click_tone slider, recomputed once per block",
    _powf: "per sample, once: the pitch sweep 2^(semitones/12), which is the kick's sound; plus 10^(dB/20) once per block. Measured 1.008 calls per frame",
    _sinf: "per sample: the sine oscillator, which is the kick's body",
    _tanhf: "per sample: the drive shaper, which is the kick's tone (1/tanh(drive) is once per block)",
  },
  psybass: {
    _expf: "control rate: the one-pole glide coefficients exp(-1/(tau*SR)) (the 10 ms parameter glide, and the slide time), recomputed once per block",
    _powf: "control rate only: 10^(dB/20) for the level, once per block. The squares in the Pade tan, the pulse, the sub sine and the drive use sq(x), which does not call powf",
  },
  fm: {
    _expf: "control rate: the glide and slide coefficients exp(-1/(tau*SR)), the pitch-envelope and ADSR timing, once per block. The per-sample exponentials (pitch envelope, LFO depth, tone filter) use fmexp in fm.lib, a series, not expf",
    _powf: "control rate only: 10^(dB/20) for the level, 2^(cents/1200) for the operators' fine tuning and the unison detune, once per block. The squares use sq(x), which does not call powf",
  },
  psyfx: {
    _expf: "init: 10 ms glide poles; sweep and pitch exponentials use pfx_exp in WASM. count-imports.ts finds no post-init exp calls",
    _powf: "control rate: output/drive dB gains and Vowel Q. count-imports.ts measures 3 calls per 128-frame block; all audio-rate squares stay in WASM",
    _tanf: "control rate: Vowel's three fixed formant warps, once per block",
  },
  litesynth: {
    _expf: "control rate: the glide and slide coefficients exp(-1/(tau*SR)), the S&H smoother, and the key-tracking factor exp(key_track * ln(note/C4)), recomputed once per block",
    _logf: "control rate: ln(note / C4) for key tracking and ln(note / A4) for the pan spread, from the note's frequency slider, once per block",
    _powf: "control rate only: 10^(dB/20) for the level and 2^(semitones/12) for the oscillator 2 ratio, once per block. The squares (pulse, tan, LFO depth) use sq(x), which does not call powf",
  },
  proeq: {
    _cosf: "control rate: matched pole design and Butterworth cut-stage Q, once per block",
    _expf: "control rate: matched pole damping and coefficient smoothing poles, once per block or init",
    _powf: "control rate: band gain and output trim, once per block; sample squares use sq",
    _sinf: "control rate: matched response correction at the design frequency, once per block",
    _tanf: "control rate: TPT frequency warp and shelf bandwidth correction, once per block",
  },
  profilter: {
    _expf: "init: 10 ms coefficient and parameter glide poles",
    _powf: "control rate: drive/level/formant dB gains and stereo cutoff ratio; sample squares use sq",
    _tanf: "control rate: stereo and formant TPT frequency warps before coefficient smoothing",
  },
  blend: { _expf: "control rate: the one-pole glide coefficient exp(-1/(tau*SR)), once per block. The equal-power curve is a polynomial, not cos" },
  crossover: {
    _cosf: "control rate: the biquad coefficients cos(2 pi f / fs) of the two split frequencies, once per block each",
    _sinf: "control rate: the biquad coefficients sin(2 pi f / fs) of the two split frequencies, once per block each",
  },
  mix: {
    _expf: "control rate: the one-pole glide coefficient exp(-1/(tau*SR)), once per block",
    _powf: "control rate: 10^(dB/20) for the four input levels, once per block each",
  },
  utility: {
    _expf: "control rate: the one-pole glide coefficient exp(-1/(tau*SR)), once per block",
    _powf: "control rate: 10^(dB/20) for the gain, once per block",
  },
  eq3: {
    _expf: "control rate: the one-pole glide coefficient exp(-1/(tau*SR)), once per block",
    _powf: "control rate: 10^(dB/20) for the three band gains, once per block each",
    _tanf: "control rate: the filter coefficient tan(pi f / fs) of the three corner frequencies, once per block each",
  },
  vowel: {
    _expf: "control rate: the glide coefficients exp(-1/(tau*SR)), once at init",
    _powf: "control rate: 10^(dB/20) for the level and 13.33^bite for the Q, once per block each",
    _tanf: "control rate: the three filter coefficients tan(pi f / fs) from the formant sliders and mouth, once per block each",
  },
  phaser: {
    _expf: "control rate: the 10 ms parameter and stage-count glide poles, once per block",
    _powf: "control rate: 10^(dB/20) for output level, once per block; all audio-rate squares use mfx_sq",
  },
  flanger: {
    _expf: "control rate: the 10 ms parameter glide poles, once per block",
    _powf: "control rate: 10^(dB/20) for output level, once per block; all audio-rate squares use mfx_sq",
  },
  chorus: {
    _expf: "control rate: the 10 ms parameter and voice-count glide poles, once per block",
    _powf: "control rate: 10^(dB/20) for output level, once per block; all audio-rate squares use mfx_sq",
  },
  shifter: {
    _expf: "control rate: the 10 ms parameter glide poles, once per block",
    _powf: "control rate: 10^(dB/20) for output level, once per block; all audio-rate squares use mfx_sq",
  },
  space: {
    _expf: "control rate: glide, filter and decay-gain coefficients exp(...), recomputed once per block",
    _powf: "control rate: 10^(dB/20) for the output level and the decay gains, once per block",
    _tanf: "control rate: the input low-cut and the band-split filter designs, once per block",
    _cosf: "control rate: the coefficient of the delay-line modulation oscillator (jpverb), once per block (0.008 calls per frame)",
    _sinf: "control rate: the same oscillator coefficient, once per block (0.008 calls per frame)",
  },
  comp: {
    _expf: "control rate: the glide, attack and release coefficients exp(-1/(tau*SR)), once per block",
    _powf: "control rate: 10^(dB/20) for the threshold and the make-up gain, once per block. The gain computer's ln and exp are square roots and polynomials, not calls",
  },
  // FX wave stubs (2026-10-12): each lane extends its own entry, with a reason per import, as procomp's.
  delay3d: { _expf: "control rate: parameter, crossfade and duck poles", _powf: "control rate: tap and output dB gains", _tanf: "control rate: loop TPT filter warps" },
  progate: {
    _expf: "control rate: dyn_glide parameter poles, once per block or init",
    _powf: "control rate: ba.db2linear for makeup, once per block or init; the gate gain uses dyn_expm",
    _tanf: "control rate: dyn_tpt_hp/lp coefficient updates for the two key filters",
  },
  promb: {
    _expf: "control rate: dyn_glide and attack/release/detector poles exp(-1/(tau*SR)), once per block or init",
    _powf: "control rate: 10^(dB/20) for the input, output and band makeup gains, once per block; the gain computers use roots and polynomials",
  },
  autopan: {
    _expf: "control rate: the fixed 10 ms parameter/mode glide poles, once per block or init",
    _powf: "control rate: 10^(dB/20) for output level, once per block; the audio-rate sine is polynomial",
  },
  procomp: {
    _expf: "control rate: glide, attack/release/RMS/meter and detector high-pass poles, once per block or init",
    _powf: "control rate: threshold and manual makeup dB conversion, once per block; audio gain uses roots and polynomials",
  },
  polish: {
    _expf: "control rate: attack/release and short-term followers; init: parameter glides",
    _powf: "control rate: input trim and ceiling dB gains; audio-rate powers use dyn_sq",
    _cosf: "control rate: LR4 coefficients before sample glides",
    _sinf: "control rate: LR4 coefficients before sample glides",
    _tanf: "init: fixed Tape loss and BS.1770 K-weighting warps",
  },
  limiter: {
    _expf: "control rate: the glide and release coefficients exp(-1/(tau*SR)), once per block",
    _powf: "control rate: 10^(dB/20) for the ceiling, once per block",
  },
  delay: {
    _expf: "control rate: the one-pole glide and crossfade coefficients exp(-1/(tau*SR)), once per block",
    _powf: "control rate: 10^(dB/20) for the return level, once per block",
    _tanf: "control rate: the coefficients of the two feedback filters, once per block each",
  },
  acid: {
    _expf: "control rate: the decay envelope's per-sample pole exp(-1/(decay fs)) (the slider and the accent, once per block), the release, droop and accent poles, and the glide coefficient",
    _powf: "control rate: 2^(tune/12), 10^(dB/20) for the level and the accent gain, once per block. (The filter's coefficient chain has repeated factors of g; they are written with clamped copies so Faust does not turn them into powf per sample.)",
    _logf: "control rate: the square's threshold from the note's pitch, once per block",
  },
  space3d: {
    _expf: "control rate: per-line two-band T60 gains, random/parameter glide poles and duck release, once per block or init; smoothed afterwards",
    _powf: "control rate: output dB gain, once per block; audio-rate squares use sq",
    _tanf: "control rate: crossover and wet cut/mono filter warps, once per block before coefficient smoothing",
  },
  room: {
    _expf: "control rate: the damping filter's coefficient exp(-2 pi f/fs), the line gains' decay, and the glide coefficients, recomputed once per block from the sliders",
    _powf: "control rate: the damping cutoff 20000 * (1000/20000)^damping, the line gains 10^(-3 L/(fs T60)) and 10^(dB/20) for the output level, once per block",
    _tanf: "control rate: the filter design of the input low cut, once per block",
  },
  zita: {
    _expf: "control rate: the reverb's decay gains exp(-3 ln10 delay/t60) and the glide coefficient, recomputed once per block",
    _powf: "control rate: 10^(dB/20) for the output level, once per block",
    _tanf: "control rate: the filter design of the low crossover and of the input low cut, once per block",
    _cosf: "control rate: the high-shelf design, once per block",
  },
};

/** Names of the functions a wasm module imports from JavaScript, sorted. */
export function functionImports(wasm: WebAssembly.Module | Uint8Array): string[] {
  const module = wasm instanceof WebAssembly.Module ? wasm : new WebAssembly.Module(wasm as BufferSource);
  return WebAssembly.Module.imports(module).filter((i) => i.kind === "function").map((i) => i.name).sort();
}

/** The imports that are not on the module's allow-list, with a plain message each. Empty means the check passes. */
export function unlistedImports(id: string, imports: string[], allow: Allow | undefined): string[] {
  return imports.filter((name) => !allow || !(name in allow)).map(
    (name) => `${id}: the compiled module imports "${name}" from JavaScript and it is not on the allow-list. ` +
      `If it is called once per sample it is slow on every voice: rewrite the .dsp to avoid it (a square x*x compiles to powf(x,2); a library function may call tan or exp per sample). ` +
      `If it is fine (control rate, or the sound needs it), add it with the reason to IMPORT_ALLOW in packages/synth-dsp/scripts/facts.ts.`,
  );
}

/** Throws with every unlisted import of the module (the build fails on it). */
export function assertImports(id: string, imports: string[], allow: Allow | undefined = IMPORT_ALLOW[id]): void {
  const bad = unlistedImports(id, imports, allow);
  if (bad.length > 0) throw new Error(bad.join("\n"));
}

/** Allow-list entries the module no longer imports: the list is documentation and should not go stale. */
export function staleAllowed(imports: string[], allow: Allow | undefined): string[] {
  return Object.keys(allow ?? {}).filter((name) => !imports.includes(name));
}

// ---------- parameters ----------

type UiItem = { type?: string; label?: string; address?: string; index?: number; init?: number; min?: number; max?: number; step?: number; meta?: Record<string, string>[]; items?: UiItem[] };
export type FaustMetaJson = { name?: string; size: number; inputs: number; outputs: number; ui: UiItem[]; meta?: Record<string, string>[] };

export type ParameterInfo = {
  /** Faust's own address, "/PsyBass/cutoff". */
  address: string;
  /** The short name the engine and the song use ("cutoff"). */
  name: string;
  type: string;
  min: number;
  max: number;
  default: number;
  step: number;
  unit?: string;
  curve: "lin" | "log";
  /** From the .dsp's `[label:..]`, `[plate:..]` and `[hidden:1]` tags (underscores in a label are spaces). Only modules that tag their sliders have them. */
  label?: string;
  plate?: string;
  hidden?: true;
  /** `log` for a log scale, `db` for a level in dB, else `lin`. Only on tagged modules. */
  taper?: "lin" | "log" | "db";
  /** Offset of the value inside the instance, as the wasm module's setParamValue and getParamValue take it. */
  index: number;
};

/** Every parameter the compiled module exposes, read from its dsp-meta.json (the metadata Faust wrote at the same compile). */
export function parameterList(meta: FaustMetaJson): ParameterInfo[] {
  const out: ParameterInfo[] = [];
  const walk = (items: UiItem[]) => {
    for (const it of items) {
      if (it.items) walk(it.items);
      else if (it.address !== undefined && it.index !== undefined) {
        const m = Object.assign({}, ...(it.meta ?? [])) as Record<string, string>;
        const isButton = it.type === "button" || it.type === "checkbox";
        out.push({
          address: it.address, name: it.address.replace(/^\/[^/]+\//, ""), type: it.type ?? "unknown",
          min: isButton ? 0 : it.min ?? 0, max: isButton ? 1 : it.max ?? 1, default: it.init ?? 0, step: isButton ? 1 : it.step ?? 0,
          ...(m.unit ? { unit: m.unit } : {}), curve: m.scale === "log" ? "log" : "lin", index: it.index,
          ...(m.label ? { label: m.label.replace(/_/g, " ") } : {}), ...(m.plate ? { plate: m.plate, taper: m.scale === "log" ? "log" as const : m.unit === "dB" ? "db" as const : "lin" as const } : {}),
          ...(m.hidden === "1" ? { hidden: true as const } : {}),
        });
      }
    }
  };
  walk(meta.ui);
  return out.sort((a, b) => a.address.localeCompare(b.address));
}

// ---------- a bare instance, to check the metadata and the latency against the real code ----------

const BLOCK = 128;
const SR = 48000;
type Exports = {
  init(dsp: number, sr: number): void;
  compute(dsp: number, n: number, ins: number, outs: number): void;
  setParamValue(dsp: number, index: number, value: number): void;
  getParamValue(dsp: number, index: number): number;
};

/** One instance of the module in its own memory, laid out like the engine does (instance at 16, then the channel pointers and buffers). */
export function openInstance(wasm: Uint8Array | WebAssembly.Module, meta: FaustMetaJson) {
  const module = wasm instanceof WebAssembly.Module ? wasm : new WebAssembly.Module(wasm as BufferSource);
  const align = (n: number) => (n + 15) & ~15;
  // Every input and output channel gets its own buffer (at least two each, as before): inputs first, then outputs.
  const nIn = Math.max(2, meta.inputs), nOut = Math.max(2, meta.outputs);
  const dsp = 16, ptrs = align(dsp + meta.size), bufs = ptrs + 64, end = bufs + (nIn + nOut) * BLOCK * 4;
  const memory = new WebAssembly.Memory({ initial: Math.ceil(end / 65536) + 1 });
  const x = new WebAssembly.Instance(module, { env: { memory, memoryBase: 0, tableBase: 0, ...FAUST_MATH } }).exports as unknown as Exports;
  const f32 = new Float32Array(memory.buffer), i32 = new Int32Array(memory.buffer);
  for (let c = 0; c < nIn; c++) i32[(ptrs >> 2) + c] = bufs + c * BLOCK * 4;
  for (let c = 0; c < nOut; c++) i32[(ptrs >> 2) + 8 + c] = bufs + (nIn + c) * BLOCK * 4;
  x.init(dsp, SR);
  const inp = (c: number) => f32.subarray((bufs >> 2) + c * BLOCK, (bufs >> 2) + (c + 1) * BLOCK);
  const outp = (c: number) => f32.subarray((bufs >> 2) + (nIn + c) * BLOCK, (bufs >> 2) + (nIn + c + 1) * BLOCK);
  return {
    set: (index: number, v: number) => x.setParamValue(dsp, index, v),
    get: (index: number) => x.getParamValue(dsp, index),
    input: inp,
    output: outp,
    compute: () => x.compute(dsp, BLOCK, ptrs, ptrs + 32),
  };
}

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b)); // f32 storage

/**
 * Compare the metadata with what the compiled code does: after init every parameter reads its
 * default, and a value written reads back (at the minimum, the maximum and the default). Returns a
 * message per mismatch; empty means the list is what the module really exposes.
 */
export function checkParameters(wasm: Uint8Array | WebAssembly.Module, meta: FaustMetaJson): string[] {
  const bad: string[] = [];
  const m = openInstance(wasm, meta);
  for (const p of parameterList(meta)) {
    // A meter (bargraph) is only written by compute: before it, its memory holds whatever init left there. Its range is still checked below.
    if (!/bargraph/.test(p.type) && !near(m.get(p.index), p.default)) bad.push(`${p.address}: reads ${m.get(p.index)} after init, the metadata says default ${p.default}`);
    for (const v of [p.min, p.max, p.default]) {
      m.set(p.index, v);
      if (!near(m.get(p.index), v)) bad.push(`${p.address}: wrote ${v}, read back ${m.get(p.index)}`);
    }
  }
  return bad;
}

/**
 * Latency in samples. An effect gets a unit impulse on both inputs (parameters at their defaults);
 * an instrument gets a note on (gate up, frequency and gain at their defaults). The latency is the
 * first frame whose output is above -140 dBFS. 0 means the sound starts on the frame that asked for it.
 */
export function measureLatency(wasm: Uint8Array | WebAssembly.Module, meta: FaustMetaJson, instrument: boolean, params: Record<string, number> = {}): number {
  const m = openInstance(wasm, meta);
  const byName = new Map(parameterList(meta).map((p) => [p.name, p]));
  for (const [name, value] of Object.entries(params)) {
    const p = byName.get(name);
    if (!p) throw new Error(`No parameter ${name} to set for the latency probe.`);
    m.set(p.index, value);
  }
  if (instrument) {
    const gate = byName.get("gate");
    if (!gate) throw new Error("An instrument module needs a gate parameter.");
    m.set(gate.index, 1);
  } else for (let c = 0; c < Math.max(2, meta.inputs); c++) m.input(c)[0] = 1;
  for (let block = 0; block < 8; block++) {
    m.compute();
    // Every output counts (a Crossover's high band answers before its low band).
    for (let i = 0; i < BLOCK; i++) for (let c = 0; c < Math.max(2, meta.outputs); c++) if (Math.abs(m.output(c)[i]!) > 1e-7) return block * BLOCK + i;
    if (!instrument) for (let c = 0; c < Math.max(2, meta.inputs); c++) m.input(c)[0] = 0;
  }
  return -1; // never sounded within 1024 frames: the caller treats it as unknown
}

/**
 * Effects with no dry path. An echo is silent for as long as its delay time, so the impulse probe of
 * `measureLatency` would find no sound in 1024 frames at the musical default. The probe sets the listed
 * parameters (by name) to a short time so the module can be heard within the probe, and the module's
 * latency is recorded as 0: its delay time is the effect, not latency to compensate.
 */
/**
 * Modules whose audio ports are not the default (schema/spec.ts: two channels make the main port; further inputs are a
 * sidechain `key`, further outputs `out2`, `out3`…). Written into the descriptor as `ports`, which the spec then uses as is.
 */
type PortDecl = { name: string; kind: "audio"; direction: "in" | "out"; channels: number; role: "main" | "key" };
const stereo = (name: string, direction: "in" | "out"): PortDecl => ({ name, kind: "audio", direction, channels: 2, role: "main" });
export const PORTS: Record<string, PortDecl[]> = {
  procomp: [stereo("in", "in"), { name: "key", kind: "audio", direction: "in", channels: 2, role: "key" }, stereo("out", "out")],
  /** Two summed-and-crossfaded mains, A and B: neither is a key. */
  blend: [stereo("in", "in"), stereo("b", "in"), stereo("out", "out")],
  /** Four mains, each with its level. */
  mix: [stereo("in", "in"), stereo("in2", "in"), stereo("in3", "in"), stereo("in4", "in"), stereo("out", "out")],
  /** One input, three bands out: low, mid, high. */
  crossover: [stereo("in", "in"), stereo("out", "out"), stereo("out2", "out"), stereo("out3", "out")],
  /** One input, one output. */
  utility: [stereo("in", "in"), stereo("out", "out")],
  /** FX wave (2026-10-12): the 3D Delay ducks under a key (the kick); the Pro Gate opens from a key. */
  delay3d: [stereo("in", "in"), { name: "key", kind: "audio", direction: "in", channels: 2, role: "key" }, stereo("out", "out")],
  progate: [stereo("in", "in"), { name: "key", kind: "audio", direction: "in", channels: 2, role: "key" }, stereo("out", "out")],
  promb: [stereo("in", "in"), stereo("out", "out")],
  polish: [stereo("in", "in"), stereo("out", "out")],
  limiter: [stereo("in", "in"), stereo("out", "out")],
  autopan: [stereo("in", "in"), stereo("out", "out")],
};

export const LATENCY_PROBE: Record<string, { params: Record<string, number>; wetOnly?: true }> = {
  // FIR group delay is its timeline delay; the first pre-ring sample is not.
  // The exact delayed dry path measures the same integer delay in every mode.
  drive: { params: { mix: 0 } },
  polish: { params: { amount: 0 } },
  limiter: { params: { true_peak: 0 } },
  delay3d: { params: { mix: 0 } },
  delay: { params: { sync: 0, time_ms: 5 }, wetOnly: true },
  autopan: { params: { depth: 0 } },
};
