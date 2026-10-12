import { beforeEach, describe, expect, it, vi } from "vitest";
import { cloudWorstUsd } from "../src/anthropic.ts";
import { cloudAskWorstUsd, planCloud, repairInput, runCloud, type CopilotChatFn } from "../src/copilot-cloud.ts";
import { budget } from "../src/config.ts";
import type { LocalChatInput } from "../src/local.ts";

const first: LocalChatInput = { messages: [{ role: "system", content: "x".repeat(9000) }, { role: "user", content: "Add Space" }], schema: { type: "object" }, maxTokens: 1400, temperature: 0.15 };
// Like propose: round one, then a repair round (the first prompt, the reply and a refusal note) when the reply is bad.
const asking = (replies: string[]) => async (chat: CopilotChatFn) => {
  const messages = [...first.messages];
  for (let round = 0; round < 2; round++) {
    try { await chat({ ...first, messages: structuredClone(messages) }); }
    catch (error) { return { problem: (error as Error).message, round }; }
    if (replies[round] === "ok") return { ok: true, round };
    messages.push({ role: "assistant", content: "y".repeat(3000) }, { role: "user", content: `The proposal was refused: ${"z".repeat(600)}\nFinding evidence: ${"f".repeat(300)}\nRepair it once using the same song and request.` });
  }
  return { problem: "gave up", round: 2 };
};
beforeEach(() => { budget.dailyUsd = 5; });

describe("cloud Copilot pricing covers both rounds", () => {
  it("the estimate is the first call plus the largest repair call", async () => {
    const plan = await planCloud(asking(["bad", "ok"]));
    if (plan.kind !== "estimate") throw new Error("expected an estimate");
    expect(plan.usd).toBe(cloudAskWorstUsd(first));
    expect(plan.usd!).toBeGreaterThan(cloudWorstUsd(first)! * 1.9);
  });
  it("a repair round stays within the confirmed total", async () => {
    const plan = await planCloud(asking(["bad", "ok"]));
    if (plan.kind !== "estimate") throw new Error("expected an estimate");
    const chat = vi.fn(async () => ({ content: "{}" }));
    const { result } = await runCloud(asking(["bad", "ok"]), chat, plan.usd!);
    expect(chat).toHaveBeenCalledTimes(2); expect(result).toMatchObject({ ok: true, round: 1 });
  });
  it("refuses a call that would pass the confirmed total, before it is made", async () => {
    const onlyFirst = cloudWorstUsd(first)!;
    const chat = vi.fn(async () => ({ content: "{}" }));
    const { result } = await runCloud(asking(["bad", "ok"]), chat, onlyFirst); // the old estimate: one call
    expect(chat).toHaveBeenCalledTimes(1); expect(result).toMatchObject({ round: 1 });
    expect((result as { problem: string }).problem).toContain("would pass");
  });
  it("the repair input never exceeds what propose builds", () => {
    const real = [...first.messages, { role: "assistant" as const, content: "y".repeat(3000) }, { role: "user" as const, content: `The proposal was refused: ${"z".repeat(600)}\nFinding evidence: ${"f".repeat(300)}\nRepair it once using the same song and request. Return a valid proposal, noop with a reason, or problem in plain words.` }];
    expect(cloudWorstUsd(repairInput(first))!).toBeGreaterThanOrEqual(cloudWorstUsd({ ...first, messages: real })!);
  });
});
