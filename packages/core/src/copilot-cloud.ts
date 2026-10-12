// The Copilot's cloud option for the CLI and MCP: price the real packed prompt first, spend only after a yes.
// `propose` builds the prompt itself, so the estimate runs it with a chat that records the input and throws instead of
// calling anything. A result that needs no model (clarify, an oversized prompt) comes back as done and costs nothing.
import { cloudChat, cloudWorstUsd, CLOUD_COPILOT_MODEL } from "./anthropic.ts";
import { assertBudget, spentTotal } from "./ledger.ts";
import type { LocalChatInput, LocalReply } from "./local.ts";

export type CopilotChatFn = (input: LocalChatInput) => Promise<Pick<LocalReply, "content">>;
/** The cloud model has a 1M context; this is the prompt room `propose` packs for it (same as the server route). */
export const CLOUD_CONTEXT_TOKENS = 32_000;
export type CloudPlan<R> = { kind: "done"; result: R } | { kind: "estimate"; usd: number | null; model: string };

class Dry extends Error {}

export async function planCloud<R>(run: (chat: CopilotChatFn) => Promise<R>): Promise<CloudPlan<R>> {
  let seen: LocalChatInput | undefined;
  const result = await run(async (input) => { seen ??= input; throw new Dry("estimate only"); });
  if (!seen) return { kind: "done", result };
  return { kind: "estimate", usd: cloudWorstUsd(seen), model: CLOUD_COPILOT_MODEL };
}

/** Throws (plain words) when the price is unknown or today's cap would be crossed. Calls nothing. */
export function assertCloudBudget(plan: Extract<CloudPlan<unknown>, { kind: "estimate" }>) {
  assertBudget({ calls: 1, usd: plan.usd ?? 0, model: plan.model, unknownPrice: plan.usd === null });
}

/** Runs the real cloud chat and returns what the ledger recorded for it. */
export async function runCloud<R>(run: (chat: CopilotChatFn) => Promise<R>, chat: CopilotChatFn = cloudChat): Promise<{ result: R; recordedUsd: number }> {
  const before = spentTotal();
  const result = await run(chat);
  return { result, recordedUsd: Math.max(0, spentTotal() - before) };
}
