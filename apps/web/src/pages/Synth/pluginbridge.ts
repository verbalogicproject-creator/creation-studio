// The studio's ParamBridge adapter (DK3 step 0, `docs/reviews/how-it-works-2026-10-11.md` §7.7): the one path from a plugin
// face to the song and the engine. A gesture moves the engine at once (a live value, no song edit) and its commit is ONE
// `set_params` envelope, one undo step; a cancel puts the engine back on the base. Applied values (what a cable is doing)
// are read back from the render engine only for the parameters a cable moves, only while someone listens. Every face,
// AutoFace or custom glass, uses this; it passes `bridgeContract` (pluginbridge.test.ts).
import { addressKey, nodeAt, type ModulePreset, type ModuleSpec, type NodeAddress, type Song } from "@creation-studio/synth";
import type { ParamBridge, ParamValue, PresetSummary } from "@creation-studio/plugin-ui";
import { appliedValue, liveParam, setTouched, useAudio, watchSpectrum } from "./audio.ts";
import { headNode, type ParamTarget } from "./params.ts";
import { synthStore, type SynthStore } from "./store.ts";

/** What the bridge needs from the engine; the default is the page's audio session. */
export type BridgeEngine = {
  live(target: ParamTarget, value: number): void;
  touch(active: boolean): void;
  applied(key: string, param: string): Promise<number | undefined>;
  ready(): boolean;
  /** The analysis feed of an engine unit (T22); absent in tests that don't need it. */
  spectrum?(key: string): { read(): Float32Array | undefined; stop(): void } | undefined;
};

export const studioEngine: BridgeEngine = {
  live: liveParam,
  touch: setTouched,
  applied: appliedValue,
  ready: () => useAudio.getState().status === "ready",
  spectrum: watchSpectrum,
};

export type StudioBridgeDeps = {
  store?: SynthStore;
  engine?: BridgeEngine;
  /** The module's factory and user presets (lane P fills these; empty until then). */
  presets?: () => readonly ModulePreset[];
  /** The face's scale step. */
  scale?: number;
  /** How often cabled values are read back while subscribed (ms). */
  pollMs?: number;
};

/** The engine's view of a node: its live-parameter target and its unit key, or undefined when the engine cannot reach it. */
export function engineTargetOf(song: Song, a: NodeAddress, param: string): { target: ParamTarget; key: string } | undefined {
  if (a.patch === "instrument") {
    const owner = a.owner;
    if (owner.kind !== "channel") return undefined;
    const channel = song.channels.find((c) => c.id === owner.id);
    // The engine binds the head instrument node only (engineKeyOf); deeper instrument nodes are song-only for now.
    if (channel === undefined || headNode(channel)?.id !== a.node) return undefined;
    return { target: { kind: "instrument", channel: channel.id, param }, key: `${channel.id}/${a.node}` };
  }
  const owner = a.owner.kind === "master" ? "master" : a.owner.id;
  return { target: { kind: "insert", owner, node: a.node, param }, key: `${owner}/${a.node}` };
}

/** The cables (song.connections) that move one parameter of this node. */
function cablesOn(song: Song, a: NodeAddress, param: string): number {
  return song.connections.filter((c) => {
    const t = c.target;
    if ((t.kind !== "instrument" && t.kind !== "insert") || t.param !== param) return false;
    if (t.kind === "instrument") return a.patch === "instrument" && a.owner.kind === "channel" && a.owner.id === t.channel && headNode(song.channels.find((x) => x.id === t.channel)!)?.id === a.node;
    if (t.kind === "insert") return a.patch === "inserts" && t.node === a.node && t.owner === (a.owner.kind === "master" ? "master" : a.owner.id);
    return false;
  }).length;
}

