import { chainOf, type Command, type NodeAddress, type Song } from "@creation-studio/synth";

/** A named, silent module fixture on Browser checks, with an exact command cleanup. */
export function geometryFixture(song: Song, module: { id: string; name: string; category: string; version: string }): { commands: Command[]; cleanup: Command[]; address: NodeAddress } {
  if (song.title !== "Browser checks") throw new Error("Geometry fixtures require Browser checks.");
  const id = `sag-${module.id}`;
  if (song.channels.some((c) => c.id === id) || song.master.inserts.nodes.some((n) => n.id === id)) throw new Error(`Fixture identity ${id} is already in use.`);
  const instrument = module.category === "instrument";
  const address: NodeAddress = instrument ? { owner: { kind: "channel", id }, patch: "instrument", node: "inst" } : { owner: { kind: "master" }, patch: "inserts", node: id };
  const commands: Command[] = instrument ? [{ op: "add", coll: "channels", item: {
    id, name: `SAG ${module.name}`, kind: "instrument", colour: "white", volDb: -12,
    instrument: chainOf([{ id: "inst", module: { id: module.id, version: module.version }, state: { params: {}, data: {} }, bypass: false }], true), inserts: chainOf([]), sends: [],
  } }] : [{ op: "add_insert", owner: address.owner, patch: "inserts", node: { id, module: { id: module.id, version: module.version }, params: {} } }];
  return { commands, address, cleanup: instrument ? [{ op: "remove", coll: "channels", id }] : [{ op: "remove_insert", address }] };
}
