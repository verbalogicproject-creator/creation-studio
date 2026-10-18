import { useMidiSetup } from "../../desk/midi/setup.ts";
import { touchTarget, targetKey } from "./lasttouched.ts";
import { voiceSubscription, type VoiceFeed, bpmAt, PsyfxSeq, parsePsyfxSeq, seqWithParams, SEQ_RATES, canvasTarget } from "@creation-studio/synth";
import { director } from "../../debug/director.ts";
import { cableJourney, noteInput } from "../../debug/reporters.ts";
// The studio's ParamBridge adapter (DK3 step 0, `docs/reviews/how-it-works-2026-10-11.md` §7.7): the one path from a plugin
// face to the song and the engine. A gesture moves the engine at once (a live value, no song edit) and its commit is ONE
// `set_params` envelope, one undo step; a cancel puts the engine back on the base. Applied values (what a cable is doing)
// are read back from the render engine only for the parameters a cable moves, only while someone listens. Every face,
// AutoFace or custom glass, uses this; it passes `bridgeContract` (pluginbridge.test.ts).
import { forgetMidi, learnMidi, mappingKey, useMidiLearn } from "./midilearn.ts";
import { PresetTag, applyCommands, instrumentRoot, addressKey, nodeAt, snapBeat, type ConnectionTarget, type Command, type ModulePreset, type ModuleSpec, type Sound, type NodeAddress, type Song } from "@creation-studio/synth";
import type { AnalysisFeed, Gesture, ParamBridge, ParamValue, PatternContext, PatternView, PresetSummary, MenuItem } from "@creation-studio/plugin-ui";
import { appliedValue, holdParam, positionBeat, liveParam, pressNote, releaseNote, setTouched, useAudio, watchVoice, watchSpectrum, watchInsertSpectrum, watchMasterSpectrum } from "./audio.ts";
import { copyPadCommand, setPadCommand, type PadSample } from "./drumkit.ts";
import { collOf, defaultPattern, freshIds, midiPattern, midiPatterns, SHORT_SHARE, TICK } from "./roll.ts";
import { headNode, type ParamTarget } from "./params.ts";
import { loadSoundCommands, soundFromChannel } from "./sounds.ts";
import { addCable, sameTarget, sourceName, targetCatalog, removeCable, conv } from "./bay.ts";
import { addModulatorCommands, modulatorsOf } from "./mods.ts";
import { macrosOf, macroSource } from "./macros.ts";
import { placedOf } from "./playlist.ts";
import { usePlaylist } from "./playlistui.ts";
import { resolve, specOf } from "@creation-studio/synth";
import { synthStore, type SynthStore } from "./store.ts";
import { automationCommands, rideCommands, automationActive, automationOn, parameterTarget, type Take } from "./automation.ts";
import { parseLfoShape, parseTableRef, setLfoShapeCommand, setTableCommand } from "./wavetable.ts";
import { tableReference, tableModulation } from "@creation-studio/plugin-ui";
import { wavetableData } from "@creation-studio/synth";
import { pluginTables } from "./pluginTables.ts";
import { isMarked, toggleMark } from "./wire.ts";
import { oracleEditCommands, oracleSession, type OracleSession } from "./oracle.ts";

/** What the bridge needs from the engine; the default is the page's audio session. */
export type BridgeEngine = {
  live(target: ParamTarget, value: number): void;
  touch(active: boolean): void;
  hold?(key: string, param: string, active: boolean): void;
  playing?(): boolean;
  beat?(): number;
  applied(key: string, param: string): Promise<number | undefined>;
  ready(): boolean;
  /** On-demand voice state; absent in hosts without voice readback. */
  voice?(key: string): VoiceFeed | undefined;
  /** The analysis feed of an engine unit (T22); absent in tests that don't need it. */
  spectrum?(key: string): { read(): Float32Array | undefined; stop(): void } | undefined;
  masterSpectrum?(): AnalysisFeed | undefined;
  tap?(key: string, side: "pre" | "post"): AnalysisFeed | undefined;
  /** Hear a note of a channel's instrument (audition); absent in tests that don't need it. */
  noteOn?(channel: string, note: number, velocity: number, accent: boolean): void;
  noteOff?(channel: string, note: number): void;
};

export const studioEngine: BridgeEngine = {
  live: liveParam,
  hold: holdParam,
  playing: () => useAudio.getState().playing,
  beat: positionBeat,
  touch: setTouched,
  applied: appliedValue,
  ready: () => useAudio.getState().status === "ready",
  spectrum: watchSpectrum,
  masterSpectrum: watchMasterSpectrum,
  tap: watchInsertSpectrum,
  voice: watchVoice,
  // A face key strip reports the same note journey as the controller; its input says where the note came from.
  noteOn: (channel, note, velocity, accent) => { void pressNote(channel, note, velocity, accent, noteInput(`face key strip: note ${note}, velocity ${velocity}`)); },
  noteOff: releaseNote,
};

/** The pattern a channel's face shows: the first MIDI pattern the playlist plays that has notes for it, else any with notes, else the page's default pattern (so a first note can be added). */
export function patternOfChannel(song: Song, channelId: string): string | undefined {
  const has = (id: string | undefined) => (midiPattern(song, id)?.notes[channelId]?.length ?? 0) > 0;
  for (const lane of song.lanes) for (const b of lane.blocks) if (has(b.pattern)) return b.pattern;
  return midiPatterns(song).find((p) => has(p.id))?.id ?? defaultPattern(song);
}

const STEP = 0.25;
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const obj = (v: unknown): Record<string, unknown> | undefined => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : undefined);

export type StudioBridgeDeps = {
  source?: "ui" | "agent";
  store?: SynthStore;
  fetch?: typeof fetch;
  reloadPresets?: () => Promise<{ presets: ModulePreset[]; sounds: Sound[] }>;
  engine?: BridgeEngine;
  /** The module's factory and user presets (lane P fills these; empty until then). */
  presets?: () => readonly ModulePreset[];
  /** An instrument's Sounds (its presets): applied with `apply_sound` on the address's channel, one undo step. */
  sounds?: () => readonly Sound[];
  /** The face's scale step. */
  scale?: number;
  /** The Oracle's engine and server seam (defaults to `oracleSession`, which accepts nothing until the engine lane installs one). */
  oracle?: OracleSession;
  /** How often cabled values are read back while subscribed (ms). */
  pollMs?: number;
};

