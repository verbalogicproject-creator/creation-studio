// ParamBridge v1 (DK1e, `docs/reviews/how-it-works-2026-10-11.md` §7.7, plugin-spec §4): the ONE way a plugin face
// touches its module. In the studio an adapter (apps/web/src/pages/Synth/pluginbridge.ts, DK3) turns it into command
// envelopes and engine reads; in a CLAP/VST3 webview a host adapter turns it into host parameters and automation
// gestures. A face never imports the web app or a store (the boundary test enforces it).
import { parsePsyfxSeq, seqWithParams, PsyfxSeq, SEQ_RATES, PresetTag, factoryFrames, WT_TABLE_INFO, WT_MOD_TARGETS, type VoiceState, type ModuleSpec } from "@creation-studio/synth";

/** What a face knows about one parameter at this moment. Amber shows `base`/`gesture`; patina shows `applied`. */
export type ParamValue = {
  /** The value saved in the song (or the host's current parameter value). */
  base: number;
  /** Viewer-owned MIDI learn badge; absent in hosts without MIDI learn. */
  midiCC?: number;
  automation?: { armed: boolean; playing: boolean };
  /** The value of an uncommitted drag, while a gesture is open. */
  gesture?: number;
  /** What the engine is applying now (a cable or the host moving it), when it differs from `base`. Never written back as the base. */
  applied?: number;
  /** The engine frame `applied` was read at (render-ahead runs ahead of the speakers; the face may delay its display by the latency). */
  appliedFrame?: number;
  /** False when the value can't be read back (a native module without readback, or the engine is off): the face shows the base only. */
  available: boolean;
  /** Which voice a per-voice value was read from (Faust instruments report voice 0). */
  voicePolicy?: "voice0" | "unit";
  /** Cables moving this parameter: how many, and the range they sweep in the parameter's units. */
  modulation?: { cables: number; range?: [number, number] };
};

/** An open gesture: one undo step in the studio, one automation gesture in a host. */
export interface Gesture {
  /** Move one of the gesture's parameters (preview: audible at once, not yet a song edit). */
  set(param: string, value: number): void;
  /** End it: one command envelope / one host gesture end. Resolves false if the studio refused it (the face falls back to the base). */
  commit(): Promise<boolean> | boolean;
  /** Abandon it: the parameters return to their base. */
  cancel(): void;
}

/**
 * The analysis feed of the bound node (T22): its output's spectrum, as the listener hears it now. `read` gives the newest
 * band levels (dB, log-spaced 20 Hz to 20 kHz; 0 dB is a full-scale sine in its band) or undefined before the first; call it
 * from one animation frame loop. `stop` frees the engine's slot: call it when the face unmounts.
 */
export interface AnalysisFeed {
  /** Hosts expose this when the engine is torn down, so a mounted face can acquire a fresh lease. */
  readonly closed?: boolean;
  read(): Float32Array | undefined;
  stop(): void;
}

/** The total level (dB) of a band spectrum: the bands hold power, so they add. */
export function levelDbOf(bands: ArrayLike<number>): number {
  let p = 0;
  for (let i = 0; i < bands.length; i++) p += 10 ** (bands[i]! / 10);
  return p > 0 ? 10 * Math.log10(p) : -Infinity;
}

export type PresetSummary = { id: string; name: string; origin: "factory" | "user"; tags: string[] };

/** One note of the pattern an instrument face looks at (time in beats, as the song stores it). */
export type PatternNote = { id: string; pitch: number; start: number; duration: number; velocity: number; slide: boolean; accent: boolean };

/** A read-only view of the pattern an instrument's channel plays: `steps` is the number of 1/16 steps (lengthBeats * 4). */
export type PatternView = { id: string; name: string; lengthBeats: number; steps: number; notes: PatternNote[] };

/** Hear a note of the bound instrument now. Never an edit: it leaves no undo step. */
export interface Audition {
  /** `velocity` is MIDI 0 to 127 (default 100). */
  noteOn(note: number, velocity?: number, accent?: boolean): void;
  noteOff(note: number): void;
}

