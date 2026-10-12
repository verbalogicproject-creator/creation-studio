import Ajv from "ajv";
import { describe, expect, it, vi } from "vitest";
import { Song } from "../src/index.ts";
import { COPILOT_OPS, CopilotCommand, buildCopilotPrompt, copilotSchema, propose, sidechainProblem, songSummary } from "../src/node/copilot.ts";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";

const owner = { kind: "channel", id: "bass" }, address = { owner, patch: "inserts", node: "comp1" };
const node = { id: "filter-new", module: { id: "profilter", version: "0.1.0" } };
const valid = { commands: [{ op: "add_insert", owner, node }], explanation: "Add Pro Filter to Psy Bass." };
const reply = (v: unknown) => ({ content: JSON.stringify(v) });
const fixture = () => Song.parse({ ...psyTemplate(), channels: [...psyTemplate().channels, { id: "pad", name: "Pad", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "fm", version: "0.1.0" } }] } }] });

describe("routing Copilot", () => {
  it("returns a valid preview without mutating the song, using a focused grammar", async () => {
    const song = fixture(), before = structuredClone(song), chat = vi.fn(async () => reply(valid));
    const result = await propose(song, "Put Pro Filter on the bass", chat);
    expect(result).toMatchObject(valid); expect(song).toEqual(before); expect(chat).toHaveBeenCalledTimes(1);
    expect(chat.mock.calls[0][0]).toMatchObject({ schema: copilotSchema, maxTokens: 1400 });
    expect(chat.mock.calls[0][0].messages[0].content).toContain("Psy Bass is the bass");
  });
  it("repairs an invalid target exactly once, then gives up in words", async () => {
    const chat = vi.fn(async () => reply({ ...valid, commands: [{ ...valid.commands[0], owner: { kind: "channel", id: "missing" } }] }));
    const result = await propose(fixture(), "Add a filter to bass", chat);
    expect(result).toMatchObject({ problem: expect.stringMatching(/one repair.*missing/s) }); expect(chat).toHaveBeenCalledTimes(2);
    expect(chat.mock.calls[1][0].messages.at(-1)?.content).toContain("proposal was refused");
  });
  it("repairs malformed JSON into a valid proposal", async () => {
    const chat = vi.fn().mockResolvedValueOnce({ content: "not JSON" }).mockResolvedValueOnce(reply(valid));
    expect(await propose(fixture(), "Filter bass", chat)).toMatchObject(valid); expect(chat).toHaveBeenCalledTimes(2);
  });
  it("shows a refusal's question to the user instead of repairing it", async () => {
    const chat = vi.fn().mockResolvedValueOnce(reply({ problem: "Which Bass: Bass or Sub Bass?" }));
    expect(await propose(fixture(), "Filter bass", chat)).toEqual({ problem: "Which Bass: Bass or Sub Bass?" }); expect(chat).toHaveBeenCalledTimes(1);
  });
  it("adds a compressor before assigning its key, in one proposal", async () => {
    const result = await propose(fixture(), "Sidechain Pad from Kick", async () => reply({ commands: [
      { op: "add_insert", owner: { kind: "channel", id: "pad" }, node: { id: "comp-new", module: { id: "comp", version: "0.1.0" } } },
      { op: "set_key", address: { owner: { kind: "channel", id: "pad" }, patch: "inserts", node: "comp-new" }, from: { kind: "channel", id: "kick" } },
    ], explanation: "Add a compressor to Pad and key it from Kick." }));
    expect("commands" in result && result.commands.length).toBe(2);
  });
  it.each([
    { ...node, module: { id: "no-such-effect", version: "0.1.0" } },
    { ...node, params: { imaginary: 1 } }, { ...node, params: { cutoff: 999999 } }, { ...node, data: { sample: "invented" } },
  ])("refuses unavailable modules, unknown parameters, ranges and structural data (%j)", async (bad) => {
    const result = await propose(fixture(), "Filter bass", async () => reply({ ...valid, commands: [{ op: "add_insert", owner, node: bad }] }));
    expect(result).toHaveProperty("problem");
  });
  it("rejects structural/host parameter cables, missing sources and routing cycles", async () => {
    for (const commands of [
      [{ op: "add", coll: "connections", item: { id: "bad", source: { kind: "note", channel: "kick", ref: "velocity" }, target: { kind: "instrument", channel: "bass", param: "sample" }, min: 0, max: 1 } }],
      [{ op: "add", coll: "connections", item: { id: "bad", source: { kind: "note", channel: "kick", ref: "velocity" }, target: { kind: "instrument", channel: "kick", param: "freq" }, min: 40, max: 80 } }],
      [{ op: "add_bus", bus: { id: "loop", name: "Loop", kind: "return" } }, { op: "set_output", owner: { kind: "bus", id: "loop" }, to: "loop" }],
    ]) expect(await propose(fixture(), "Connect a cable", async () => reply({ commands, explanation: "Connect" }))).toHaveProperty("problem");
  });
  it("returns transport failures without repair calls and bounds context", async () => {
    const chat = vi.fn(async () => { throw new Error("Local model is down; start serve-qwen.sh iq4"); });
    expect(await propose(fixture(), "Filter bass", chat)).toHaveProperty("problem"); expect(chat).toHaveBeenCalledTimes(1);
    chat.mockClear(); expect(await propose(fixture(), "x".repeat(1201), chat)).toHaveProperty("problem"); expect(chat).not.toHaveBeenCalled();
    // Retrieval trims unrelated track details now; overwhelm the mandatory one-line identity list.
    const big = fixture(); big.channels = Array.from({ length: 1000 }, (_, i) => ({ ...big.channels[0], id: `c${i}`, name: `Channel ${i}` }));
    expect(await propose(big, "Filter bass", chat)).toHaveProperty("problem"); expect(chat).not.toHaveBeenCalled();
  });
  it("keeps the fallback psy template summary under 6k characters and its full prompt under budget", () => {
    // The 36-song corpus is not committed in this worker checkout. Do not read the producer's live songs.
    const song = psyTemplate();
    expect(songSummary(song).length).toBeLessThan(6000);
    expect(buildCopilotPrompt(song, "Put Pro Filter on bass and sidechain pad from kick").length).toBeLessThan(18000);
    expect(songSummary(song)).not.toContain('"notes"');
  });
});

