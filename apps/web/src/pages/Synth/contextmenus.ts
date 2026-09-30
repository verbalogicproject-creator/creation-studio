// What each target's context sheet offers (contextmenus are made here, the sheet itself is controls/ContextSheet.tsx).
// Every builder returns plain items whose `onSelect` issues ONE command through the store it is given (the page's
// store by default), so tests run them against a fresh store and read the song.
import { formatParam } from "./controls/logic.ts";
import type { CtxItem } from "./controls/ContextSheet.tsx";
import { toggleFineMode, useFineMode } from "./controls/fine.ts";
import type { ControlModel } from "./layouts.ts";
import { PAD_COUNT, copyPadCommand, padParam, padsOf, setPadCommand } from "./drumkit.ts";
import { PALETTE, channelCap, colourProblem, deleteTrackProblem, duplicateTrackCommand, setColourCommand } from "./tracks.ts";
import { MACRO_COUNT, addTargetCommand, connectionsOn, macrosOf } from "./macros.ts";
import { synthStore, type SynthStore } from "./store.ts";

export const AUTOMATION_SOON = "coming with the automation editor";

/** "Create automation clip": not built yet, so it is shown, dimmed, with the reason. */
export const automationItem = (): CtxItem => ({ id: "automation", label: "Create automation clip", disabled: true, reason: AUTOMATION_SOON });

export const fineItem = (): CtxItem => ({ id: "fine", label: "Fine mode", hint: "Drags move a tenth as far, until you switch it off", pressed: useFineMode.getState().on, onSelect: toggleFineMode });

type KnobMenu = {
  /** The channel whose instrument the parameter belongs to (macros can only drive an instrument's parameters). */
  channelId?: string;
  model: ControlModel;
  /** The value shown, in the control's display units. */
  shown: number;
  onChange: (display: number) => void;
  onCommit: (display: number) => void;
  openEntry: () => void;
  store?: SynthStore;
};

/** Reset to default, Fine mode, Type a value, Map to macro 1 to 4 (full range), Create automation clip (disabled). */
export function knobMenu(o: KnobMenu): CtxItem[] {
  const store = o.store ?? synthStore;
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
  if (o.channelId !== undefined) {
    const song = store.getState().song;
    const channel = o.channelId;
    const macros = macrosOf(song, channel);
    if (song.channels.find((c) => c.id === channel)?.instrument !== undefined) {
      items.push({
        id: "macro",
        label: "Map to macro",
        hint: "The macro will drive this parameter over its full range",
        children: Array.from({ length: MACRO_COUNT }, (_, i): CtxItem => {
          const m = macros[i]!;
          const already = m.targets.some((t) => t.target.param === o.model.param);
          return {
            id: `macro${i + 1}`,
            label: m.name,
            hint: `Macro ${i + 1} · ${m.targets.length} ${m.targets.length === 1 ? "target" : "targets"}`,
            disabled: already,
            reason: already ? `Already driven by ${m.name}` : undefined,
            onSelect: () => {
              const cmd = addTargetCommand(store.getState().song, channel, m.id, { param: o.model.param, min: o.model.native.min, max: o.model.native.max });
              if (cmd !== undefined) store.getState().edit(`${o.model.label} to ${m.name}`, [cmd]);
            },
          };
        }),
      });
    }
  }
  // "What moves this?": the connections on the parameter, as information (keepOpen: nothing runs).
  if (o.channelId !== undefined) {
    const song = store.getState().song;
    const node = song.channels.find((c) => c.id === o.channelId)?.instrument?.nodes[0]?.id;
    const conns = node === undefined ? [] : connectionsOn(song, o.channelId, node, o.model.param);
    if (conns.length > 0) {
      items.push({
        id: "moves",
        label: "What moves this?",
        hint: `${conns.length} ${conns.length === 1 ? "connection" : "connections"}`,
        children: conns.map((c, i): CtxItem => ({
          id: `moves${i + 1}`,
          label: c.macro.name,
          hint: `${c.target.mode === "add" ? `adds, depth ${Math.round(c.target.depth * 100)} %` : "sets"}${c.target.invert ? ", inverted" : ""} · ${formatParam(c.reach[0] * o.model.scale, o.model.spec)} to ${formatParam(c.reach[1] * o.model.scale, o.model.spec)}`,
          keepOpen: true,
          onSelect: () => undefined,
        })),
      });
    }
  }
  items.push(automationItem());
  return items;
}

/** A fader's menu (a channel or bus volume): Reset, Fine mode, Type a value, Create automation clip (disabled). */
export function faderMenu(o: { spec: { default: number }; shown: number; format: (v: number) => string; onChange: (v: number) => void; onCommit: (v: number) => void; openEntry: () => void }): CtxItem[] {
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
    automationItem(),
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
    { id: "mute", label: o.muted ? "Unmute" : "Mute", hint: "For listening only: not saved in the song", pressed: o.muted, onSelect: o.onMute },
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
    { id: "freeze", label: "Freeze", disabled: true, reason: "Turning a track into audio is in the Full version", chip: "On PC" },
  ];
}
