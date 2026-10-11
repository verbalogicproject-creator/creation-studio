// "Connect XY to filter": one envelope adds an XY pad and two cables, X to cutoff and Y to resonance.
import { applyCommands, fromUnit, specOf, toUnit, type Command, type Song } from "@creation-studio/synth";
import { addCable, entryFor, insertNodesOf, reachCap, targetCatalog } from "../bay.ts";
import { addControl, controlValueCommand } from "../surface.ts";

export function connectXyToFilter(song: Song, owner: string, node: string, cols = 4): { commands: Command[]; control: string } | { problem: string } {
  const insert = insertNodesOf(song, owner).find(n => n.id === node && n.module.id === "profilter");
  if (!insert) return { problem: "That Pro Filter is no longer available." };
  const entries = targetCatalog(song);
  const axes = (["cutoff", "reso"] as const).map(field => {
    const target = { kind: "insert" as const, owner, node, param: field };
    return { field, target, entry: entryFor(entries, target) };
  });
  if (axes.some(a => !a.entry)) return { problem: "Wait for the Pro Filter controls to load." };
  if (axes.some(a => song.connections.some(c => c.target.kind === "insert" && c.target.owner === owner && c.target.node === node && c.target.param === a.field))) return { problem: "This filter already has cutoff or resonance cables. Edit those in Macros." };
  const made = addControl(song, "xy", cols);
  if (!made.commands) return { problem: made.problem };
  const commands = [...made.commands];
  let working = applyCommands(song, commands).song;
  const positions: number[] = [];
  for (const [i, a] of axes.entries()) {
    const p = a.entry!.param, spec = specOf(p);
    const base = toUnit(spec, insert.state.params[a.field] ?? p.default);
    const width = Math.min(1, reachCap(song, a.target) ?? 1);
    const lo = Math.max(0, Math.min(1 - width, base - width / 2));
    const min = fromUnit(spec, lo), max = fromUnit(spec, lo + width);
    positions.push((base - toUnit(spec, min)) / (toUnit(spec, max) - toUnit(spec, min)));
    const cable = addCable(working, { kind: "control", ref: made.id, ...(i ? { axis: "y" as const } : {}) }, a.entry!, { min, max, mode: "set" });
    if (!cable.commands) return { problem: cable.problem };
    commands.push(...cable.commands);
    working = applyCommands(working, cable.commands).song;
  }
  commands.push(controlValueCommand(made.id, positions[0]!, positions[1]!));
  commands.push({ op: "update", coll: "surface/controls", id: made.id, patch: { name: "Pro Filter · cutoff / resonance" } });
  return { commands, control: made.id };
}
