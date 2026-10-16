import { targetAutomationCommands } from "./automation.ts";
import { usePlaylist } from "./playlistui.ts";
import { freezeMenu } from "./freeze.tsx";
import { cableJourney } from "../../debug/reporters.ts";
// What each target's context sheet offers (contextmenus are made here, the sheet itself is controls/ContextSheet.tsx).
// Every builder returns plain items whose `onSelect` issues ONE command through the store it is given (the page's
// store by default), so tests run them against a fresh store and read the song.
import { formatParam } from "./controls/logic.ts";
import type { CtxItem } from "./controls/ContextSheet.tsx";
import { toggleFineMode, useFineMode } from "./controls/fine.ts";
import type { ControlModel } from "./layouts.ts";
import { PAD_COUNT, copyPadCommand, padParam, padsOf, setPadCommand } from "./drumkit.ts";
import { PALETTE, channelCap, colourProblem, deleteTrackProblem, duplicateTrackCommand, setColourCommand } from "./tracks.ts";
import type { ConnectionSource, ConnectionTarget } from "@creation-studio/synth";
import { addCable, cablesOn, connectionsFrom, sameTarget, sourceName } from "./bay.ts";
import type { ModuleParam } from "./modules.ts";
import { macroSource, macrosOf } from "./macros.ts";
import { synthStore, type SynthStore } from "./store.ts";

/** Create a playable shape, placement and cable in one edit, using the same planner as a plugin's Automate. */
export const automationItem = (o?: { target: ConnectionTarget; param: ModuleParam; label: string; base: number; store?: SynthStore }): CtxItem => ({
  id: "automation", label: "Create automation clip",
  disabled: !o, reason: o ? undefined : "Choose a parameter that can be automated",
  onSelect: o ? () => {
    const store = o.store ?? synthStore, song = store.getState().song;
    const selected = new Set(usePlaylist.getState().selected);
    const blocks = song.lanes.flatMap((l) => l.blocks).filter((b) => selected.has(b.id));
    const start = blocks.length ? Math.min(...blocks.map((b) => b.start)) : song.loop.start;
    const end = blocks.length ? Math.max(...blocks.map((b) => b.start + b.length)) : song.loop.end;
    const plan = targetAutomationCommands(song, { target: o.target, param: o.param }, o.label, o.base, { start, lengthBeats: Math.min(1024, Math.max(0.25, end - start)) });
    if (Array.isArray(plan)) store.getState().edit("Create automation clip", plan);
    else store.getState().setNotice(plan?.problem ?? "This parameter cannot be automated here.");
  } : undefined,
});

export const fineItem = (): CtxItem => ({ id: "fine", label: "Fine mode", hint: "Drags move a tenth as far, until you switch it off", pressed: useFineMode.getState().on, onSelect: toggleFineMode });

/**
 * "Connect from…" and "What moves this?" for ANY target of the patch bay (an instrument parameter, an insert's, a strip's volume, pan or send): the cables of
 * the song's table seen from the target's side. `home` is the track whose macros are offered (a target on a bus or the master has none).
 */