/** The engine's view of a node: its live-parameter target and its unit key, or undefined when the engine cannot reach it. */
export function engineTargetOf(song: Song, a: NodeAddress, param: string): { target: ParamTarget; key: string } | undefined {
  if (a.canvas !== undefined) {
    const owner = a.owner.kind === "master" ? "master" : a.owner.id;
    const resolved = canvasTarget(owner, `${a.canvas}:${a.node}`, param, song);
    return { target: { kind: "insert", owner, node: resolved.key.slice(owner.length + 1), param: resolved.param }, key: resolved.key };
  }
  if (a.patch === "instrument") {
    const owner = a.owner;
    if (owner.kind !== "channel") return undefined;
    const channel = song.channels.find((c) => c.id === owner.id);
    const mod = modulatorsOf(song).find((m) => m.channel === owner.id && m.node === a.node);
    if (mod) return { target: { kind: "insert", owner: owner.id, node: a.node, param }, key: `${owner.id}/${a.node}` };
    // Other instrument-patch effects remain song-only here.
    if (channel === undefined || headNode(channel)?.id !== a.node) return undefined;
    return { target: { kind: "instrument", channel: channel.id, param }, key: `${channel.id}/${a.node}` };
  }
  const owner = a.owner.kind === "master" ? "master" : a.owner.id;
  return { target: { kind: "insert", owner, node: a.node, param }, key: `${owner}/${a.node}` };
}

/** The cables (song.connections) that move one parameter of this node. */
function cablesOn(song: Song, a: NodeAddress, param: string): number {
  const canvasMappings = a.canvas === undefined ? 0 : ((nodeAt(song, { owner: a.owner, patch: a.patch, node: a.canvas })?.state.data.macros ?? []) as { targets: { node: string; param: string }[] }[]).flatMap((m) => m.targets).filter((t) => t.node === a.node && t.param === param).length;
  return canvasMappings + song.connections.filter((c) => {
    const t = c.target;
    if ((t.kind !== "instrument" && t.kind !== "insert") || t.param !== param) return false;
    if (t.kind === "instrument") return a.patch === "instrument" && a.owner.kind === "channel" && a.owner.id === t.channel && song.channels.some((x) => x.id === t.channel && headNode(x)?.id === a.node);
    // A cable to an inner canvas node is stored with its flattened id (`cc1:x`).
    if (t.kind === "insert" && a.canvas !== undefined) return t.node === `${a.canvas}:${a.node}` && t.owner === (a.owner.kind === "master" ? "master" : a.owner.id);
    if (t.kind === "insert") return (a.patch === "inserts" || modulatorsOf(song).some((m) => m.address.patch === a.patch && m.node === a.node && m.channel === (a.owner.kind === "master" ? "master" : a.owner.id))) && t.node === a.node && t.owner === (a.owner.kind === "master" ? "master" : a.owner.id);
    return false;
  }).length;
}


export { parameterTarget } from "./automation.ts";

function controllerOf(song: Song, address: NodeAddress, param: string) {
  const key = targetKey({ kind: "param", ...address, param });
  const local = song.midi.links.find((l) => targetKey(l.target) === key);
  if (local) { const c = song.midi.controls.find((c) => c.id === local.control); if (c) return { controller: c.cc }; }
  const setup = useMidiSetup.getState();
  const global = setup.setup.links.find((l) => targetKey(l.target) === key);
  if (global) { const c = setup.setup.controls.find((c) => c.id === global.control); if (c) return { controller: c.cc }; }
  return setup.ready ? undefined : useMidiLearn.getState().mappings.find((m) => mappingKey(m.address, m.param) === mappingKey(address, param));
}

/** Pure menu model; execution rebuilds this against the current song, then submits its whole command list once. */
export function parameterMenu(song: Song, address: NodeAddress, spec: ModuleSpec, param: string, selected: readonly string[] = []) {
  const target = parameterTarget(song, address, spec, param);
  const p = spec.params.find((p) => p.name === param);
  const ownerId = address.owner.kind === "channel" ? address.owner.id : undefined;
  const channel = song.channels.find((c) => c.id === ownerId);
  const home = channel?.instrument ? channel.id : undefined;
  const canLearn = p?.caps.editable && !p.caps.readOnly && !p.caps.hostOwned && !p.caps.noteDriven;
  const mapped = controllerOf(song, address, param);
  const items: MenuItem[] = canLearn ? [{ id: "midi:learn", label: "Link to controller…", group: "MIDI" }, { id: "midi:modulate", label: "Modulate with controller…", group: "MIDI", disabled: !p?.caps.cablable }, ...(mapped ? [{ id: "midi:forget", label: `Forget MIDI (CC ${mapped.controller})`, group: "MIDI" }] : [])] : [];
  type Plan = Command[] | { problem: string } | undefined;
  const plans = new Map<string, () => Plan>();
  if (!target || !p) return { items: [...items, { id: "unavailable", label: "This parameter cannot take cables", disabled: true }], commands: (_id: string): Command[] | undefined => undefined, plan: (_id: string): Plan => undefined };
  const entry = targetCatalog(song, home).find((e) => sameTarget(e.target, target)) ?? { target, param: { name: param, address: param, type: "slider" as const, min: p.min, max: p.max, default: p.default, step: p.step, unit: p.unit, curve: p.curve === "log" ? "log" as const : "lin" as const } };
  const add = (item: MenuItem, plan: () => Plan) => { items.push(item); plans.set(item.id, plan); };
  items.push({ id: "mark", label: isMarked(song, target) ? "Unmark" : "Mark for connection" });
  const modOwner = address.owner.kind === "master" ? "master" : address.owner.id;
  {
    for (const kind of ["lfo", "random"] as const) add({ id: `new:${kind}`, label: `New ${kind === "lfo" ? "LFO" : "Random"}`, group: "Modulate with…" }, () => {
      const commands = addModulatorCommands(song, modOwner, kind, address.patch);
      if (!commands) return undefined;
      const next = applyCommands(song, commands).song;
      const before = new Set(modulatorsOf(song).map((m) => `${m.channel}/${m.node}`));
      const mod = modulatorsOf(next).find((m) => m.channel === modOwner && !before.has(`${m.channel}/${m.node}`));
      const cable = mod && addCable(next, mod.source, entry);
      return cable?.commands ? [...commands, ...cable.commands] : cable?.problem ? { problem: cable.problem } : undefined;
    });
    for (const mod of modulatorsOf(song).filter((m) => m.channel === modOwner)) add({ id: `mod:${mod.node}`, label: mod.name, group: "Modulate with…" }, () => { const cable = addCable(song, mod.source, entry); return cable.commands ?? { problem: cable.problem! }; });
    if (home) for (const [i, macro] of macrosOf(song, home).entries()) add({ id: `macro:${macro.id}`, label: `${i + 1}: ${macro.name}`, group: "Connect to macro" }, () => { const cable = addCable(song, macroSource(home, macro.id), entry); return cable.commands ?? { problem: cable.problem! }; });
    if (!home) items.push({ id: "no-macros", group: "Connect to macro", label: "No instrument macros on this owner", disabled: true, hint: "Drag a channel macro here instead." });
  }
  items.push({ id: "record-automation", label: "Record automation" });
  add({ id: "automate", label: "Automate" }, () => {
    const blocks = placedOf(song).filter((b) => selected.includes(b.block.id));
    const start = blocks.length ? Math.min(...blocks.map((b) => b.block.start)) : song.loop.start;
    const end = blocks.length ? Math.max(...blocks.map((b) => b.block.start + b.block.length)) : song.loop.end;
    const length = Math.min(1024, Math.max(0.25, end - start));
    return automationCommands(song, address, spec, param, { start, lengthBeats: length });
  });
  for (const cable of song.connections.filter((c) => sameTarget(c.target, target))) add({ id: `remove:${cable.id}`, label: sourceName(song, cable.source), group: "Remove cables" }, () => [removeCable(cable.id)]);
  return { items, plan: (id: string) => plans.get(id)?.(), commands: (id: string) => { const plan = plans.get(id)?.(); return Array.isArray(plan) ? plan : undefined; } };
}
/** The studio reports every A/B refusal; legacy host bridges may still return void. */
export type StudioParamBridge = Omit<ParamBridge, "presets" | "begin" | "menu"> & {
  begin(params: readonly string[], source?: "ui" | "agent"): Gesture;
  menu: Omit<NonNullable<ParamBridge["menu"]>, "run"> & {
    run(param: string, id: string, source?: "ui" | "agent"): ReturnType<NonNullable<ParamBridge["menu"]>["run"]>;
  };
  presets: Omit<ParamBridge["presets"], "ab"> & {
    ab(op: Parameters<ParamBridge["presets"]["ab"]>[0]): boolean;
  };
};

