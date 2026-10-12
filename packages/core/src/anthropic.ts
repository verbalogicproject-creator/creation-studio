// Claude through the Anthropic Messages API, for the Copilot's cloud option. Follows the Haiku 5.5 migration guide
// (platform.claude.com, read 2026-10-12): no temperature/top_p/top_k (any non-default value is a 400), no assistant
// prefill, blocks read by type, `refusal` and `model_context_window_exceeded` handled. A forced named tool is accepted;
// the reply then starts with the tool call and skips adaptive thinking, which suits a fast JSON routing answer. Same input and reply as the local helper,
// so `propose` takes either. Paid: every call reserves its worst case in the ledger first (billedCall), then settles to
// the response's token usage. The key stays on the server. The Messages API has no `store` flag (OpenAI's); API data is
// not used for training by default.
import { anthropicKey } from "./config.ts";
import { billedCall } from "./ledger.ts";
import type { LocalChatInput, LocalReply } from "./local.ts";
import { tokenUsd } from "./prices.ts";

export const CLOUD_COPILOT_MODEL = "claude-haiku-5-5";
const API = "https://api.anthropic.com/v1/messages";

/** The most a call can cost: its prompt (about 3 characters a token, rounded up generously) plus every output token. */
export function cloudWorstUsd(input: LocalChatInput, model = CLOUD_COPILOT_MODEL): number | null {
  const chars = input.messages.reduce((n, m) => n + m.content.length, 0) + JSON.stringify(input.schema ?? {}).length;
  return tokenUsd(model, { input: Math.ceil(chars / 2) + 1000, output: input.maxTokens });
}

/** A tool's input must be an object. Any other schema (the Copilot's is `anyOf`) is wrapped as `{ answer }`; `$defs`
 * stays at the root so every `#/$defs/...` reference still resolves. */
export function toolSchema(schema: Record<string, unknown>): { schema: Record<string, unknown>; wrapped: boolean } {
  if (schema.type === "object") return { schema, wrapped: false };
  const { $defs, definitions, ...answer } = schema;
  return { wrapped: true, schema: { type: "object", properties: { answer }, required: ["answer"], ...($defs ? { $defs } : {}), ...(definitions ? { definitions } : {}) } };
}

/** Builds the request body. A schema becomes one forced tool, so the answer is always JSON of that shape. */
export function cloudBody(input: LocalChatInput, model = CLOUD_COPILOT_MODEL) {
  const system = input.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const messages = input.messages.filter((m) => m.role !== "system").map(({ role, content }) => ({ role, content }));
  return {
    // `input.temperature` is the local model's setting; Haiku 5.5 rejects any non-default value, so it is not sent.
    model, max_tokens: input.maxTokens, messages,
    ...(system ? { system } : {}),
    ...(input.schema ? { tools: [{ name: "answer", description: "Give the answer in this exact shape.", input_schema: toolSchema(input.schema).schema }], tool_choice: { type: "tool", name: "answer" } } : {}),
  };
}

type Reply = { content?: { type: string; text?: string; input?: unknown }[]; stop_reason?: string; model?: string; usage?: { input_tokens?: number; output_tokens?: number } };

/** Reads the answer: the forced tool's input as JSON text, or the text blocks. */
export function cloudContent(data: Reply, wantJson: boolean, wrapped = false): string {
  if (data.stop_reason === "max_tokens") throw new Error("The cloud model ran out of answer room. Try a shorter request.");
  if (data.stop_reason === "refusal") throw new Error("The cloud model declined this request. Reword it as a routing or cable edit.");
  if (data.stop_reason === "model_context_window_exceeded") throw new Error("The song is too large for the cloud model's context.");
  if (wantJson) {
    const tool = data.content?.find((b) => b.type === "tool_use");
    if (!tool || typeof tool.input !== "object") throw new Error("The cloud model did not answer in the expected shape.");
    const input = tool.input as Record<string, unknown>;
    if (wrapped && !("answer" in input)) throw new Error("The cloud model did not answer in the expected shape.");
    return JSON.stringify(wrapped ? input.answer : input);
  }
  const text = (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
  if (!text) throw new Error("The cloud model returned an empty answer.");
  return text;
}

/** The cost of a reply's usage, or undefined when the reply carried no usage (the reservation then stands). */
function usdOf(model: string, usage: { prompt_tokens?: number; completion_tokens?: number } | undefined): number | undefined {
  if (usage?.prompt_tokens === undefined && usage?.completion_tokens === undefined) return undefined;
  return tokenUsd(model, { input: usage.prompt_tokens, output: usage.completion_tokens }) ?? undefined;
}
/** Provider error text, shortened and with anything key-shaped masked, before it reaches a response or the ledger. */
const redact = (text: string) => text.replace(/sk-ant-[A-Za-z0-9_-]+/g, "[key]").replace(/[A-Za-z0-9_-]{40,}/g, "[redacted]").slice(0, 200);

export async function cloudChat(input: LocalChatInput, model = CLOUD_COPILOT_MODEL): Promise<LocalReply> {
  if (!Number.isInteger(input.maxTokens) || input.maxTokens < 1 || input.maxTokens > 4096 || !input.messages.length) {
    throw new Error("Give the cloud model messages and 1–4096 output tokens.");
  }
  if (input.messages.at(-1)?.role !== "user") throw new Error("The cloud model needs the conversation to end with a user turn (no prefill).");
  const key = anthropicKey();
  return billedCall({ model, usd: cloudWorstUsd(input, model), note: "provider=anthropic; Copilot" }, async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const response = await fetch(API, {
        method: "POST", redirect: "error", signal: controller.signal,
        headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify(cloudBody(input, model)),
      });
      const data = await response.json().catch(() => ({})) as Reply & { error?: { message?: string } };
      // A 4xx is refused and not billed; billedCall reads `status`. Never echo headers (the key).
      if (!response.ok) throw Object.assign(new Error(`The cloud model refused the call (${response.status}): ${redact(data.error?.message ?? "no reason given")}`), { status: response.status });
      const usage = { prompt_tokens: data.usage?.input_tokens, completion_tokens: data.usage?.output_tokens };
      // A 200 is billed even when its answer is unusable (refusal, max_tokens, context exceeded): settle to its usage.
      try { return { content: cloudContent(data, !!input.schema, !!input.schema && toolSchema(input.schema).wrapped), model: data.model ?? model, usage }; }
      catch (error) { throw Object.assign(error as Error, { settledUsd: usdOf(model, usage) }); }
    } catch (error) {
      if ((error as Error).name === "AbortError") throw new Error("The cloud model took too long (60 seconds).");
      throw error;
    } finally { clearTimeout(timer); }
  }, (r) => ({ usd: usdOf(model, r.usage), note: `provider=anthropic; Copilot; ${r.usage?.prompt_tokens ?? "?"} in, ${r.usage?.completion_tokens ?? "?"} out` }));
}