export function bayItems(o: { target: ConnectionTarget; param: ModuleParam; label: string; home?: string; scale?: number; format: (v: number) => string; store?: SynthStore }): CtxItem[] {
  const store = o.store ?? synthStore;
  const song = store.getState().song;
  const scale = o.scale ?? 1;
  const items: CtxItem[] = [];
  const macros = o.home === undefined || song.channels.find((c) => c.id === o.home)?.instrument === undefined ? [] : macrosOf(song, o.home);
  // Connect from…: a control on the Macros tab, or one of this track's macros.
  const sources = [
    ...song.surface.controls.flatMap((c): ConnectionSource[] => (c.type === "shape" ? [] : c.type === "xy" ? [{ kind: "control", ref: c.id }, { kind: "control", ref: c.id, axis: "y" }] : [{ kind: "control", ref: c.id }])),
    ...macros.map((m) => macroSource(o.home!, m.id)),
  ];
  const targetOk = o.target.kind !== "instrument" || song.channels.find((c) => c.id === (o.target as { channel: string }).channel)?.instrument !== undefined;
  if (targetOk) {
    items.push({
      id: "macro",
      label: "Connect from…",
      hint: "A control or a macro will drive this parameter over its full range",
      children: sources.map((source): CtxItem => {
        const name = sourceName(song, source);
        const already = connectionsFrom(song, source).some((c) => sameTarget(c.target, o.target));
        return {
          id: source.kind === "macro" ? `macro${macros.findIndex((m) => m.id === source.ref) + 1}` : `control-${source.kind === "control" ? source.ref : ""}${source.kind === "control" && source.axis === "y" ? "-y" : ""}`,
          label: name,
          hint: source.kind === "macro" ? `${connectionsFrom(song, source).length} ${connectionsFrom(song, source).length === 1 ? "cable" : "cables"}` : "On the Macros tab",
          disabled: already,
          reason: already ? `Already driven by ${name}` : undefined,
          onSelect: () => {
            const r = addCable(store.getState().song, source, { target: o.target, param: o.param });
            if (r.commands !== undefined) store.getState().edit(`${o.label} from ${name}`, r.commands);
            else { cableJourney(source, o.target, false, r.problem); store.setState({ error: r.problem }); }
          },
        };
      }),
    });
  }
  // "What moves this?": the cables on the parameter, from every kind of source, as information (keepOpen: nothing runs).
  const conns = cablesOn(song, o.target);
  if (conns.length > 0) {
    items.push({
      id: "moves",
      label: "What moves this?",
      hint: `${conns.length} ${conns.length === 1 ? "cable" : "cables"}`,
      children: conns.map((c, i): CtxItem => ({
        id: `moves${i + 1}`,
        label: c.name,
        hint: `${c.engine ? "engine · " : ""}${c.conn.on ? "" : "off · "}${c.conn.mode === "add" ? `adds, depth ${Math.round(c.conn.depth * 100)} %` : "sets"}${c.conn.invert ? ", inverted" : ""} · ${o.format(c.reach[0] * scale)} to ${o.format(c.reach[1] * scale)}`,
        keepOpen: true,
        onSelect: () => undefined,
      })),
    });
  }
  return items;
}

type KnobMenu = {
  /** The channel whose instrument the parameter belongs to (an instrument target, when `target` is not given). */
  channelId?: string;
  /** Any other target of the bay: an insert's parameter, a strip's volume, pan or send level. */
  target?: ConnectionTarget;
  /** The track whose macros "Connect from…" offers (defaults to `channelId`). */
  home?: string;
  model: ControlModel;
  /** The value shown, in the control's display units. */
  shown: number;
  onChange: (display: number) => void;
  onCommit: (display: number) => void;
  openEntry: () => void;
  store?: SynthStore;
};

/** Reset to default, Fine mode, Type a value, Connect from… (a control or a macro, full range), What moves this?, Create automation clip. */
export function knobMenu(o: KnobMenu): CtxItem[] {
  const def = o.model.spec.default;
  const items: CtxItem[] = [
    {
      id: "reset",
      label: "Reset to default",
      hint: formatParam(def, o.model.spec),
      onSelect: () => {
        if (o.shown === def) return;
        o.onChange(def);
        o.onCommit(def);
      },
    },
    fineItem(),
    { id: "type", label: "Type a value", hint: "Open the number entry", onSelect: o.openEntry },
  ];
  const target: ConnectionTarget | undefined = o.target ?? (o.channelId === undefined ? undefined : { kind: "instrument", channel: o.channelId, param: o.model.param });
  if (target !== undefined) items.push(...bayItems({ target, param: o.model.native, label: o.model.label, home: o.home ?? o.channelId, scale: o.model.scale, format: (v) => formatParam(v, o.model.spec), store: o.store }));
  items.push(automationItem(target ? { target, param: o.model.native, label: o.model.label, base: o.shown / o.model.scale, store: o.store } : undefined));
  return items;
}

/** A fader's menu (a channel or bus volume): Reset, Fine mode, Type a value, Connect from…, What moves this?, Create automation clip. */
export function faderMenu(o: { spec: { default: number }; shown: number; format: (v: number) => string; onChange: (v: number) => void; onCommit: (v: number) => void; openEntry: () => void; /** The cables of this fader's target, when it is a target of the bay. */ bay?: { target: ConnectionTarget; param: ModuleParam; label: string; home?: string; store?: SynthStore } }): CtxItem[] {
  return [
    {
      id: "reset",
      label: "Reset to default",
      hint: o.format(o.spec.default),
      onSelect: () => {
        if (o.shown === o.spec.default) return;
        o.onChange(o.spec.default);
        o.onCommit(o.spec.default);
      },
    },
    fineItem(),
    { id: "type", label: "Type a value", hint: "Open the number entry", onSelect: o.openEntry },
    ...(o.bay === undefined ? [] : bayItems({ ...o.bay, format: o.format })),
    automationItem(o.bay ? { ...o.bay, base: o.shown } : undefined),
  ];
}

