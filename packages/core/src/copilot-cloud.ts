// The Copilot's cloud option for the CLI and MCP: price the real packed prompt first, spend only after a yes.
// `propose` builds the prompt itself, so the estimate runs it with a chat that records the input and throws instead of
// calling anything. A result that needs no model (clarify, an oversized prompt) comes back as done and costs nothing.
// `propose` may call the model twice (the repair round after an invalid proposal), so the estimate prices both rounds
// and `runCloud` refuses any call that would carry the spend past the total the user confirmed.
import { cloudChat, cloudWorstUsd, CLOUD_COPILOT_MODEL } from "./anthropic.ts";
import { assertBudget, spentTotal } from "./ledger.ts";
import type { LocalChatInput, LocalReply } from "./local.ts";

export type CopilotChatFn = (input: LocalChatInput) => Promise<Pick<LocalReply, "content">>;
/** The cloud model has a 1M context; this is the prompt room `propose` packs for it (same as the server route). */
export const CLOUD_CONTEXT_TOKENS = 32_000;
export type CloudPlan<R> = { kind: "done"; result: R } | { kind: "estimate"; usd: number | null; model: string };

class Dry extends Error {}

/** The repair round's input, at its largest: the first prompt, the model's echoed reply (propose keeps at most 3000
 * characters of it) and the refusal note (a reason of at most 600 characters, finding ids and the fixed wording). */
export function repairInput(first: LocalChatInput): LocalChatInput {
  return { ...first, messages: [...first.messages, { role: "assistant", content: "x".repeat(3000) }, { role: "user", content: "x".repeat(2000) }] };
}
/** Both rounds' worst case, or null when the price is unknown. */
export function cloudAskWorstUsd(first: LocalChatInput): number | null {
  const a = cloudWorstUsd(first), b = cloudWorstUsd(repairInput(first));
  return a === null || b === null ? null : a + b;
}

export async function planCloud<R>(run: (chat: CopilotChatFn) => Promise<R>): Promise<CloudPlan<R>> {
  let seen: LocalChatInput | undefined;
  const result = await run(async (input) => { seen ??= input; throw new Dry("estimate only"); });
  if (!seen) return { kind: "done", result };
  return { kind: "estimate", usd: cloudAskWorstUsd(seen), model: CLOUD_COPILOT_MODEL };
}

/** Throws (plain words) when the price is unknown or today's cap would be crossed. Calls nothing. */
export function assertCloudBudget(plan: Extract<CloudPlan<unknown>, { kind: "estimate" }>) {
  assertBudget({ calls: 1, usd: plan.usd ?? 0, model: plan.model, unknownPrice: plan.usd === null });
}

/** A chat that refuses (before any call) one that would carry the reserved worst cases past `confirmedUsd`. */
export function cappedChat(chat: CopilotChatFn, confirmedUsd: number): CopilotChatFn {
  let reserved = 0;
  return async (input) => {
    const worst = cloudWorstUsd(input);
    if (worst === null) throw new Error("The cloud price is unknown, so the model was not called.");
    if (reserved + worst > confirmedUsd + 1e-9) throw new Error(`A second model call would pass the $${confirmedUsd.toFixed(4)} you confirmed, so it was not made.`);
    reserved += worst;
    return chat(input);
  };
}

/** Runs the real cloud chat, never past the confirmed total, and returns what the ledger recorded for it. */
export async function runCloud<R>(run: (chat: CopilotChatFn) => Promise<R>, chat: CopilotChatFn = cloudChat, confirmedUsd: number): Promise<{ result: R; recordedUsd: number }> {
  const before = spentTotal();
  const result = await run(cappedChat(chat, confirmedUsd));
  return { result, recordedUsd: Math.max(0, spentTotal() - before) };
}
