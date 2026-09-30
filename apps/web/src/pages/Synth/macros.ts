// Macros: four knobs per instrument channel. A macro is a SOURCE on the song's patch bay (bay.ts): its connections are rows
// in `song.connections` with `source: { kind: "macro", channel, ref }`, and the instrument patch keeps only each macro's name
// and value (`Patch.macros`: id, name, value 0..1, `targets` always empty). Older songs stored the targets in the patch;
// bay.ts `migrationCommands` moves them onto the table once.
//
// No DOM here.
import type { Command, ConnectionSource, Song } from "@creation-studio/synth";
import { clamp01 } from "./controls/logic.ts";

export const MACRO_COUNT = 4;

export type MacroModel = { id: string; name: string; value: number };

export const macroId = (n: number) => `m${n}`;
export const defaultMacroName = (n: number) => `Macro ${n}`;

/** The four macros of a channel, made up (value 0) where the song has none yet. */
export function macrosOf(song: Song, channelId: string): MacroModel[] {
  const have = song.channels.find((c) => c.id === channelId)?.instrument?.macros ?? [];
  return Array.from({ length: MACRO_COUNT }, (_, i) => {
    const m = have.find((x) => x.id === macroId(i + 1)) ?? have[i];
    return m === undefined ? { id: macroId(i + 1), name: defaultMacroName(i + 1), value: 0 } : { id: m.id, name: m.name, value: m.value };
  });
}

/** The bay source of a macro. */
export const macroSource = (channelId: string, id: string): ConnectionSource => ({ kind: "macro", channel: channelId, ref: id });

/** Does the patch hold all four macros (so that cables may name them: the validator checks)? */
export function hasAllMacros(song: Song, channelId: string): boolean {
  const have = song.channels.find((c) => c.id === channelId)?.instrument?.macros ?? [];
  return macrosOf(song, channelId).every((m) => have.some((x) => x.id === m.id));
}

/** Rewrite the channel's four macros as ONE command: the instrument patch copied with `macros` replaced (targets stay empty: the table has them). */
function writeMacros(song: Song, channelId: string, change: (macros: MacroModel[]) => MacroModel[]): Command | undefined {
  const channel = song.channels.find((c) => c.id === channelId);
  if (channel?.instrument === undefined || channel.instrument.nodes[0] === undefined) return undefined;
  const instrument = structuredClone(channel.instrument);
  instrument.macros = change(macrosOf(song, channelId)).map((m) => ({ id: m.id, name: m.name, value: m.value, targets: [] }));
  return { op: "update", coll: "channels", id: channelId, patch: { instrument } };
}

/** The command that writes the four macros into the patch when it lacks them, or undefined when it has them. A cable that names a macro needs this first. */
export const ensureMacrosCommand = (song: Song, channelId: string): Command | undefined => (hasAllMacros(song, channelId) ? undefined : writeMacros(song, channelId, (all) => all));

const edit = (song: Song, channelId: string, id: string, f: (m: MacroModel) => MacroModel) => writeMacros(song, channelId, (all) => all.map((m) => (m.id === id ? f(m) : m)));

/** The macro's value (0..1): what a released macro knob commits. */
export const macroValueCommand = (song: Song, channelId: string, id: string, value: number) => edit(song, channelId, id, (m) => ({ ...m, value: clamp01(value) }));
export const renameMacroCommand = (song: Song, channelId: string, id: string, name: string) => edit(song, channelId, id, (m) => ({ ...m, name: name.trim() === "" ? m.name : name.trim().slice(0, 40) }));
