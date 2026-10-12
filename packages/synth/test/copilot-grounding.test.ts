import { describe, expect, it, vi } from "vitest";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";
import { moduleInfo } from "../src/node/agent.ts";
import { buildCopilotContext, buildCopilotPrompt, propose } from "../src/node/copilot.ts";

describe("grounded Copilot integration (injected chat only)", () => {
  it("returns clarify candidates before calling the model", async () => {
    const chat = vi.fn(async () => { throw new Error("Chat must never run for an ungrounded request"); });
    const result = await propose(psyTemplate(() => "fixture"), "make the wobble faster", chat);
    expect(result).toMatchObject({ kind: "clarify", candidates: expect.any(Array) });
    if (result.kind === "clarify") expect(result.candidates.length).toBeGreaterThan(0);
    expect(chat).not.toHaveBeenCalled();
  });
  it("returns byte-identical prompt/receipt and carries packed grounding with a valid proposal", async () => {
    const song = psyTemplate(() => "fixture"), request = "sidechain the bass from the kick";
    const first = buildCopilotContext(song, request), second = buildCopilotContext(song, request);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(buildCopilotPrompt(song, request)).toBe(buildCopilotPrompt(song, request));
    const commands = [{ op: "set_key", address: { owner: { kind: "channel", id: "bass" }, patch: "inserts", node: "comp" }, from: { kind: "channel", id: "kick" }, tap: "pre" }];
    const chat = vi.fn(async () => ({ content: JSON.stringify({ commands, explanation: "Key Bass from Kick." }) }));
    const result = await propose(song, request, chat);
    expect(result).toMatchObject({ commands, cites: { 0: expect.arrayContaining(["port::comp/key", "op::set_key"]) }, receipt: { packedIds: expect.arrayContaining(["module::comp", "port::comp/key", "finding::sidechain-backwards-passes-validator"]) } });
    if ("text" in first) expect(result.receipt).toEqual(first.receipt);
    expect(chat).toHaveBeenCalledOnce();
  });
  it("withholds an invented parameter after one repair, naming it in plain words", async () => {
    const proposal = { commands: [{ op: "set_params", address: { owner: { kind: "channel", id: "bass" }, patch: "inserts", node: "comp" }, params: { sidechain_gain: 6 } }], explanation: "Set sidechain gain." };
    const chat = vi.fn(async () => ({ content: JSON.stringify(proposal) }));
    const result = await propose(psyTemplate(() => "fixture"), "sidechain the bass from the kick", chat);
    expect(result).toMatchObject({ kind: "withheld", proposal, unresolved: ["param::comp#sidechain_gain"], cites: { 0: expect.arrayContaining(["param::comp#sidechain_gain"]) }, findings: ["finding::copilot-params-real-and-in-range"] });
    expect(chat).toHaveBeenCalledTimes(2);
    expect(chat.mock.calls[1][0].messages.at(-1)?.content).toContain("parameter sidechain_gain on comp");
  });
  it("withholds invented modules and buses after one repair", async () => {
    for (const command of [
      { op: "add_insert", owner: { kind: "channel", id: "bass" }, node: { id: "new", module: { id: "imaginary", version: "0.1.0" } } },
      { op: "add_send", owner: { kind: "channel", id: "bass" }, bus: "imaginary" },
    ]) {
      const chat = vi.fn(async () => ({ content: JSON.stringify({ commands: [command], explanation: "Invented." }) }));
      const result = await propose(psyTemplate(() => "fixture"), "sidechain the bass from the kick", chat, { contextTokens: 32000 });
      expect(result).toMatchObject({ kind: "withheld", unresolved: expect.arrayContaining([command.op === "add_insert" ? "module::imaginary" : "track::bus:imaginary"]) });
      expect(chat).toHaveBeenCalledTimes(2);
    }
  });
  it("withholds installed but unpacked module facts without a repair", async () => {
    const song = psyTemplate(() => "fixture"), request = "sidechain the bass from the kick";
    const context = buildCopilotContext(song, request);
    if (!("text" in context)) throw new Error("Fixture must ground");
    expect(context.receipt.packedIds).not.toContain("module::zita");
    const chat = vi.fn(async () => ({ content: JSON.stringify({ commands: [{ op: "add_insert", owner: { kind: "channel", id: "bass" }, node: { id: "new", module: { id: "zita", version: moduleInfo("zita").version } } }], explanation: "Add Reverb." }) }));
    expect(await propose(song, request, chat)).toMatchObject({ kind: "withheld", unresolved: [], unpacked: expect.arrayContaining(["module::zita"]), problem: expect.stringContaining("not in the prompt") });
    expect(chat).toHaveBeenCalledOnce();
  });
  it("exempts song tracks/nodes from packing, but never static parameters", async () => {
    const song = psyTemplate(() => "fixture"), request = "sidechain the bass from the kick";
    // Master identity is in the song even when it is not a retrieved/packed track.
    const context = buildCopilotContext(song, request);
    if (!("text" in context)) throw new Error("Fixture must ground");
    expect(context.receipt.packedIds).not.toContain("track::master");
    const chat = vi.fn(async () => ({ content: JSON.stringify({ commands: [{ op: "set_output", owner: { kind: "channel", id: "bass" }, to: null }], explanation: "Route Bass to Master." }) }));
    // Name the op explicitly so its contract is packed; structural Master remains unselected.
    const result = await propose(song, "Bass set_output to master", chat);
    expect(result).toMatchObject({ commands: [{ op: "set_output" }], cites: { 0: expect.arrayContaining(["track::master"]) } });
  });
  it("names the LABS finding when a backwards sidechain survives one repair", async () => {
    const commands = [
      { op: "add_insert", owner: { kind: "channel", id: "kick" }, node: { id: "new", module: { id: "comp", version: "0.1.0" } } },
      { op: "set_key", address: { owner: { kind: "channel", id: "kick" }, patch: "inserts", node: "new" }, from: { kind: "channel", id: "bass" } },
    ];
    const chat = vi.fn(async () => ({ content: JSON.stringify({ commands, explanation: "Backwards." }) }));
    expect(await propose(psyTemplate(() => "fixture"), "sidechain the bass from the kick", chat, { contextTokens: 32000 })).toMatchObject({ kind: "withheld", findings: expect.arrayContaining(["finding::sidechain-backwards-passes-validator"]) });
    expect(chat).toHaveBeenCalledTimes(2);
  });
  it.each(["already_done", "unsupported", "out_of_scope", "insufficient_evidence"])("maps noop %s without repairing or applying", async (code) => {
    const chat = vi.fn(async () => ({ content: JSON.stringify({ noop: { code, reason: "No appropriate routing edit." } }) }));
    expect(await propose(psyTemplate(() => "fixture"), "sidechain the bass from the kick", chat)).toEqual({ kind: "noop", code, problem: "No appropriate routing edit." });
    expect(chat).toHaveBeenCalledOnce();
  });

});