/**
 * A read-only view of the pattern the bound instrument plays (the first MIDI pattern with notes for its channel). Edits
 * stay data actions on the bridge: `note-toggle` {step, pitch}, `note-accent` {id, on}, `note-slide` {id, on},
 * `note-pitch` {id, pitch}; each is one undo step.
 */
export interface PatternContext {
  pattern(): PatternView | undefined;
  /** Current host tempo for note-relative audition displays. */
  tempo?(): number;
  /** Psy FX's current lanes and effective timing, detached from the song. Edit with action("seq", pattern). */
  seq?(): Readonly<{ steps: number; rate: "1/16" | "1/8" | "1/32" | "1/8T" | "1/16T"; swing: number;
    lanes: Readonly<{ pitch: readonly number[]; filter: readonly number[]; gate: readonly number[]; fx: readonly number[]; prob: readonly number[] }> }>;

  /** Called when the pattern may have changed (any song change that touches patterns or lanes); returns an unsubscribe. */
  subscribe(fn: () => void): () => void;
}

/** Flat menu entries, grouped by action. Host adapters may omit the menu entirely. */
export type MenuItem = { id: string; label: string; group?: string; disabled?: boolean; hint?: string };

/** Read-only table data. Refs use `factory:<id>` or `asset:<id>` and are passed unchanged to the table action. */
export interface TableView {
  frames(osc: 1 | 2): Float32Array[] | undefined;
  name(osc: 1 | 2): string | undefined;
  list(): { ref: string; name: string; frames: number }[];
  subscribe(fn: () => void): () => void;
  /** A Wavetable LFO's saved one-cycle drawing (node data `lfo<N>Shape`), unvalidated; `subscribe` reports its changes. Optional for older hosts. */
  lfoShape?(lfo: 1 | 2 | 3 | 4): unknown;
}

export function tableReference(ref: string): { kind: "factory" | "asset"; id: string } | undefined {
  const at = ref.indexOf(":");
  const kind = ref.slice(0, at), id = ref.slice(at + 1);
  return at > 0 && id && (kind === "factory" || kind === "asset") ? { kind, id } : undefined;
}

/** WT's native slots have static ranges; live per-voice values remain engine read-back, never a UI oscillator. */
export function tableModulation(spec: ModuleSpec, param: string, read: (p: string) => number, baseRange?: [number, number]): ParamValue["modulation"] {
  if (spec.id !== "wavetable") return undefined;
  const p = spec.params.find((p) => p.name === param);
  if (!p) return undefined;
  let cables = 0, low = 0, high = 0;
  for (let i = 1; i <= 16; i++) {
    if (!spec.params.some((p) => p.name === `mod${i}_source`)) continue;
    const source = Math.round(read(`mod${i}_source`)), target = Math.round(read(`mod${i}_target`)), depth = read(`mod${i}_depth`);
    if (spec.params.some((p) => p.name === `mod${i}_bypass`) && read(`mod${i}_bypass`) > .5) continue;
    if (source <= 0 || WT_MOD_TARGETS[target] !== param || depth === 0) continue;
    cables++;
    const signed = (s: number) => [2, 3, 13, 14, 21].includes(s);
    const bipolar = !spec.params.some((p) => p.name === `mod${i}_bipolar`) || read(`mod${i}_bipolar`) > .5;
    const aux = spec.params.some((p) => p.name === `mod${i}_aux_source`) ? read(`mod${i}_aux_source`) : 0;
    const auxDepth = aux > 0 ? read(`mod${i}_aux_depth`) : 1;
    const values = (signed(source) && bipolar ? [-1, 1] : [0, 1]).flatMap((value) =>
      (aux > 0 ? signed(aux) ? [-1, 1] : [0, 1] : [1]).map((a) => value * depth * a * auxDepth));
    low += Math.min(...values); high += Math.max(...values);
  }
  if (!cables) return undefined;
  const base = read(param);
  const scale = (value: number, offset: number) => Math.min(p.max, Math.max(p.min, p.curve === "log" && p.min > 0 ? value * (p.max / p.min) ** offset : value + offset * (p.max - p.min)));
  return { cables, range: [scale(baseRange ? Math.min(...baseRange) : base, low), scale(baseRange ? Math.max(...baseRange) : base, high)] };
}

