// The pad and both cables are one envelope, validated against each preceding command.
import { applyCommands, fromUnit, specOf, toUnit, type Command, type Song } from "@creation-studio/synth";
import { addCable, entryFor, insertNodesOf, reachCap, targetCatalog } from "../bay.ts";
import { addControl, controlValueCommand } from "../surface.ts";

export function connectXyToBand(song: Song, owner: string, node: string, band: number, cols = 4): { commands: Command[]; control: string } | { problem: string } {
  const insert = insertNodesOf(song, owner).find(n => n.id === node && n.module.id === "proeq");
  if (!insert || !Number.isInteger(band) || band < 1 || band > 8) return { problem: "That Pro EQ band is no longer available." };
  const entries = targetCatalog(song);
  const axes = (["freq", "gain"] as const).map(field => {
    const target = { kind: "insert" as const, owner, node, param: `b${band}_${field}` };
    const entry = entryFor(entries, target);
    return { field, target, entry };
  });
  if (axes.some(a => !a.entry)) return { problem: "Wait for the Pro EQ controls to load." };
  if (axes.some(a => song.connections.some(c => c.target.kind === "insert" && c.target.owner === owner && c.target.node === node && c.target.param === a.target.param))) return { problem: "This band already has frequency or gain cables. Edit those in Macros." };
  const made = addControl(song, "xy", cols);
  if (!made.commands) return { problem: made.problem };
  const commands = [...made.commands];
  let working = applyCommands(song, commands).song;
  const positions: number[] = [];
  for (const [i, a] of axes.entries()) {
    const p = a.entry!.param, spec = specOf(p);
    const base = toUnit(spec, insert.state.params[a.target.param] ?? p.default);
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
  commands.push({ op: "update", coll: "surface/controls", id: made.id, patch: { name: `Pro EQ · Band ${band}` } });
  return { commands, control: made.id };
}