// ---------- a pad ----------

/** Change sample, Add the magic, Choke none/A/B, Mute, Copy to pad…, Clear pad. Each command item is ONE command. */
export function padMenu(o: { channelId: string; pad: number; muted: boolean; chokeValue: number; onChangeSample: () => void; onMagic: () => void; onMute: () => void; store?: SynthStore }): CtxItem[] {
  const store = o.store ?? synthStore;
  const song = store.getState().song;
  const sample = padsOf(song, o.channelId)[o.pad - 1] ?? null;
  const setChoke = (v: number) => () => store.getState().setInstrumentParam(o.channelId, padParam(o.pad, "choke"), v);
  return [
    { id: "change", label: "Change sample", hint: "Choose another sound for this pad", onSelect: o.onChangeSample },
    { id: "magic", label: "Add the magic", hint: "Reverse, pitch, stretch, filter, effects", disabled: sample === null, reason: sample === null ? "Choose a sample first" : undefined, onSelect: o.onMagic },
    { id: "choke0", label: "Choke: none", pressed: o.chokeValue === 0, onSelect: setChoke(0) },
    { id: "choke1", label: "Choke: group A", hint: "Pads in the same group cut each other", pressed: o.chokeValue === 1, onSelect: setChoke(1) },
    { id: "choke2", label: "Choke: group B", pressed: o.chokeValue === 2, onSelect: setChoke(2) },
    { id: "mute", label: o.muted ? "Unmute" : "Mute", hint: "Silences the pad; saved with the song", pressed: o.muted, onSelect: o.onMute },
    {
      id: "copy",
      label: "Copy to pad",
      hint: "The sample and its settings",
      disabled: sample === null,
      reason: sample === null ? "This pad is empty" : undefined,
      children: Array.from({ length: PAD_COUNT }, (_, i) => i + 1)
        .filter((n) => n !== o.pad)
        .map((n): CtxItem => ({
          id: `copy${n}`,
          label: `Pad ${n}`,
          hint: padsOf(song, o.channelId)[n - 1]?.name ?? "empty, will be replaced",
          onSelect: () => {
            const cmd = copyPadCommand(store.getState().song, o.channelId, o.pad, n);
            if (cmd !== undefined) store.getState().edit(`Copy pad ${o.pad} to pad ${n}`, [cmd]);
          },
        })),
    },
    {
      id: "clear",
      label: "Clear pad",
      danger: true,
      hint: "Takes the sample off (undo brings it back)",
      disabled: sample === null,
      reason: sample === null ? "This pad is empty" : undefined,
      onSelect: () => {
        const cmd = setPadCommand(store.getState().song, o.channelId, o.pad, null);
        if (cmd !== undefined) store.getState().edit(`Clear pad ${o.pad}`, [cmd]);
      },
    },
  ];
}

// ---------- a Rack row ----------

/** Rename, Colour, Duplicate track, Delete track (asks first), Freeze (On PC). */
export function rowMenu(o: { channelId: string; onRename: () => void; onDelete: () => void; store?: SynthStore }): CtxItem[] {
  const store = o.store ?? synthStore;
  const song = store.getState().song;
  const index = song.channels.findIndex((c) => c.id === o.channelId);
  const channel = song.channels[index];
  const colourWhy = colourProblem(song, o.channelId);
  const deleteWhy = deleteTrackProblem(song, o.channelId);
  const current = channel === undefined ? undefined : channelCap(channel, index);
  return [
    { id: "rename", label: "Rename", hint: channel?.name, onSelect: o.onRename },
    {
      id: "colour",
      label: "Colour",
      disabled: colourWhy !== undefined,
      reason: colourWhy,
      children: PALETTE.map((p): CtxItem => ({
        id: `colour-${p.id}`,
        label: p.label,
        pressed: current === p.id,
        onSelect: () => {
          const cmd = setColourCommand(store.getState().song, o.channelId, p.id);
          if (cmd !== undefined) store.getState().edit(`${channel?.name ?? o.channelId} colour ${p.label}`, [cmd]);
        },
      })),
    },
    {
      id: "duplicate",
      label: "Duplicate track",
      hint: "With its sound, effects and sends. The notes are not copied",
      onSelect: () => {
        const cmd = duplicateTrackCommand(store.getState().song, o.channelId);
        if (cmd !== undefined) store.getState().edit(`Duplicate ${channel?.name ?? o.channelId}`, [cmd]);
      },
    },
    { id: "delete", label: "Delete track", danger: true, hint: "Asks first; undo brings it back", disabled: deleteWhy !== undefined, reason: deleteWhy, onSelect: o.onDelete },
    ...freezeMenu(o.channelId, store),
  ];
}