export type { VoiceState } from "@creation-studio/synth";

export interface ParamBridge {
  /** Engine-owned first voice / sequencer state as heard now; unsubscribe releases capture. At most 30 Hz. */
  voice?: { subscribe(fn: (state: VoiceState | undefined) => void): () => void };
  /** Optional: table selection belongs to node data, never to numeric ports. */
  table?: TableView;
  menu?: { items(param: string): MenuItem[]; run(param: string, id: string): Promise<true | false | { problem: string }> };
  /** The bound node: `addressKey` in the studio, a host id in a plugin. */
  readonly address: string;
  readonly spec: ModuleSpec;
  get(param: string): ParamValue;
  /** Open a gesture over one or more parameters (an EQ handle moves frequency and gain together). */
  begin(params: string[]): Gesture;
  /** A one-shot change: begin, set, commit. */
  set(param: string, value: number): Promise<boolean> | boolean;
  /**
   * A typed data action that is not a numeric parameter: a sample or pad assignment, a root note, a loop mode, a
   * follower's source. Never a cable target. Unknown names are refused.
   */
  action(name: string, payload: unknown): Promise<boolean> | boolean;
  /** Called with the parameters whose values changed (set or applied), batched per frame; returns an unsubscribe. */
  subscribe(fn: (changed: readonly string[]) => void): () => void;
  presets: {
    list(): PresetSummary[];
    /** Apply one: one undo step. Resolves false when refused (for example, a preset from a newer major version). */
    apply(id: string): Promise<boolean> | boolean;
    save?(name: string, tags: string[]): Promise<PresetSummary> | PresetSummary;
    rename?(id: string, name: string): Promise<boolean> | boolean;
    remove?(id: string): Promise<boolean> | boolean;
    /** Keep the current settings as A or B, recall one, or copy A to B. Scoped to this address. */
    ab(op: "store-a" | "store-b" | "recall-a" | "recall-b" | "copy-a-to-b"): void;
  };
  capabilities: { audition: boolean; media: boolean; analysis: boolean; presets: boolean };
  /** Present when `capabilities.analysis`: open the node's analysis feed (undefined when the engine is off or has no free slot). */
  analysis?: {
    /** Bound-node output by default; master fallback for insert faces when raw taps are unavailable. */
    watch(scope?: "master"): AnalysisFeed | undefined;
    /** Bound node's main input/output. Each signal uses one of four host leases; stop on close. */
    tap?(side: "pre" | "post"): AnalysisFeed | undefined;
  };
  /** Present when `capabilities.audition` (an instrument address): play and release a note of the bound instrument. */
  audition?: Audition;
  /** Present for an instrument address: the pattern it plays, read-only. */
  context?: PatternContext;
  /** The face's scale step (1, 1.25, 1.5 or 2). */
  readonly scale: number;
}

/** The port anchor of a parameter on a face: the cable layer finds `data-port` values of this form. */
export const portAnchor = (address: string, param: string) => `${address}#${param}`;

// ---------- a mock adapter, and the contract every adapter must pass ----------