it("maps every admitted convention sourced from the host rules to a finding id", async () => {
  const { COPILOT_RULE_FINDINGS } = await import("../src/node/copilot.ts");
  const { readFileSync } = await import("node:fs");
  const findings = JSON.parse(readFileSync(new URL("../src/node/surface/findings.json", import.meta.url), "utf8")) as Array<{ id: string; status: string; admission: string; evidence: { source: string } }>;
  const rules = findings.filter((f) => f.status === "CONVENTION" && f.admission === "admitted" && f.evidence.source.endsWith("copilot.ts")).map((f) => `finding::${f.id}`).sort();
  expect(Object.values(COPILOT_RULE_FINDINGS).sort()).toEqual(rules);
});

it("retains the rejected preview when the single repair is malformed", async () => {
  const commands = [{ op: "add_send", owner: { kind: "channel", id: "bass" }, bus: "missing" }];
  const chat = vi.fn().mockResolvedValueOnce({ content: JSON.stringify({ commands, explanation: "Send Bass." }) }).mockResolvedValueOnce({ content: "broken JSON" });
  expect(await propose(psyTemplate(() => "fixture"), "Bass op::add_send", chat)).toMatchObject({ kind: "withheld", proposal: { commands }, unresolved: ["track::bus:missing"] });
  expect(chat).toHaveBeenCalledTimes(2);
});
