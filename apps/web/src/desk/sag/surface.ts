import { MIDI_ACTIONS } from "../midi/ids.ts";
import { platesFor, platesItems, padLayout, legendOf, type Item } from "@creation-studio/plugin-ui";
import type { ModuleSpec } from "@creation-studio/synth";
import { COMMANDS, WINDOWS } from "../registry.ts";
import { MODULE_CATALOG, specOf } from "../catalog.ts";
import { sagIds } from "./ids.ts";
import { GLASSBOX_CONTROLS } from "../glassbox/ids.ts";
import { EARS_CONTROLS } from "../ears/ids.ts";

/** Joins existing declarations; no geometry, clock or song instances. */
export function buildSurface(specs: readonly ModuleSpec[] = MODULE_CATALOG.map((m) => specOf(m.id)!)) {
  const windows = WINDOWS.map((w) => ({ id: sagIds.window(w.type), idPattern: w.multi ? sagIds.window(w.type, "{ref}") : sagIds.window(w.type), type: w.type, name: w.title, multi: w.multi, status: w.status, command: sagIds.command(w.command) }));
  const commands = COMMANDS.map((c) => ({ id: sagIds.command(c.id), name: c.label, words: [c.label, c.id.replace(/[.]/g, " ")], menu: c.menu, keys: c.keys ?? null }));
  const modules = [...specs].sort((a, b) => a.id.localeCompare(b.id)).map((m) => {
    const placements = new Map<string, { plate: string; title: string; item: Item }[]>();
    for (const plate of m.id === "drumkit" ? Array.from({ length: 8 }, (_, i) => padLayout(i + 1).plates).flat() : platesFor(m.id)) for (const item of platesItems(plate)) placements.set(item.param, [...(placements.get(item.param) ?? []), { plate: plate.id, title: legendOf(plate.title), item }]);
    return { id: m.id, name: m.name, category: m.category, parameters: m.params.map((p) => {
      const placed = placements.get(p.name) ?? [];
      const label = legendOf(placed[0]?.item.label ?? p.label ?? p.name);
      return { name: p.name, label, words: [m.name, p.name.replace(/[_/]/g, " "), label, ...placed.map((x) => x.title)], idPattern: sagIds.parameter("{addressKey}", p.name), range: [p.min, p.max], default: p.default, step: p.step ?? null, unit: p.unit ?? null, choices: placed[0]?.item.choices?.map(legendOf) ?? null, cablable: p.caps.cablable, editable: p.caps.editable, plates: placed.map((x) => ({ id: x.plate, name: x.title })), placement: placed.length ? "declared" : p.plate ? p.plate : p.caps.editable ? "unplaced" : "host" };
    }) };
  });
  return {
    counts: { windows: windows.length, commands: commands.length, modules: modules.length, parameters: modules.reduce((n, m) => n + m.parameters.length, 0) },
    windows, commands, modules,
    auxiliary: {
      midi: { actions: MIDI_ACTIONS, idPattern: "c:midi.{action}:{ref}", reference: "Encoded device, mapping, or parameter identity" },
      ears: { controls: EARS_CONTROLS },
      glassbox: { controls: GLASSBOX_CONTROLS, openPattern: "c:glassbox.open:{nodeId}", reference: "Declared graph node type and a 1 to 240 character node id" },
      face: { idPattern: "c:face.{action}:{addressKey}#{ref}", actions: ["note", "operator", "pad", "band", "preset.previous", "preset.next", "preset.save", "preset.a", "preset.b", "preset.copy-a-to-b", "preset.list", "chain.add", "chain.choose", "chain.open", "chain.bypass", "chain.remove", "chain.move-earlier", "chain.move-later"], references: { note: "MIDI pitch 0..127", operator: ["m1", "m2", "c"], pad: "Pad number 1..8", "chain.add": "The channel instrument address", "chain.choose": "Effect module id", "chain.open": "Insert node id", "chain.bypass": "Insert node id", "chain.remove": "Insert node id", "chain.move-earlier": "Insert node id", "chain.move-later": "Insert node id" } },
      window: { idPattern: "c:window.{action}:{type}:{ref}", actions: ["detach", "minimise", "maximise", "close"] },
    },
    families: {
      parameter: "p:{addressKey}#{param}", strip: "s:{owner}/{param}", browser: "b:{section}:{id}", source: "src:{sourceAnchor}",
      stripParams: ["volDb", "pan", "sendLevel/{bus}", "mute", "solo"],
      browserSections: ["modules", "songs", "samples", "sounds", "takes", "nodes", "pack:{pack}", "items"],
      editableSources: { kinds: ["control", "macro"], range: [0, 1], unit: "normalized" },
      sourceKinds: ["midi", "macro", "control", "meter", "modulator", "shape", "note", "song"],
    },
  };
}
export type SagSurface = ReturnType<typeof buildSurface>;
export const serialiseSurface = () => `${JSON.stringify(buildSurface(), null, 2)}\n`;
