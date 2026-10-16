// The unset (LABS §127): undoing an edit that added an optional field must remove it again after the envelope's trip through
// JSON to the server. `null` removes a field, except the fields whose meaning includes null.
import { expect, it } from "vitest";
import { Song, applyCommands } from "../src/index.ts";

const song = () => Song.parse({
  schemaVersion: 2, id: "u", title: "U", created: "x", updated: "x",
  channels: [{ id: "bass", name: "Bass", kind: "instrument" }],
  buses: [{ id: "grp", name: "Group", kind: "group" }],
  patterns: [{ id: "p", kind: "midi", name: "P", lengthBeats: 4, notes: { bass: [{ id: "n1", pitch: 40, start: 0, duration: 1, velocity: 0.8 }] } }],
  lanes: [{ id: "L1", channel: "bass", blocks: [{ id: "b1", pattern: "p", start: 0, length: 4 }] }],
});
const overJson = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const roundTrip = (s: Song, commands: unknown[]) => {
  const done = applyCommands(s, overJson(commands) as never);
  return applyCommands(done.song, overJson(done.inverse)).song;
};

it("a track's first colour is undone over JSON", () => {
  const s = song();
  expect(roundTrip(s, [{ op: "update", coll: "channels", id: "bass", patch: { colour: "#ff8800" } }]).channels).toEqual(s.channels);
});
it("routing a track from the master to a group is undone over JSON", () => {
  const s = song();
  expect(roundTrip(s, [{ op: "set_output", owner: { kind: "channel", id: "bass" }, to: "grp" }]).channels).toEqual(s.channels);
});
it("a note given a new optional field is undone over JSON", () => {
  const s = song();
  expect(roundTrip(s, [{ op: "update_notes", pattern: "p", channel: "bass", notes: [{ id: "n1", muted: true }] }]).patterns).toEqual(s.patterns);
});
it("null removes an optional field, but keeps null where null is a meaning (a lane with no home track)", () => {
  const coloured = applyCommands(song(), [{ op: "update", coll: "channels", id: "bass", patch: { colour: "#ff8800" } }]).song;
  expect(applyCommands(coloured, [{ op: "update", coll: "channels", id: "bass", patch: { colour: null } }]).song.channels[0]).not.toHaveProperty("colour");
  expect(applyCommands(song(), [{ op: "update", coll: "lanes", id: "L1", patch: { channel: null } }]).song.lanes[0]!.channel).toBeNull();
});