/** A ParamBridge bound to one node of the open song. */
export function studioBridge(address: NodeAddress, spec: ModuleSpec, deps: StudioBridgeDeps = {}) {
  const store = deps.store ?? synthStore;
  const engine = deps.engine ?? studioEngine;
  const key = addressKey(address);
  const specs = new Map(spec.params.map((p) => [p.name, p]));
  const gesture = new Map<string, number>();
  const applied = new Map<string, number>();
  const listeners = new Set<(changed: readonly string[]) => void>();
  const slots: { a?: Record<string, number>; b?: Record<string, number> } = {};

  const known = (p: string) => { const s = specs.get(p); if (!s) throw new Error(`${spec.name} has no parameter ${p}.`); return s; };
  const writable = (p: string) => { const s = specs.get(p); return s !== undefined && s.caps.editable && !s.caps.readOnly && !s.caps.hostOwned && !s.caps.noteDriven; };
  const node = () => nodeAt(store.getState().song, address);
  const baseOf = (p: string) => node()?.state.params[p] ?? known(p).default;
  const emit = (changed: readonly string[]) => { if (changed.length) for (const f of [...listeners]) f(changed); };
  const live = (p: string, v: number) => { const t = engineTargetOf(store.getState().song, address, p); if (t) engine.live(t.target, v); };
  const values = () => Object.fromEntries(spec.params.filter((p) => writable(p.name)).map((p) => [p.name, baseOf(p.name)]));

  /** One undo step: a `set_params` envelope. False when the store refuses it (the node is gone, or the value is out of range). */
  const write = (params: Record<string, number>, label: string): boolean => {
    if (Object.keys(params).length === 0) return true;
    if (!node()) return false;
    return store.getState().edit(label, [{ op: "set_params", address, params }]);
  };

  // Song changes (this bridge's commits, undo, an agent, a preset) reach subscribers as the parameters whose base moved.
  let last = node()?.state.params;
  const offSong = store.subscribe((s, prev) => {
    if (s.song === prev.song) return;
    const now = nodeAt(s.song, address)?.state.params;
    if (now === last) return;
    const before = last ?? {};
    last = now;
    emit(spec.params.map((p) => p.name).filter((p) => (now?.[p] ?? undefined) !== (before[p] ?? undefined)));
  });

  // Read-back of cabled parameters, only while subscribed and the audio runs.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let polling = false;
  const poll = async () => {
    if (!polling) return;
    const song = store.getState().song;
    const changed: string[] = [];
    if (engine.ready()) {
      await Promise.all(spec.params.filter((p) => cablesOn(song, address, p.name) > 0).map(async (p) => {
        const t = engineTargetOf(song, address, p.name);
        const v = t ? await engine.applied(t.key, p.name) : undefined;
        const had = applied.get(p.name);
        if (v === undefined || !Number.isFinite(v)) { if (had !== undefined) { applied.delete(p.name); changed.push(p.name); } return; }
        if (had !== v) { applied.set(p.name, v); changed.push(p.name); }
      }));
    }
    emit(changed);
    if (polling) timer = setTimeout(() => void poll(), deps.pollMs ?? 100);
  };

  const bridge: ParamBridge = {
    address: key,
    spec,
    get(p): ParamValue {
      known(p);
      const song = store.getState().song;
      const cables = cablesOn(song, address, p);
      const a = applied.get(p);
      return {
        base: baseOf(p),
        ...(gesture.has(p) ? { gesture: gesture.get(p)! } : {}),
        ...(a === undefined ? {} : { applied: a }),
        available: node() !== undefined,
        voicePolicy: address.patch === "instrument" ? "voice0" : "unit",
        ...(cables > 0 ? { modulation: { cables } } : {}),
      };
    },
    begin(params) {
      for (const p of params) known(p);
      let open = true;
      engine.touch(true);
      const close = () => { if (open) { open = false; engine.touch(false); } };
      return {
        set(p, v) {
          if (!open || !params.includes(p) || !writable(p)) return;
          const s = specs.get(p)!;
          const value = Math.min(s.max, Math.max(s.min, v));
          gesture.set(p, value);
          live(p, value);
          emit([p]);
        },
        commit() {
          if (!open) return false;
          close();
          const moved = Object.fromEntries(params.filter((p) => gesture.has(p)).map((p) => [p, gesture.get(p)!]));
          for (const p of params) gesture.delete(p);
          const ok = write(Object.fromEntries(Object.entries(moved).filter(([p, v]) => baseOf(p) !== v)), `${spec.name} ${params.join(", ")}`);
          if (!ok) for (const p of Object.keys(moved)) live(p, baseOf(p));
          emit(params);
          return ok;
        },
        cancel() {
          if (!open) return;
          close();
          for (const p of params) if (gesture.delete(p)) live(p, baseOf(p));
          emit(params);
        },
      };
    },
    set(p, v) { const g = bridge.begin([p]); g.set(p, v); return g.commit(); },
    // Data actions (pads, samples, sources) arrive with the faces that need them; until then every action is refused.
    action: () => false,
    subscribe(f) {
      listeners.add(f);
      if (!polling) { polling = true; void poll(); }
      return () => {
        listeners.delete(f);
        if (listeners.size === 0) { polling = false; clearTimeout(timer); }
      };
    },
    presets: {
      list: (): PresetSummary[] => (deps.presets?.() ?? []).filter((p) => p.module.id === spec.id).map((p) => ({ id: p.id, name: p.name, origin: p.origin, tags: [...p.tags] })),
      apply(id) {
        const preset = deps.presets?.().find((p) => p.id === id && p.module.id === spec.id);
        if (!preset || !node()) return false;
        if (Number(preset.module.version.split(".")[0]) > Number(spec.version.split(".")[0])) return false;
        return store.getState().edit(`${spec.name} preset ${preset.name}`, [{ op: "apply_preset", address, preset }]);
      },
      ab(op) {
        if (op === "store-a") slots.a = values();
        else if (op === "store-b") slots.b = values();
        else if (op === "copy-a-to-b") { if (slots.a) slots.b = { ...slots.a }; }
        else {
          const s = op === "recall-a" ? slots.a : slots.b;
          if (s) write(Object.fromEntries(Object.entries(s).filter(([p, v]) => baseOf(p) !== v)), `${spec.name} ${op === "recall-a" ? "A" : "B"}`);
        }
      },
    },
    capabilities: { audition: false, media: false, analysis: engine.spectrum !== undefined, presets: deps.presets !== undefined },
    // The node's own unit key: an insert's `<owner>/<node>`, an instrument's `<channel>/<node>` (engineTargetOf).
    ...(engine.spectrum ? { analysis: { watch: () => { const t = engineTargetOf(store.getState().song, address, ""); return t ? engine.spectrum!(t.key) : undefined; } } } : {}),
    scale: deps.scale ?? 1,
  };

  return {
    bridge,
    /** Stop listening to the song and the engine (the face's window closed). */
    dispose() { offSong(); polling = false; clearTimeout(timer); listeners.clear(); },
    /** For tests and the contract: stand in for a cable's applied value. */
    moveApplied(p: string, v: number | undefined) { if (v === undefined) applied.delete(p); else applied.set(p, v); emit([p]); },
  };
}
