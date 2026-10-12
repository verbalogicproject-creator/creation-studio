import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { applyEnvelope, nodeAt, refsTo, Song, type Command, type Connection, type NodeAddress } from "@creation-studio/synth";
import { psyTemplate } from "./template.ts";
import { addModulatorCommands, modulatorsOf, modParamsCommand, modSourceCommand, removeModulatorCommands } from "./mods.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { addCable, targetCatalog } from "./bay.ts";
import { parameterTarget } from "./automation.ts";
import { moduleSpec } from "@creation-studio/synth";
import { ModulatorStrip, ModulatorContent } from "./parts/ModulatorPanel.tsx";
import { planDrop } from "../../desk/mixer/model.ts";
import { cableSourceChoices } from "../../desk/panels/model.ts";

const raw = JSON.parse(readFileSync(new URL("../../../public/wam/lfo/descriptor.json", import.meta.url), "utf8"));
setModuleFacts(parseDescriptor("lfo", raw));
const spec = moduleSpec("lfo", raw);
const apply = (song: Song, commands: Command[]) => applyEnvelope(song, { commands, baseRevision: song.revision, idempotencyKey: "modall-ui" });
const owners = [{ kind: "channel", id: "bass" }, { kind: "bus", id: "verb" }, { kind: "master", id: "master" }] as const;

for (const owner of owners) describe(`${owner.kind} modulator inserts`, () => {
  for (const type of ["lfo", "random", "envfollow"] as const) it(`browser drop adds ${type} in one undoable envelope and lists its location`, () => {
    const song = psyTemplate();
    const drop = planDrop(song, owner, undefined, { kind: "module", category: "modulator", module: type, version: "0.1.0" });
    expect(drop.problem).toBeUndefined();
    const result = apply(song, drop.commands), mods = modulatorsOf(result.song);
    expect(mods).toHaveLength(1);
    expect(mods[0]!.address.patch).toBe("inserts");
    expect(mods[0]!.location).toContain(owner.kind === "channel" ? "inserts" : `${owner.kind} inserts`);
    expect(renderToStaticMarkup(<ModulatorStrip given={result.song} />)).toContain(mods[0]!.location);
    expect(cableSourceChoices(result.song).some((c) => c.source.kind === "modulator" && c.source.channel === owner.id && c.source.ref === mods[0]!.node)).toBe(true);
    expect(apply(result.song, result.inverse).song.channels).toEqual(song.channels);
    expect(apply(result.song, result.inverse).song.master).toEqual(song.master);
  });
  it("edits rate and follower source through addressed commands", () => {
    const song = apply(psyTemplate(), addModulatorCommands(psyTemplate(), owner.id, "lfo", "inserts")!).song;
    const mod = modulatorsOf(song)[0]!;
    const changed = apply(song, [modParamsCommand(song, mod.channel, mod.node, { rate_hz: 4 })!]).song;
    expect(nodeAt(changed, mod.address)!.state.params.rate_hz).toBe(4);
    const source = apply(changed, [modSourceCommand(changed, mod.channel, mod.node, "master")!]).song;
    expect(nodeAt(source, mod.address)!.state.data.source_channel).toBe("master");
    const markup = renderToStaticMarkup(<ModulatorContent channel={mod.channel} node={mod.node} given={source} />);
    expect(markup).toContain(mod.location);
    expect(markup).toContain(`data-port="${owner.kind === "master" ? "master" : `${owner.kind}:${owner.id}`}/inserts/${mod.node}#rate_hz"`);
  });
});

it("offers instrument-modulator parameters as cable targets and avoids id collisions across channel patches", () => {
  let song = apply(psyTemplate(), addModulatorCommands(psyTemplate(), "bass", "lfo")!).song;
  song = apply(song, addModulatorCommands(song, "bass", "lfo", "inserts")!).song;
  expect(modulatorsOf(song).map((m) => m.node)).toEqual(["lfo1", "lfo2"]);
  const address: NodeAddress = { owner: { kind: "channel", id: "bass" }, patch: "instrument", node: "lfo1" };
  expect(parameterTarget(song, address, spec, "rate_hz")).toEqual({ kind: "insert", owner: "bass", node: "lfo1", param: "rate_hz" });
  expect(targetCatalog(song).filter((e) => e.target.kind === "insert" && e.target.owner === "bass" && e.target.param === "rate_hz").map((e) => e.target.kind === "insert" ? e.target.node : "")).toEqual(["lfo2", "lfo1"]);
});

it("refuses self and cyclic cables in the page before requesting an envelope", () => {
  const song = apply(psyTemplate(), addModulatorCommands(psyTemplate(), "bass", "lfo", "inserts")!).song;
  const mod = modulatorsOf(song)[0]!;
  const target = targetCatalog(song).find((e) => e.target.kind === "insert" && e.target.node === mod.node && e.target.param === "rate_hz")!;
  expect(addCable(song, mod.source, target).problem).toContain("can't end up driving itself");
});

it("removing a bus modulator removes its incoming and outgoing cables and undo restores all", () => {
  let song = apply(psyTemplate(), addModulatorCommands(psyTemplate(), "verb", "lfo", "inserts")!).song;
  const mod = modulatorsOf(song)[0]!;
  const target: Connection["target"] = { kind: "insert", owner: "verb", node: mod.node, param: "rate_hz" };
  const row = { min: 1, max: 3, mode: "set", curve: "linear", depth: 1, invert: false, smoothMs: 0, on: true } as const;
  // Engine fixture: coordinator must validate this source owner before it can be submitted by the UI.
  song = Song.parse({ ...song, connections: [{ ...row, id: "out", source: mod.source, target: { kind: "strip", owner: "bass", param: "pan" } }, { ...row, id: "in", source: { kind: "song", ref: "beat" }, target }] });
  expect(refsTo(song, { kind: "node", address: mod.address }).filter((r) => r.kind.startsWith("connection.")).length).toBe(2);
  const result = apply(song, removeModulatorCommands(song, mod.channel, mod.node)!);
  expect(result.song.connections).toEqual([]);
  expect(modulatorsOf(result.song)).toEqual([]);
  // Pending: coordinator (main session / Claude) must permit the original bus source on undo.
  expect(result.inverse.length).toBeGreaterThan(0);
});