describe("focused command schema", () => {
  const samples = [
    { op: "add_insert", owner, node }, { op: "remove_insert", address }, { op: "move_insert", address, onEdge: "edge" },
    { op: "add_branch", owner, edge: "edge", node, blend: { id: "blend-new", version: "0.1.0" } },
    { op: "set_params", address, params: { threshold: -12 } }, { op: "set_bypass", address, on: true }, { op: "set_key", address, from: { kind: "channel", id: "kick" } },
    { op: "add_bus", bus: { id: "space-new", name: "Space", kind: "return" } }, { op: "add_send", owner, bus: "space-new" }, { op: "set_send", owner, bus: "space-new", levelDb: -6 },
    { op: "set_output", owner, to: null }, { op: "set_pad_output", channel: "pad", source: { channel: "drums", pad: 1 } },
    { op: "apply_preset", address, preset: { id: "new", name: "Soft", module: { id: "comp", version: "0.1.0" }, params: { threshold: -12 }, created: "2026-10-12" } },
    { op: "add", coll: "connections", item: { id: "motion", source: { kind: "note", channel: "kick", ref: "velocity" }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 200, max: 2000 } },
  ];
  const validate = new Ajv({ strict: false }).compile(copilotSchema);
  it.each(samples)("accepts %j in the grammar and runtime subset", (command) => {
    expect(CopilotCommand.safeParse(command).success).toBe(true);
    expect(validate({ commands: [command], explanation: "Preview" }), JSON.stringify(validate.errors)).toBe(true);
  });
  it("covers exactly the requested ops plus cable add; rejects made-up ops and other collections", () => {
    expect(samples.map((c) => c.op).sort()).toEqual([...COPILOT_OPS, "add"].sort());
    for (const command of [{ op: "made_up" }, { op: "add", coll: "channels", item: { id: "bad" } }, { op: "set", field: "tempo", value: [] }]) {
      expect(CopilotCommand.safeParse(command).success).toBe(false); expect(validate({ commands: [command], explanation: "No" })).toBe(false);
    }
    expect(JSON.stringify(copilotSchema).length).toBeLessThan(12000);
  });
  it("sends a backwards sidechain back for repair, with the reason (LABS 71)", async () => {
    const song = fixture();
    const backwards = [{ op: "add_insert", owner: { kind: "channel", id: "kick" }, node: { id: "comp-new", module: { id: "comp", version: "0.1.0" } } },
      { op: "set_key", address: { owner: { kind: "channel", id: "kick" }, patch: "inserts", node: "comp-new" }, from: { kind: "channel", id: "bass" }, tap: "pre" }];
    expect(sidechainProblem(song, "Sidechain the bass from the kick", backwards as never)).toMatch(/backwards/);
    const right = [{ op: "set_key", address: { owner: { kind: "channel", id: "bass" }, patch: "inserts", node: "comp" }, from: { kind: "channel", id: "kick" }, tap: "pre" }];
    expect(sidechainProblem(song, "Sidechain the bass from the kick", right as never)).toBeUndefined();
    expect(sidechainProblem(song, "Put Pro Filter on the bass", backwards as never)).toBeUndefined();
    const chat = vi.fn().mockResolvedValueOnce(reply({ commands: backwards, explanation: "x" })).mockResolvedValueOnce(reply({ commands: right, explanation: "Key the bass compressor from the kick." }));
    const got = await propose(song, "Sidechain the bass from the kick", chat);
    expect(got, JSON.stringify(got)).toMatchObject({ commands: right });
    expect(chat.mock.calls[1][0].messages.at(-1)?.content).toContain("backwards");
  });
});

it("allows the noop envelope in the unchanged top-level grammar and rejects model-written cites", () => {
  const validate = new Ajv({ strict: false }).compile(copilotSchema);
  for (const code of ["already_done", "unsupported", "out_of_scope", "insufficient_evidence"]) {
    expect(validate({ noop: { code, reason: "No routing change is needed." } })).toBe(true);
  }
  for (const v of [{ noop: { code: "invented", reason: "No" } }, { noop: { code: "unsupported" } }, { ...valid, cites: { 0: ["module::profilter"] } }]) expect(validate(v)).toBe(false);
  expect(copilotSchema).toHaveProperty("anyOf");
});