/** An in-memory bridge for tests and the mockups: it records undo steps and lets a test move `applied` values. */
export function mockBridge(spec: ModuleSpec, opts: { address?: string; presets?: { id: string; name: string; params: Record<string, number> }[] } = {}) {
  const presets = (opts.presets ?? []).map((p) => ({ ...p, origin: "factory" as "factory" | "user", tags: [] as string[] }));
  let nextPreset = 0;
  const checkedName = (name: string) => { const n = name.trim(); if (!n || n.length > 60) throw new Error("Give the preset a name of 1 to 60 characters."); return n; };
  const base = new Map(spec.params.map((p) => [p.name, p.default]));
  const applied = new Map<string, number>();
  const modulation = new Map<string, NonNullable<ParamValue["modulation"]>>();
  const gesture = new Map<string, number>();
  const listeners = new Set<(c: readonly string[]) => void>();
  const undo: Record<string, number>[] = [];
  const slots: { a?: Map<string, number>; b?: Map<string, number> } = {};
  const auditions: { kind: "on" | "off"; note: number; velocity?: number; accent?: boolean }[] = [];
  const emit = (c: readonly string[]) => { const changed = spec.id === "wavetable" && c.some((n) => /^mod(?:[1-9]|1[0-6])_/.test(n)) ? spec.params.map((p) => p.name) : c; for (const f of listeners) f(changed); };
  const known = (p: string) => { if (!base.has(p)) throw new Error(`${spec.id} has no parameter ${p}.`); };
  const writable = (p: string) => { known(p); const s = spec.params.find((x) => x.name === p)!; return s.caps.editable; };
  const tableListeners = new Set<() => void>();
  const tableCache = new Map<string, Float32Array[]>();
  const tables = { 1: "analog", 2: "analog" };
  const tableActions: { name: string; payload: unknown }[] = [];
  let sequence = parsePsyfxSeq(undefined);
  const seqListeners = new Set<() => void>();
  const seqActions: { name: string; payload: unknown }[] = [];
  const generated = (id: string) => { let f = tableCache.get(id); if (!f) { f = factoryFrames(id); tableCache.set(id, f); } return f; };
  const bridge: ParamBridge = {
    address: opts.address ?? `mock/${spec.id}`,
    spec,
    get: (p) => { known(p); const a = applied.get(p); const external = modulation.get(p), internal = tableModulation(spec, p, (n) => gesture.get(n) ?? base.get(n)!, external?.range); const m = internal ? { cables: internal.cables + (external?.cables ?? 0), range: internal.range } : external; return { base: base.get(p)!, ...(gesture.has(p) ? { gesture: gesture.get(p)! } : {}), ...(a === undefined ? {} : { applied: a }), available: true, voicePolicy: "unit", ...(m ? { modulation: m } : {}) }; },
    begin(params) {
      for (const p of params) known(p);
      let open = true;
      return {
        set: (p, v) => { if (!open || !params.includes(p) || !writable(p)) return; gesture.set(p, v); emit([p]); },
        commit: () => {
          if (!open) return false;
          open = false;
          const step: Record<string, number> = {};
          for (const p of params) if (gesture.has(p)) { step[p] = base.get(p)!; base.set(p, gesture.get(p)!); gesture.delete(p); }
          if (Object.keys(step).length) undo.push(step);
          emit(params);
          return true;
        },
        cancel: () => { open = false; for (const p of params) gesture.delete(p); emit(params); },
      };
    },
    set(p, v) { const g = bridge.begin([p]); g.set(p, v); return g.commit(); },
    action(name, payload) {
      if (name === "seq" && spec.id === "psyfx") {
        const parsed = PsyfxSeq.safeParse(payload);
        if (!parsed.success) return false;
        sequence = parsed.data; undo.push({}); seqActions.push({ name, payload: structuredClone(sequence) });
        base.set("seq_steps", sequence.steps); base.set("seq_rate", SEQ_RATES.indexOf(sequence.rate)); base.set("seq_swing", sequence.swing);
        emit(["seq_steps", "seq_rate", "seq_swing"]); for (const fn of seqListeners) fn(); return true;
      }
      if (name !== "table" || spec.id !== "wavetable" || !payload || typeof payload !== "object") return false;
      const a = payload as { osc?: unknown; ref?: unknown };
      const ref = typeof a.ref === "string" ? tableReference(a.ref) : a.ref as { kind?: string; id?: string } | undefined;
      if ((a.osc !== 1 && a.osc !== 2) || ref?.kind !== "factory" || !WT_TABLE_INFO.some((t) => t.id === ref.id)) return false;
      tables[a.osc] = ref.id!; undo.push({}); tableActions.push({ name, payload });
      for (const fn of tableListeners) fn();
      return true;
    },
    ...(spec.id === "psyfx" ? { context: {
      pattern: () => undefined, tempo: () => 145,
      seq: () => { const p = seqWithParams(structuredClone(sequence), Object.fromEntries(base)); for (const lane of Object.values(p.lanes)) Object.freeze(lane); Object.freeze(p.lanes); return Object.freeze(p); },
      subscribe: (fn: () => void) => { seqListeners.add(fn); return () => { seqListeners.delete(fn); }; },
    } } : {}),
    ...(spec.id === "wavetable" ? { table: {
      frames: (osc: 1 | 2) => generated(tables[osc]),
      name: (osc: 1 | 2) => WT_TABLE_INFO.find((t) => t.id === tables[osc])?.name,
      list: () => WT_TABLE_INFO.map((t) => ({ ref: `factory:${t.id}`, name: t.name, frames: t.id === "sine" ? 1 : 32 })),
      subscribe: (fn: () => void) => { tableListeners.add(fn); return () => { tableListeners.delete(fn); }; },
    } } : {}),
    menu: {
      items: () => [{ id: "lfo", label: "New LFO", group: "Modulate with…" }, { id: "macro1", label: "Macro 1", group: "Connect to macro" }, { id: "automate", label: "Automate" }],
      async run(p, id) { known(p); if (!["lfo", "macro1", "automate"].includes(id)) return false; if (!writable(p)) return { problem: "This parameter cannot be edited." }; undo.push({}); emit([p]); return true; },
    },
    subscribe: (f) => { listeners.add(f); return () => listeners.delete(f); },
    presets: {
      list: () => presets.map(({ id, name, origin, tags }) => ({ id, name, origin, tags: [...tags] })),
      save(name, tags) {
        const n = checkedName(name);
        if (tags.length > 12 || tags.some((t) => !PresetTag.safeParse(t).success)) throw new Error("Choose up to 12 preset tags.");
        let id: string;
        do id = `user-${++nextPreset}`; while (presets.some((p) => p.id === id));
        const preset = { id, name: n, origin: "user" as const, tags: [...tags], params: Object.fromEntries(base) };
        presets.push(preset);
        return { id, name: n, origin: "user", tags: [...tags] };
      },
      rename(id, name) { const n = checkedName(name); const p = presets.find((p) => p.id === id && p.origin === "user"); if (!p) return false; p.name = n; return true; },
      remove(id) { const i = presets.findIndex((p) => p.id === id && p.origin === "user"); if (i < 0) return false; presets.splice(i, 1); return true; },
      apply(id) {
        const pr = presets.find((x) => x.id === id);
        if (!pr) return false;
        undo.push(Object.fromEntries(base));
        for (const p of spec.params) base.set(p.name, pr.params[p.name] ?? p.default);
        emit(spec.params.map((p) => p.name));
        return true;
      },
      ab(op) {
        if (op === "store-a") slots.a = new Map(base);
        else if (op === "store-b") slots.b = new Map(base);
        else if (op === "copy-a-to-b") { if (slots.a) slots.b = new Map(slots.a); }
        else { const s = op === "recall-a" ? slots.a : slots.b; if (s) { undo.push(Object.fromEntries(base)); for (const [k, v] of s) base.set(k, v); emit([...s.keys()]); } }
      },
    },
    capabilities: { audition: true, media: false, analysis: false, presets: true },
    audition: {
      noteOn: (note, velocity, accent) => { auditions.push({ kind: "on", note, ...(velocity === undefined ? {} : { velocity }), ...(accent === undefined ? {} : { accent }) }); },
      noteOff: (note) => { auditions.push({ kind: "off", note }); },
    },
    scale: 1,
  };
  return { bridge, auditions, tableActions, seqActions, moveModulation: (p: string, value: ParamValue["modulation"]) => { known(p); if (value) modulation.set(p, value); else modulation.delete(p); emit([p]); }, undoSteps: () => undo.length, moveApplied: (p: string, v: number | undefined) => { if (v === undefined) applied.delete(p); else applied.set(p, v); emit([p]); } };
}