/**
 * A drum roll step's sheet (a long press on a step): Accent on or off, Velocity (a sub-list), Fill every 2, 4 or 8 steps from this one (a sub-list), and Delete. An
 * off step has nothing to accent or soften, so those two say so instead of doing nothing. Each runs through a callback that makes ONE change.
 */
export function stepMenu(o: { state: "off" | "on" | "accent"; velocity: number | undefined; onAccent: (on: boolean) => void; onVelocity: (v: number) => void; onFill: (every: number) => void; onDelete: () => void }): CtxItem[] {
  const off = o.state === "off";
  const why = off ? "Switch the step on first" : undefined;
  const levels: [string, number][] = [["Soft, 30 %", 0.3], ["Medium, 55 %", 0.55], ["Normal, 80 %", 0.8], ["Hard, 100 %", 1]];
  return [
    { id: "accent", label: "Accent", hint: "Plays harder", pressed: o.state === "accent", disabled: off, reason: why, onSelect: () => o.onAccent(o.state !== "accent") },
    { id: "velocity", label: "Velocity", hint: o.velocity === undefined ? undefined : `now ${Math.round(o.velocity * 100)} %`, disabled: off, reason: why, children: levels.map(([label, v]) => ({ id: `vel${Math.round(v * 100)}`, label, pressed: o.velocity !== undefined && Math.abs(o.velocity - v) < 0.02, onSelect: () => o.onVelocity(v) })) },
    { id: "fill", label: "Fill every…", hint: "From this step to the end of the pattern", children: [2, 4, 8].map((n) => ({ id: `fill${n}`, label: `Every ${n} steps`, onSelect: () => o.onFill(n) })) },
    { id: "delete", label: "Delete step", danger: true, disabled: off, reason: why, hint: "Undo brings it back", onSelect: o.onDelete },
  ];
}

/**
 * A note's menu (a long press on it in the Roll): Slide and Accent switch on or off for the note, or for every selected note when it is one of them, and Delete
 * removes it (or them). Each runs through `onFlag` and `onDelete`, which make ONE change. "Add to the selection" is the tap alternative to Shift.
 */
export function noteMenu(o: { notes: readonly { id: string; slide: boolean; accent: boolean }[]; ids: readonly string[]; id: string; selection: readonly string[]; onFlag: (flag: "slide" | "accent") => void; onDelete: () => void; onToggleSelect: () => void }): CtxItem[] {
  const mine = o.notes.filter((n) => o.ids.includes(n.id));
  const all = (f: "slide" | "accent") => mine.length > 0 && mine.every((n) => n[f]);
  const many = mine.length > 1;
  const who = many ? `${mine.length} notes` : "this note";
  return [
    { id: "slide", label: "Slide", hint: `Glide into ${who} from the previous one`, pressed: all("slide"), onSelect: () => o.onFlag("slide") },
    { id: "accent", label: "Accent", hint: `${many ? "They play" : "It plays"} harder and brighter`, pressed: all("accent"), onSelect: () => o.onFlag("accent") },
    { id: "select", label: o.selection.includes(o.id) ? "Take out of the selection" : "Add to the selection", hint: "The tap alternative to Shift", onSelect: o.onToggleSelect },
    { id: "delete", label: many ? `Delete ${mine.length} notes` : "Delete note", danger: true, hint: "Undo brings it back", onSelect: o.onDelete },
  ];
}