/** A ParamBridge bound to one node of the open song. */
export function studioBridge(address: NodeAddress, spec: ModuleSpec, deps: StudioBridgeDeps = {}) {
  const store = deps.store ?? synthStore;
  const engine = deps.engine ?? studioEngine;
  const feeds = new Set<AnalysisFeed>();
  let disposed = false;
  const ownFeed = (feed: AnalysisFeed | undefined): AnalysisFeed | undefined => {
    if (!feed) return undefined;
    const owned: AnalysisFeed = { get closed() { return !feeds.has(owned) || feed.closed === true; }, read: () => feeds.has(owned) ? feed.read() : undefined, stop: () => { if (feeds.delete(owned)) feed.stop(); } };
    feeds.add(owned);
    return owned;
  };
  const key = addressKey(address);
  const specs = new Map(spec.params.map((p) => [p.name, p]));
  const armed = new Set<string>();
  const gesture = new Map<string, number>();
  const applied = new Map<string, number>();
  const listeners = new Set<(changed: readonly string[]) => void>();
  const openGestures = new Set<Gesture>();
  const slots: { a?: Record<string, number>; b?: Record<string, number> } = {};

  const known = (p: string) => { const s = specs.get(p); if (!s) throw new Error(`${spec.name} has no parameter ${p}.`); return s; };
  const writable = (p: string) => { const s = specs.get(p); return s !== undefined && s.caps.editable && !s.caps.readOnly && !s.caps.hostOwned && !s.caps.noteDriven; };
  const node = () => nodeAt(store.getState().song, address);
  const tableView = spec.id === "wavetable" ? pluginTables((osc) => {
    const state = node()?.state;
    if (!state) return undefined;
    const data = wavetableData(state);
    return osc === 1 ? data.osc1Table : data.osc2Table;
  }, deps.fetch) : undefined;
  const baseOf = (p: string) => {
    const current = node(), saved = current?.state.params[p];
    if (saved !== undefined) return saved;
    if (spec.id === "psyfx" && ["seq_steps", "seq_rate", "seq_swing"].includes(p)) {
      const seq = parsePsyfxSeq(current?.state.data?.seq);
      return ({ seq_steps: seq.steps, seq_rate: SEQ_RATES.indexOf(seq.rate), seq_swing: seq.swing } as Record<string, number>)[p]!;
    }
    return known(p).default;
  };
  const nativeCablesOn = (p: string) => tableModulation(spec, p, (n) => gesture.get(n) ?? baseOf(n))?.cables ?? 0;
  const emit = (changed: readonly string[]) => { const names = spec.id === "wavetable" && changed.some((p) => /^mod(?:[1-9]|1[0-6])_/.test(p)) ? spec.params.map((p) => p.name) : changed; if (names.length) for (const f of [...listeners]) f(names); };
  let canvasTap = node()?.state.params.tap ?? 0;
  const live = (p: string, v: number) => {
    if (spec.id === "chaincanvas" && p === "tap") {
      canvasTap = v;
      const owner = address.owner.kind === "master" ? "master" : address.owner.id;
      const t = canvasTarget(owner, address.node, `tap:${v}`, store.getState().song);
      if (t.key.endsWith("/tap")) engine.live({ kind: "insert", owner, node: t.key.slice(owner.length + 1, -4), param: "tap" }, Number(t.param));
      return;
    } const t = engineTargetOf(store.getState().song, address, p); if (t) engine.live(t.target, v); };
  const values = () => Object.fromEntries(spec.params.filter((p) => writable(p.name)).map((p) => [p.name, baseOf(p.name)]));

  /** One undo step: a `set_params` envelope. False when the store refuses it (the node is gone, or the value is out of range). */
  const write = (params: Record<string, number>, label: string): boolean => {
    if (!node()) return false;
    if (Object.keys(params).length === 0) return true;
    return store.getState().edit(label, [{ op: "set_params", address, params }], deps.source ?? "ui");
  };

  let loaded: { presets: readonly ModulePreset[]; sounds: readonly Sound[] } | undefined;
  const modulePresets = () => loaded?.presets ?? deps.presets?.() ?? [];
  const sounds = () => loaded?.sounds ?? deps.sounds?.() ?? [];
  const request = async (url: string, method: string, payload?: unknown) => {
    let response: Response;
    try { response = await (deps.fetch ?? fetch)(url, { method, ...(payload === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }) }); }
    catch { throw new Error("Could not reach the preset library. Try again."); }
    if (!response.ok) throw new Error(response.status === 403 ? "Factory presets cannot be changed. Save your own copy." : response.status === 404 ? "This preset is no longer in the library." : "Could not update the preset library. Try again.");
    return await response.json() as { preset?: ModulePreset; sound?: Sound };
  };
  const refresh = async (next: { presets: ModulePreset[]; sounds: Sound[] }) => {
    loaded = next;
    if (deps.reloadPresets) loaded = await deps.reloadPresets();
  };
  const checkedName = (name: string) => { const n = name.trim(); if (!n || n.length > 60) throw new Error("Give the preset a name of 1 to 60 characters."); return n; };
  const own = (id: string) => bridge.presets.list().find((p) => p.id === id && p.origin === "user");
  const pathFor = (id: string) => id.startsWith("sound:") ? `/api/sounds/${encodeURIComponent(id.slice(6))}` : `/api/module-presets/${encodeURIComponent(spec.id)}/${encodeURIComponent(id)}`;

  const channelId = address.patch === "instrument" && address.owner.kind === "channel" ? address.owner.id : undefined;
  const patternView = (): PatternView | undefined => {
    if (channelId === undefined) return undefined;
    const song = store.getState().song;
    const p = midiPattern(song, patternOfChannel(song, channelId));
    if (p === undefined) return undefined;
    return { id: p.id, name: p.name, lengthBeats: p.lengthBeats, steps: Math.round(p.lengthBeats / STEP), notes: (p.notes[channelId] ?? []).map((n) => ({ id: n.id, pitch: n.pitch, start: n.start, duration: n.duration, velocity: n.velocity, slide: n.slide ?? false, accent: n.accent ?? false })) };
  };
  const patternListeners = new Set<() => void>();
  const offPatterns = channelId === undefined ? () => undefined : store.subscribe((s, prev) => {
    if (s.song === prev.song || (s.song.patterns === prev.song.patterns && s.song.lanes === prev.song.lanes && nodeAt(s.song, address) === nodeAt(prev.song, address))) return;
    for (const f of [...patternListeners]) f();
  });

  /** One undo step of note edits on this channel's pattern. */
  const editNotes = (label: string, build: (pattern: string, channel: string, notes: readonly { id: string; pitch: number; start: number }[]) => Command[] | undefined): boolean => {
    if (channelId === undefined) return false;
    const song = store.getState().song;
    const pid = patternOfChannel(song, channelId);
    const p = midiPattern(song, pid);
    if (pid === undefined || p === undefined) return false;
    const commands = build(pid, channelId, p.notes[channelId] ?? []);
    return commands !== undefined && commands.length > 0 && store.getState().edit(label, commands);
  };
  const noteAction = (name: string, payload: unknown): boolean => {
    const a = obj(payload);
    if (a === undefined) return false;
    if (name === "note-toggle") {
      const { step, pitch } = a;
      if (!isInt(pitch, 0, 127) || !isInt(step, 0, 4095)) return false;
      return editNotes(`${spec.name} step ${step + 1}`, (pid, ch, notes) => {
        const p = midiPattern(store.getState().song, pid)!;
        if (step >= Math.round(p.lengthBeats / STEP)) return undefined;
        const start = snapBeat(step * STEP);
        const hit = notes.filter((n) => n.pitch === pitch && Math.abs(n.start - start) < TICK / 2);
        if (hit.length > 0) return hit.map((n) => ({ op: "remove" as const, coll: collOf({ pattern: pid, channel: ch }), id: n.id }));
        const [id] = freshIds(notes.map((n) => n.id), 1);
        return [{ op: "add" as const, coll: collOf({ pattern: pid, channel: ch }), item: { id: id!, pitch, start, duration: snapBeat(STEP * SHORT_SHARE), velocity: 0.8, slide: false, accent: false } }];
      });
    }
    const { id } = a;
    if (typeof id !== "string") return false;
    const patch = name === "note-accent" && typeof a.on === "boolean" ? { accent: a.on } : name === "note-slide" && typeof a.on === "boolean" ? { slide: a.on } : name === "note-pitch" && isInt(a.pitch, 0, 127) ? { pitch: a.pitch } : undefined;
    if (patch === undefined) return false;
    return editNotes(`${spec.name} ${name.slice(5)}`, (pid, ch, notes) => (notes.some((n) => n.id === id) ? [{ op: "update_notes", pattern: pid, channel: ch, notes: [{ id, ...patch }] }] : undefined));
  };

  const padAction = (name: string, payload: unknown): boolean => {
    const a = obj(payload);
    if (a === undefined || channelId === undefined || spec.id !== "drumkit") return false;
    const song = store.getState().song;
    let cmd;
    if (name === "pad-sample") {
      const asset = typeof a.asset === "string" ? { id: a.asset } : obj(a.asset);
      if (!isInt(a.pad, 1, 8) || asset === undefined || typeof asset.id !== "string" || asset.id === "") return false;
      const sample: PadSample = { asset: asset as PadSample["asset"], ...(typeof a.name === "string" ? { name: a.name.slice(0, 40) } : {}) };
      cmd = setPadCommand(song, channelId, a.pad, sample);
    } else if (name === "pad-clear") {
      if (!isInt(a.pad, 1, 8)) return false;
      cmd = setPadCommand(song, channelId, a.pad, null);
    } else {
      if (!isInt(a.from, 1, 8) || !isInt(a.to, 1, 8)) return false;
      cmd = copyPadCommand(song, channelId, a.from, a.to);
    }
    return cmd !== undefined && store.getState().edit(`${spec.name} ${name}`, [cmd]);
  };

  /** `table` { osc: 1 | 2, ref: "factory:<id>" | "asset:<id>" | { kind, id } }: choose the table an oscillator plays, one undo step. */
  const tableAction = (payload: unknown): boolean => {
    const a = obj(payload);
    if (a === undefined || channelId === undefined || spec.id !== "wavetable") return false;
    const ref = parseTableRef(typeof a.ref === "string" ? tableReference(a.ref) : a.ref);
    if ((a.osc !== 1 && a.osc !== 2) || ref === undefined) return false;
    const cmd = setTableCommand(store.getState().song, channelId, a.osc, ref);
    return cmd !== undefined && store.getState().edit(`${spec.name} oscillator ${a.osc} table`, [cmd]);
  };

  /**
   * The Oracle's eight actions. `oracle-view`, `oracle-quantize` and `oracle-keys` edit the song (one undo step each; keys also tells the session);
   * the rest ask the session (engine or server), and a refusal is `false`. Only on an Oracle's own instrument node.
   */
  const oracleAction = (name: string, payload: unknown): boolean | Promise<boolean> => {
    const a = obj(payload), ses = deps.oracle ?? oracleSession;
    if (spec.id !== "oracle" || channelId === undefined) return false;
    const edit = (n: "oracle-view" | "oracle-quantize" | "oracle-keys") => {
      const plan = oracleEditCommands(store.getState().song, channelId, n, payload);
      if (!plan) return false;
      return plan.commands.length === 0 || store.getState().edit(plan.label, plan.commands, deps.source ?? "ui");
    };
    switch (name) {
      case "oracle-view": return edit("oracle-view");
      case "oracle-quantize": return edit("oracle-quantize");
      case "oracle-keys": {
        if (!edit("oracle-keys")) return false;
        const cell = (a as { cell: string | null }).cell;
        // The song is already changed; the session starts or stops the phrase player and may refuse without undoing the edit.
        void Promise.resolve(ses.keys(channelId, cell)).catch(() => false);
        return true;
      }
      case "oracle-reroll": return a !== undefined && typeof a.cell === "string" ? ses.reroll(channelId, a.cell) : false;
      case "oracle-launch": return a !== undefined && typeof a.cell === "string" ? ses.launch(channelId, a.cell) : false;
      case "oracle-stop": return a !== undefined && typeof a.row === "string" ? ses.stop(channelId, a.row) : false;
      case "oracle-scene": return a !== undefined && isInt(a.col, 0, 15) ? ses.scene(channelId, a.col, typeof a.scene === "string" ? a.scene : undefined) : false;
      case "oracle-arm": return a !== undefined && typeof a.armed === "boolean" ? ses.arm(channelId, a.armed) : false;
      case "oracle-warm-up": return ses.warmUp(channelId);
      default: return false;
    }
  };

  /** `lfo-shape` { lfo: 1..4, shape: { points } }: draw an LFO's one-cycle shape into the node data, one undo step (W2; the
   *  coordinator's bridge route, beside `table`). */
  const lfoShapeAction = (payload: unknown): boolean => {
    const a = obj(payload);
    if (a === undefined || channelId === undefined || spec.id !== "wavetable") return false;
    const shape = parseLfoShape(a.shape);
    if ((a.lfo !== 1 && a.lfo !== 2 && a.lfo !== 3 && a.lfo !== 4) || shape === undefined) return false;
    const cmd = setLfoShapeCommand(store.getState().song, channelId, a.lfo, shape);
    return cmd !== undefined && store.getState().edit(`${spec.name} LFO ${a.lfo} shape`, [cmd]);
  };

  /** `seq` takes the complete pattern. Existing channel update + set_params,
   * one envelope/undo step; there is no node-data command in this command set.
   */
  const seqAction = (payload: unknown): boolean => {
    if (channelId === undefined || spec.id !== "psyfx" || !node()) return false;
    const parsed = PsyfxSeq.safeParse(payload);
    if (!parsed.success) return false;
    const song = store.getState().song;
    const channel = song.channels.find((c) => c.id === channelId);
    if (!channel?.instrument) return false;
    const instrument = structuredClone(channel.instrument);
    const current = instrument.nodes.find((n) => n.id === address.node);
    if (!current) return false;
    const seq = parsed.data;
    current.state.data = { ...current.state.data, seq };
    return store.getState().edit(`${spec.name} sequencer`, [
      { op: "update", coll: "channels", id: channelId, patch: { instrument } },
      { op: "set_params", address, params: { seq_steps: seq.steps, seq_rate: SEQ_RATES.indexOf(seq.rate), seq_swing: seq.swing } },
    ]);
  };

  // Song changes (this bridge's commits, undo, an agent, a preset) reach subscribers as the parameters whose base moved.
  let last = node()?.state.params;
  const offSong = store.subscribe((s, prev) => {
    if (s.song === prev.song) return;
    if (nodeAt(s.song, address)?.state.data !== nodeAt(prev.song, address)?.state.data) tableView?.changed();
    const now = nodeAt(s.song, address)?.state.params;
    if (now === last && s.song.connections === prev.song.connections) return;
    for (const p of spec.params) if (!p.caps.readOnly && !(spec.id === "procomp" && p.name === "key_on") && cablesOn(s.song, address, p.name) === 0 && nativeCablesOn(p.name) === 0) applied.delete(p.name);
    const before = last ?? {};
    last = now;
    emit(spec.params.map((p) => p.name).filter((p) => s.song.connections !== prev.song.connections || (now?.[p] ?? undefined) !== (before[p] ?? undefined)));
  });

  // Read-back of cabled parameters and DSP meters, only while a face is subscribed.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let polling = false;
  const playback = new Map<string, boolean>();
  const poll = async () => {
    if (!polling) return;
    const song = store.getState().song;
    const changed: string[] = [];
    for (const p of spec.params) {
      const active = !!engine.playing?.() && automationActive(song, parameterTarget(song, address, spec, p.name), engine.beat?.() ?? 0);
      if (active !== (playback.get(p.name) ?? false)) { playback.set(p.name, active); changed.push(p.name); }
    }
    if (engine.ready()) {
      await Promise.all(spec.params.filter((p) => p.caps.readOnly || (spec.id === "procomp" && p.name === "key_on") || cablesOn(song, address, p.name) > 0 || nativeCablesOn(p.name) > 0).map(async (p) => {
        const t = engineTargetOf(song, address, p.name);
        const v = t ? await engine.applied(t.key, t.target.param) : undefined;
        const had = applied.get(p.name);
        if (v === undefined || !Number.isFinite(v)) { if (had !== undefined) { applied.delete(p.name); changed.push(p.name); } return; }
        if (had !== v) { applied.set(p.name, v); changed.push(p.name); }
      }));
    } else {
      for (const p of spec.params.filter((p) => p.caps.readOnly || (spec.id === "procomp" && p.name === "key_on"))) {
        if (applied.delete(p.name)) changed.push(p.name);
      }
    }
    emit(changed);
    if (polling) timer = setTimeout(() => void poll(), deps.pollMs ?? 100);
  };

  const voices = voiceSubscription(() => {
    const t = engineTargetOf(store.getState().song, address, "");
    return engine.ready() && t ? engine.voice?.(t.key) : undefined;
  });
  const offVoiceSong = store.subscribe((s, prev) => {
    if (engineTargetOf(s.song, address, "")?.key !== engineTargetOf(prev.song, address, "")?.key) voices.reset();
  });
  const offVoiceAudio = useAudio.subscribe((s, prev) => { if (s.status !== prev.status) voices.reset(); });
  const offTransport = useAudio.subscribe((s, prev) => { if (s.playing !== prev.playing) emit(spec.params.map((p) => p.name)); });

  const audition = channelId !== undefined && engine.noteOn !== undefined && engine.noteOff !== undefined
    ? { noteOn: (note: number, velocity = 100, accent = false) => engine.noteOn!(channelId, note, velocity, accent), noteOff: (note: number) => engine.noteOff!(channelId, note) }
    : undefined;
  const context: PatternContext | undefined = channelId === undefined ? undefined : {
    pattern: patternView,
    tempo: () => bpmAt(store.getState().song.tempo, engine.beat?.() ?? 0),
    ...(spec.id === "psyfx" ? { seq: () => {
      const current = node();
      const pattern = seqWithParams(parsePsyfxSeq(current?.state.data?.seq), current?.state.params ?? {});
      // A frozen detached view: a face cannot mutate the song through context.
      for (const lane of Object.values(pattern.lanes)) Object.freeze(lane);
      Object.freeze(pattern.lanes);
      return Object.freeze(pattern);
    } } : {}),
    subscribe(fn) { patternListeners.add(fn); return () => { patternListeners.delete(fn); }; },
  };

  const bridge: StudioParamBridge = {
    address: key,
    menu: {
      items: (p) => parameterMenu(store.getState().song, address, spec, p).items.map((item) => item.id === "record-automation" && armed.has(p) ? { ...item, label: "Stop recording automation" } : item),
      async run(p, id, source = deps.source ?? "ui") {
        if (id === "record-automation") {
          if (!parameterTarget(store.getState().song, address, spec, p) || !writable(p)) return false;
          if (armed.has(p)) armed.delete(p); else armed.add(p);
          emit([p]); return true;
        }
        if (id === "mark") {
          const song = store.getState().song, target = parameterTarget(song, address, spec, p);
          return target !== undefined && toggleMark(song, target);
        }
        if (id === "midi:learn" || id === "midi:modulate" || id === "midi:forget") {
          if (!writable(p)) return false;
          if (id === "midi:forget") forgetMidi(address, p); else learnMidi(address, p, id === "midi:modulate" ? "modulate" : "move");
          return true;
        }
        const plan = parameterMenu(store.getState().song, address, spec, p, usePlaylist.getState().selected).plan(id);
        if (!plan) return false;
        if (!Array.isArray(plan)) {
          cableJourney(id, parameterTarget(store.getState().song, address, spec, p) ?? `${key}:${p}`, false, plan.problem);
          return plan;
        }
        return store.getState().edit(`${spec.name} ${p} ${id}`, plan, source);
      },
    },
    spec,
    get(p): ParamValue {
      known(p);
      const song = store.getState().song;
      const cables = cablesOn(song, address, p);
      const a = applied.get(p);
      const target = parameterTarget(song, address, spec, p);
      const rows = song.connections.filter((c) => c.on && target && sameTarget(c.target, target));
      const converter = rows[0] && specOf(known(p));
      const sweep = (high: boolean) => resolve(converter!, baseOf(p), rows.map((c) => ({ c: conv(c), source: Number(high !== ((c.max < c.min) !== c.invert)) })));
      const externalRange: [number, number] | undefined = converter ? [sweep(false), sweep(true)] : undefined;
      const internal = tableModulation(spec, p, (n) => gesture.get(n) ?? baseOf(n), externalRange);
      const range: [number, number] | undefined = internal?.range ?? externalRange;
      const total = cables + (internal?.cables ?? 0);
      const preview = gesture.get(p) ?? useMidiLearn.getState().previews[mappingKey(address, p)];
      const midi = controllerOf(song, address, p);
      return {
        base: baseOf(p),
        automation: { armed: armed.has(p), playing: !!engine.playing?.() && automationActive(song, target, engine.beat?.() ?? 0) },
        ...(preview === undefined ? {} : { gesture: preview }),
        ...(midi ? { midiCC: midi.controller } : {}),
        ...(a === undefined ? {} : { applied: a }),
        available: node() !== undefined,
        voicePolicy: address.patch === "instrument" ? "voice0" : "unit",
        ...(total > 0 ? { modulation: { cables: total, ...(range ? { range } : {}) } } : {}),
      };
    },
    begin(params, source = deps.source ?? "ui") {
      for (const p of params) known(p);
      const touched = params.find(writable);
      if (touched && source === "ui") touchTarget({ kind: "param", ...address, param: touched }, `${spec.name} ${known(touched).label ?? touched}`);
      let open = true;
      const journey = director.begin("gesture", `${spec.name} ${params.join(", ")}`);
      director.stage(journey, "begin", true, key);
      const endpoints = new Map<string, { first: number; last: number }>();
      const reportSet = () => director.stage(journey, "set", null, [...endpoints].map(([p, v]) => `${p}: ${v.first} → ${v.last}`).join(", ") || "No value moved");
      engine.touch(true);
      const takes = new Map<string, Take>();
      const holds = new Set<string>();
      let lastSample = -Infinity;
      const sample = () => {
        if (!open || !engine.playing?.()) return;
        if (performance.now() - lastSample < 10) return;
        lastSample = performance.now();
        const song = store.getState().song;
        for (const p of params.filter(writable)) {
          const target = parameterTarget(song, address, spec, p);
          if (!armed.has(p) && !automationOn(song, target)) continue;
          let take = takes.get(p);
          if (!take) { take = { samples: [], wrapped: false }; takes.set(p, take); }
          const beat = engine.beat?.() ?? 0;
          const value = gesture.get(p) ?? applied.get(p) ?? baseOf(p);
          const last = take.samples.at(-1);
          if (last && song.loop.enabled && beat < last.beat - 1e-6) take.wrapped = true;
          take.samples.push({ beat, value });
          if (!holds.has(p)) { const t = engineTargetOf(song, address, p); if (t) { live(p, value); engine.hold?.(t.key, t.target.param, true); } holds.add(p); }
        }
      };
      sample();
      const sampling = setInterval(sample, 10);
      const offAudio = useAudio.subscribe((s, prev) => { if (prev.playing && !s.playing) void handle.commit(); });
      const close = () => { if (open) {
        open = false; clearInterval(sampling); offAudio();
        for (const p of holds) { const t = engineTargetOf(store.getState().song, address, p); if (t) engine.hold?.(t.key, t.target.param, false); }
        engine.touch(false); openGestures.delete(handle);
      } };
      const handle: Gesture = {
        set(p, v) {
          if (!open || !params.includes(p) || !writable(p)) return;
          const s = specs.get(p)!;
          const value = Math.min(s.max, Math.max(s.min, v));
          const end = endpoints.get(p);
          if (end) end.last = value; else endpoints.set(p, { first: value, last: value });
          gesture.set(p, value);
          live(p, value);
          emit([p]);
        },
        commit() {
          if (!open) return false;
          sample();
          // Capture the final value even for a one-shot wheel/key gesture, without an extra timestamp inside 10 ms.
          for (const [p, take] of takes) {
            const last = take.samples.at(-1);
            if (last) last.value = gesture.get(p) ?? last.value;
          }
          const song = store.getState().song;
          const commands: Command[] = [];
          let next = song;
          let refused = false;
          for (const [p, take] of takes) {
            const plan = rideCommands(next, address, spec, p, take);
            if (plan) { commands.push(...plan); next = applyCommands(next, plan).song; } else refused = true;
          }
          const recorded = new Set(takes.keys());
          close();
          const moved = Object.fromEntries(params.filter((p) => gesture.has(p)).map((p) => [p, gesture.get(p)!]));
          for (const p of params) gesture.delete(p);
          const changes = Object.fromEntries(Object.entries(moved).filter(([p, v]) => !recorded.has(p) && baseOf(p) !== v));
          if (Object.keys(changes).length) commands.push({ op: "set_params", address, params: changes });
          // A matrix creation writes eight ports together. Envelope labels are limited to 120 characters.
          const detailedLabel = `${spec.name} ${params.join(", ")} ride`;
          const label = detailedLabel.length <= 120 ? detailedLabel : `${spec.name.slice(0, 100)} settings`;
          const ok = !refused && (commands.length === 0 || store.getState().edit(label, commands, source));
          for (const p of recorded) live(p, baseOf(p));
          if (!ok) for (const p of Object.keys(moved)) live(p, baseOf(p));
          reportSet();
          director.stage(journey, "commit", ok, ok ? `revision ${store.getState().song.revision}${commands.length ? "" : ", unchanged"}` : store.getState().error ?? "Automation destination unavailable");
          const cabled = params.filter((p) => cablesOn(store.getState().song, address, p) > 0 || nativeCablesOn(p) > 0);
          if (ok && cabled.length && engine.ready()) {
            void Promise.all(cabled.map(async (p) => {
              const target = engineTargetOf(store.getState().song, address, p);
              return `${p}: ${target ? await engine.applied(target.key, target.target.param) ?? "unavailable" : "unavailable"}`;
            })).then((values) => { director.stage(journey, "engine", null, values.join(", ")); director.end(journey); }).catch((e: unknown) => { director.stage(journey, "engine", null, String(e)); director.end(journey); });
          } else director.end(journey);
          emit(params);
          return ok;
        },
        cancel() {
          if (!open) return;
          close();
          reportSet(); director.stage(journey, "cancel", null, "Base values restored"); director.end(journey);
          for (const p of params) { const moved = gesture.delete(p); if (moved || holds.has(p)) live(p, baseOf(p)); }
          emit(params);
        },
      };
      openGestures.add(handle);
      return handle;
    },
    set(p, v) { const g = bridge.begin([p]); g.set(p, v); return g.commit(); },
    // Data actions: pattern notes (instruments), Drum Kit pads and a Wavetable's oscillator tables (`table`), each one undo step. `pad-name` and `pad-recipe` stay refused
    // (the Sound recipe flow lives in the phone panel), and so does every unknown name.
    action(name, payload) {
      if (name === "note-toggle" || name === "note-accent" || name === "note-slide" || name === "note-pitch") return noteAction(name, payload);
      if (name === "pad-sample" || name === "pad-copy" || name === "pad-clear") return padAction(name, payload);
      if (name === "table") return tableAction(payload);
      if (name === "lfo-shape") return lfoShapeAction(payload);
      if (name === "seq") return seqAction(payload);
      if (name.startsWith("oracle-")) return oracleAction(name, payload);
      return false;
    },
    subscribe(f) {
      listeners.add(f);
      if (!polling) { polling = true; void poll(); }
      return () => {
        listeners.delete(f);
        if (listeners.size === 0) { polling = false; clearTimeout(timer); }
      };
    },
    presets: {
      list: (): PresetSummary[] => [
        ...modulePresets().filter((p) => p.module.id === spec.id).map((p) => ({ id: p.id, name: p.name, origin: p.origin, tags: [...p.tags] })),
        ...(address.patch === "instrument" ? sounds().filter((x) => x.module.id === spec.id).map((x) => ({ id: `sound:${x.id}`, name: x.name, origin: (x.origin === "user" ? "user" : "factory") as PresetSummary["origin"], tags: [...(x.tags ?? [])] })) : []),
      ],
      apply(id) {
        if (id.startsWith("sound:")) {
          const sound = sounds().find((x) => `sound:${x.id}` === id && x.module.id === spec.id);
          if (!sound || address.patch !== "instrument" || address.owner.kind !== "channel" || !node()) return false;
          const commands = loadSoundCommands(store.getState().song, address.owner.id, sound);
          return commands !== undefined && store.getState().edit(`${spec.name} Sound ${sound.name}`, commands);
        }
        const preset = modulePresets().find((p) => p.id === id && p.module.id === spec.id);
        if (!preset || !node()) return false;
        if (Number(preset.module.version.split(".")[0]) > Number(spec.version.split(".")[0])) return false;
        const commands: Command[] = [{ op: "apply_preset", address, preset }];
        // A factory compressor recipe can request a real Kick channel. Routing remains
        // song data, applied with its settings in one envelope; key_on is never saved.
        if (spec.id === "procomp" && preset.origin === "factory" && preset.data?.keyInstrument === "kick") {
          const song = store.getState().song;
          const kick = song.channels.find((c) => c.kind === "instrument" && headNode(c)?.module.id === "kick" && !(address.owner.kind === "channel" && address.owner.id === c.id));
          if (kick) commands.push({ op: "set_key", address, from: { kind: "channel", id: kick.id }, tap: "pre" });
        }
        return store.getState().edit(`${spec.name} preset ${preset.name}`, commands);
      },
      ...(deps.fetch || deps.reloadPresets ? {
        async save(name: string, tags: string[]) {
          const n = checkedName(name);
          if (tags.length > 12 || tags.some((t) => !PresetTag.safeParse(t).success)) throw new Error("Choose up to 12 preset tags.");
          const current = node();
          if (!current) throw new Error("This module is no longer in the song.");
          const draft = channelId === undefined ? { name: n, tags, module: { ...current.module }, params: { ...current.state.params }, data: structuredClone(current.state.data) } : soundFromChannel(store.getState().song, channelId, { name: n, tags, withEffects: true });
          if (!draft) throw new Error("This instrument is no longer in the song.");
          const body = await request(channelId === undefined ? "/api/module-presets" : "/api/sounds", "POST", draft);
          const saved = channelId === undefined ? body.preset : body.sound;
          if (!saved) throw new Error("The library did not return the saved preset.");
          await refresh({ presets: [...modulePresets(), ...(body.preset ? [body.preset] : [])], sounds: [...sounds(), ...(body.sound ? [body.sound] : [])] });
          return { id: channelId === undefined ? saved.id : `sound:${saved.id}`, name: saved.name, origin: "user" as const, tags: [...(saved.tags ?? [])] };
        },
        async rename(id: string, name: string) {
          const n = checkedName(name);
          if (!own(id)) return false;
          await request(pathFor(id), id.startsWith("sound:") ? "PUT" : "PATCH", { name: n });
          await refresh({ presets: modulePresets().map((p) => p.id === id ? { ...p, name: n } : p), sounds: sounds().map((p) => `sound:${p.id}` === id ? { ...p, name: n } : p) });
          return true;
        },
        async remove(id: string) {
          if (!own(id)) return false;
          await request(pathFor(id), "DELETE");
          await refresh({ presets: modulePresets().filter((p) => p.id !== id), sounds: sounds().filter((p) => `sound:${p.id}` !== id) });
          return true;
        },
      } : {}),
      ab(op) {
        if (!node()) return false;
        if (op === "store-a") slots.a = values();
        else if (op === "store-b") slots.b = values();
        else if (op === "copy-a-to-b") { if (!slots.a) return false; slots.b = { ...slots.a }; }
        else {
          const s = op === "recall-a" ? slots.a : slots.b;
          return s !== undefined && write(Object.fromEntries(Object.entries(s).filter(([p, v]) => baseOf(p) !== v)), `${spec.name} ${op === "recall-a" ? "A" : "B"}`);
        }
        return true;
      },
    },
    capabilities: { audition: audition !== undefined, media: false, analysis: engine.spectrum !== undefined || engine.masterSpectrum !== undefined || engine.tap !== undefined, presets: deps.fetch !== undefined || deps.reloadPresets !== undefined || deps.presets !== undefined || deps.sounds !== undefined },
    // The node's own unit key: an insert's `<owner>/<node>`, an instrument's `<channel>/<node>` (engineTargetOf).
    ...(engine.voice && (spec.id === "wavetable" || spec.id === "psyfx") ? { voice: { subscribe: voices.subscribe } } : {}),
    ...(engine.spectrum || engine.masterSpectrum || engine.tap ? { analysis: {
      watch: (scope?: "master") => {
        if (disposed) return undefined;
        if (scope === "master" && engine.masterSpectrum) return ownFeed(engine.masterSpectrum());
        if (spec.id === "chaincanvas") {
          const owner = address.owner.kind === "master" ? "master" : address.owner.id;
          const t = canvasTarget(owner, address.node, `tap:${canvasTap}`, store.getState().song);
          return ownFeed(engine.tap?.(t.key, t.param === "pre" ? "pre" : "post"));
        }
        const t = engineTargetOf(store.getState().song, address, "");
        return t ? ownFeed(engine.spectrum?.(t.key)) : undefined;
      },
      ...(engine.tap ? { tap: (side: "pre" | "post") => {
        if (disposed) return undefined;
        const t = engineTargetOf(store.getState().song, address, "");
        return t ? ownFeed(engine.tap!(t.key, side)) : undefined;
      } } : {}),
    } } : {}),
    ...(audition ? { audition } : {}),
    ...(context ? { context } : {}),
    ...(tableView ? { table: { ...tableView.table, lfoShape: (lfo: 1 | 2 | 3 | 4) => structuredClone(node()?.state.data?.[`lfo${lfo}Shape`]) } } : {}),
    scale: deps.scale ?? 1,
  };

  const offMidi = useMidiLearn.subscribe(() => emit(spec.params.map((p) => p.name)));
  return {
    bridge,
    /** Same face state and gestures, with agent provenance captured at begin/run. */
    agent: {
      ...bridge,
      begin: (params: readonly string[]) => bridge.begin(params, "agent"),
      set: (param: string, value: number) => { const g = bridge.begin([param], "agent"); g.set(param, value); return g.commit(); },
      menu: { ...bridge.menu, run: (param: string, id: string) => bridge.menu.run(param, id, "agent") },
    } satisfies ParamBridge,
    /** Stop listening to the song and the engine (the face's window closed). */
    // A face closed mid-drag: its open gestures are cancelled, so the engine returns to the song and render-ahead to normal (DK4 review 2).
    dispose() { disposed = true; voices.dispose(); offVoiceSong(); offVoiceAudio(); for (const feed of feeds) feed.stop(); for (const g of [...openGestures]) g.cancel(); offSong(); tableView?.dispose(); offTransport(); offPatterns(); offMidi(); patternListeners.clear(); polling = false; clearTimeout(timer); listeners.clear(); },
    /** For tests and the contract: stand in for a cable's applied value. */
    moveApplied(p: string, v: number | undefined) { if (v === undefined) applied.delete(p); else applied.set(p, v); emit([p]); },
  };
}
