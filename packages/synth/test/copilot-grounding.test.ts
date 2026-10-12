import { describe, expect, it, vi } from "vitest";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";
import { buildCopilotContext, buildCopilotPrompt, propose } from "../src/node/copilot.ts";

describe("grounded Copilot integration (injected chat only)", () => {
  it("returns clarify candidates before calling the model", async () => {
    const chat = vi.fn(async () => { throw new Error("Chat must never run for an ungrounded request"); });
    const result = await propose(psyTemplate(() => "fixture"), "make the wobble faster", chat);
    expect(result).toMatchObject({ kind: "clarify", candidates: expect.any(Array) });
    if ("kind" in result) expect(result.candidates.length).toBeGreaterThan(0);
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
    expect(result).toMatchObject({ commands, receipt: { packedIds: expect.arrayContaining(["module::comp", "port::comp/key", "finding::sidechain-backwards-passes-validator"]) } });
    if ("text" in first) expect(result.receipt).toEqual(first.receipt);
    expect(chat).toHaveBeenCalledOnce();
  });
});