/**
 * The contract every adapter passes (the mock now; the studio adapter in DK3; a host adapter with PF-E). Returns the
 * failures in words; empty means it passes. `moveApplied` lets the check stand in for a cable.
 */
export async function bridgeContract(make: () => { bridge: ParamBridge; undoSteps: () => number; moveApplied: (p: string, v: number | undefined) => void }): Promise<string[]> {
  const fail: string[] = [];
  const { bridge, undoSteps, moveApplied } = make();
  const p = bridge.spec.params.find((x) => x.caps.editable && x.control === "continuous");
  if (!p) return ["The module has no editable parameter to test with."];
  const mid = p.min + (p.max - p.min) / 2;
  // The end of the range farthest from the default, so the move is a real change (a default may sit at either end).
  const far = p.default - p.min >= p.max - p.default ? p.min : p.max;
  const back = far === p.max ? p.min : p.max;
  let heard: string[] = [];
  const off = bridge.subscribe((c) => { heard = [...heard, ...c]; });

  const g = bridge.begin([p.name]);
  g.set(p.name, mid);
  g.set(p.name, far);
  if (bridge.get(p.name).gesture !== far) fail.push("A gesture's value is not visible while the gesture is open.");
  if (bridge.get(p.name).base !== p.default) fail.push("A gesture changed the base before it was committed.");
  if ((await g.commit()) !== true) fail.push("A gesture's commit was refused.");
  if (undoSteps() !== 1) fail.push(`A gesture of two moves made ${undoSteps()} undo steps, not 1.`);
  if (bridge.get(p.name).base !== far) fail.push("The committed value is not the base afterwards.");
  if (!heard.includes(p.name)) fail.push("Subscribers did not hear the change.");

  const c = bridge.begin([p.name]);
  c.set(p.name, back);
  c.cancel();
  if (bridge.get(p.name).base !== far || bridge.get(p.name).gesture !== undefined) fail.push("A cancelled gesture left a value behind.");
  if (undoSteps() !== 1) fail.push("A cancelled gesture made an undo step.");

  moveApplied(p.name, mid);
  const v = bridge.get(p.name);
  if (v.applied !== mid || v.base !== far) fail.push("An applied value (a cable) must show beside the base, never replace it.");
  moveApplied(p.name, undefined);

  const ro = bridge.spec.params.find((x) => x.caps.readOnly || x.caps.hostOwned);
  if (ro) { const before = bridge.get(ro.name).base; await bridge.set(ro.name, ro.max === before ? ro.min : ro.max); if (bridge.get(ro.name).base !== before) fail.push(`A face could write ${ro.name}, which is ${ro.caps.readOnly ? "read-only" : "the host's"}.`); }

  if (bridge.audition) {
    if (!bridge.capabilities.audition) fail.push("The bridge has an audition but does not declare the capability.");
    const before = undoSteps();
    bridge.audition.noteOn(60, 100, false);
    bridge.audition.noteOff(60);
    if (undoSteps() !== before) fail.push("An audition note made an undo step.");
  } else if (bridge.capabilities.audition) fail.push("The bridge declares audition but has none.");

  try { bridge.get("no-such-parameter"); fail.push("Reading an unknown parameter did not fail."); } catch { /* expected */ }
  if ((await bridge.action("no-such-action", null)) !== false) fail.push("An unknown action was accepted.");
  if (bridge.presets.save) {
    const before = undoSteps();
    try {
      const saved = await bridge.presets.save("Contract preset", ["warm"]);
      if (!bridge.presets.list().some((p) => p.id === saved.id && p.origin === "user" && p.tags.includes("warm"))) fail.push("A saved preset is missing from the list.");
      if (bridge.presets.rename) {
        if (!await bridge.presets.rename(saved.id, "Renamed preset") || !bridge.presets.list().some((p) => p.id === saved.id && p.name === "Renamed preset")) fail.push("A renamed preset did not change in the list.");
      }
      if (bridge.presets.remove) {
        if (!await bridge.presets.remove(saved.id) || bridge.presets.list().some((p) => p.id === saved.id)) fail.push("A removed preset stayed in the list.");
      }
      if (undoSteps() !== before) fail.push("Managing presets changed the song's undo history.");
    } catch { fail.push("Preset management failed."); }
  }
  off();
  return fail;
}
