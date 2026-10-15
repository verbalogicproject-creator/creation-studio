// The ParamBridge over a plugin's webview (docs/design/plugin-webview-protocol.md, v1): the face stays the one the studio shows,
// and this adapter turns its calls into the plugin's bound functions (pb_*) and its pushes (window.__pb) back into values.
// Pure: the host object is injected, so tests drive it without a browser or a plugin.
import type { ModuleSpec } from "@creation-studio/synth";
import type { Gesture, ParamBridge, ParamValue, PresetSummary } from "../bridge.ts";

/** What `pb_ready` returns (protocol v1). */
export type WebviewReady = {
  protocol: 1;
  plugin?: string; version?: string;
  params: { name: string; id: number; min: number; max: number; default: number; stepped?: boolean; hidden?: boolean; enum?: string[] }[];
  values: Record<string, number>;
  sounds: { index: number; name: string }[];
  sound: number;
  bpm?: number;
  sampleRate?: number;
};
/** The plugin's bound functions: `call("pb_set", name, value)` and the like. */
export type WebviewHost = { call(fn: "pb_begin" | "pb_set" | "pb_end" | "pb_sound" | "pb_note" | "pb_ready", ...args: unknown[]): Promise<unknown> | unknown };
/** What the plugin pushes (it calls these as `window.__pb.values(…)` and so on). */
export type WebviewReceiver = {
  values(changed: Record<string, number>): void;
  transport(t: { bpm?: number; playing?: boolean }): void;
  sound(index: number): void;
};

export function createWebviewBridge(spec: ModuleSpec, host: WebviewHost, ready: WebviewReady, opts: { address?: string; scale?: number } = {}): { bridge: ParamBridge; receive: WebviewReceiver } {
  const specOf = new Map(spec.params.map((p) => [p.name, p]));
  const base = new Map(spec.params.map((p) => [p.name, ready.values[p.name] ?? p.default]));
  if (ready.bpm !== undefined && specOf.has("bpm")) base.set("bpm", ready.bpm);
  const gesture = new Map<string, number>();
  const listeners = new Set<(changed: readonly string[]) => void>();
  const emit = (changed: readonly string[]) => { if (changed.length) for (const fn of listeners) fn(changed); };
  const known = (p: string) => { if (!specOf.has(p)) throw new Error(`${spec.id} has no parameter ${p}.`); };
  const clamp = (p: string, v: number) => { const s = specOf.get(p)!; return Math.min(s.max, Math.max(s.min, v)); };
  // Hidden parameters the host writes (bpm, the voice's freq/gate) are never sent from the face.
  const writable = (p: string) => specOf.get(p)!.caps.editable && !ready.params.find((x) => x.name === p)?.hidden;
  const slots: { a?: Map<string, number>; b?: Map<string, number> } = {};

  const begin = (params: string[]): Gesture => {
    params.forEach(known);
    const live = params.filter(writable);
    const start = new Map(live.map((p) => [p, base.get(p)!]));
    for (const p of live) void host.call("pb_begin", p);
    let open = true;
    return {
      // Live in a host: every move reaches the plugin (automation records the drag); the gesture is the host's undo step.
      set(p, v) {
        if (!open || !start.has(p)) return;
        const value = clamp(p, v);
        gesture.set(p, value); // the base stays until commit; the plugin hears every move
        void host.call("pb_set", p, value);
        emit([p]);
      },
      commit() {
        if (!open) return false;
        open = false;
        for (const p of live) { if (gesture.has(p)) base.set(p, gesture.get(p)!); gesture.delete(p); void host.call("pb_end", p); }
        emit(live);
        return true;
      },
      cancel() {
        if (!open) return;
        open = false;
        for (const [p, v] of start) { if (gesture.has(p)) void host.call("pb_set", p, v); gesture.delete(p); void host.call("pb_end", p); }
        emit(live);
      },
    };
  };
  const applyAll = (values: Map<string, number>) => {
    const names = [...values.keys()].filter(writable);
    const g = begin(names);
    for (const p of names) g.set(p, values.get(p)!);
    return g.commit();
  };
  const presets: ParamBridge["presets"] = {
    list: (): PresetSummary[] => ready.sounds.map((s) => ({ id: `sound:${s.index}`, name: s.name, origin: "factory", tags: [] })),
    apply(id) {
      const index = Number(/^sound:(\d+)$/.exec(id)?.[1]);
      if (!ready.sounds.some((s) => s.index === index)) return false;
      void host.call("pb_sound", index);
      return true;
    },
    // A/B lives in the face's session only (the host's own presets cover saving).
    ab(op) {
      const snapshot = () => new Map(base);
      if (op === "store-a") slots.a = snapshot();
      else if (op === "store-b") slots.b = snapshot();
      else if (op === "copy-a-to-b") { if (slots.a) slots.b = new Map(slots.a); }
      else { const slot = op === "recall-a" ? slots.a : slots.b; if (slot) applyAll(slot); }
    },
  };
  const bridge: ParamBridge = {
    address: opts.address ?? `vst/${spec.id}`,
    spec,
    scale: opts.scale ?? 1,
    get(p): ParamValue { known(p); return { base: base.get(p)!, ...(gesture.has(p) ? { gesture: gesture.get(p)! } : {}), available: true, voicePolicy: "unit" }; },
    begin,
    set(p, v) { const g = begin([p]); g.set(p, v); return g.commit(); },
    action: () => false,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    presets,
    capabilities: { audition: true, media: false, analysis: false, presets: true },
    audition: {
      noteOn(note, velocity = 100, accent = false) { void host.call("pb_note", note, accent ? 127 : velocity, true); },
      noteOff(note) { void host.call("pb_note", note, 0, false); },
    },
  };
  const receive: WebviewReceiver = {
    values(changed) {
      const names: string[] = [];
      for (const [p, v] of Object.entries(changed)) {
        if (!specOf.has(p) || !Number.isFinite(v)) continue;
        // A value the face is dragging is the face's until the gesture ends; the plugin's echo is ignored.
        if (gesture.has(p)) continue;
        if (base.get(p) !== v) { base.set(p, v); names.push(p); }
      }
      emit(names);
    },
    transport(t) {
      if (t.bpm !== undefined && specOf.has("bpm") && base.get("bpm") !== t.bpm) { base.set("bpm", t.bpm); emit(["bpm"]); }
    },
    // The bridge has no "current preset"; the Sound's values arrive through `values`.
    sound() {},
  };
  return { bridge, receive };
}
