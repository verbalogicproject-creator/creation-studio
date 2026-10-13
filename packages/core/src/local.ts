// The separately started llama.cpp helper. No cloud client, key or budget reservation.
import { record } from "./ledger.ts";
export { recordLocal, type LocalGeneration } from "./localgen.ts";

export const LOCAL_START = "~/Desktop/codex/my_project/ai-llm/scripts/serve-qwen.sh iq4";
export type LocalMessage = { role: "system" | "user" | "assistant"; content: string };
export type LocalChatInput = { messages: LocalMessage[]; schema?: Record<string, unknown>; maxTokens: number; temperature: number };
export type LocalReply = { content: string; model: string; usage?: { prompt_tokens?: number; completion_tokens?: number } };
export type LocalHealth = { state: "on" | "off" | "busy"; reason?: string; start: string };

const baseURL = () => {
  const url = new URL(process.env.STUDIO_LOCAL_LLM ?? "http://127.0.0.1:8080");
  if (url.protocol !== "http:" || !["127.0.0.1", "[::1]"].includes(url.hostname) || url.username || url.password || url.search || url.hash) {
    throw new Error("STUDIO_LOCAL_LLM must be an HTTP loopback address for the local helper.");
  }
  return url.href.replace(/\/$/, "");
};
let pending = 0;
let waiting = 0;
let localGate: (() => Promise<() => void>) | undefined;
/** The server installs the GPU broker; other consumers keep the original no-op gate. */
export function setLocalGate(acquire: () => Promise<() => void>): void {
  localGate = acquire;
}
const down = () => `The local model is not running or could not be reached. Start it in a terminal: ${LOCAL_START}`;

// The deadline includes consuming the response body, not only receiving its headers.
async function request<T>(route: string, init: RequestInit, timeoutMs: number, read: (response: Response) => Promise<T>): Promise<T> {
  const url = baseURL();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`The local model took too long (${timeoutMs / 1000} seconds). Try a shorter request, or check the helper terminal.`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([fetch(`${url}${route}`, { ...init, signal: controller.signal, redirect: "error" }).then(read), deadline]);
  } catch (error) {
    if (error instanceof TypeError) throw new Error(down());
    throw error;
  } finally {
    clearTimeout(timer!);
  }
}

export async function localHealth(): Promise<LocalHealth> {
  if (pending) return { state: "busy", reason: waiting ? "Waiting for the GPU for Qwen. Finish GPU jobs or resume loads with studio gpu resume." : "The local model is answering a request.", start: LOCAL_START };
  try {
    return await request("/health", {}, 2000, async (response) => {
      if (response.ok) return { state: "on", start: LOCAL_START };
      const data = await response.json().catch(() => ({})) as { error?: { message?: string } };
      const reason = data.error?.message ?? `The helper answered ${response.status}. It may still be loading.`;
      return { state: "off", reason, start: LOCAL_START };
    });
  } catch (error) {
    return { state: "off", reason: error instanceof Error ? error.message : down(), start: LOCAL_START };
  }
}

export async function localChat(input: LocalChatInput): Promise<LocalReply> {
  if (!Number.isInteger(input.maxTokens) || input.maxTokens < 1 || input.maxTokens > 4096 || !Number.isFinite(input.temperature) || input.temperature < 0 || input.temperature > 2 || !input.messages.length) {
    throw new Error("Give the local model messages, 1–4096 output tokens and a temperature between 0 and 2.");
  }
  // Check configuration before recording an attempted call; never follow a redirect to a cloud API.
  baseURL();
  pending++;
  let release: (() => void) | undefined;
  let attempted = false;
  try {
    if (localGate) {
      waiting++;
      try { release = await localGate(); } finally { waiting--; }
    }
    attempted = true;
    return await request("/v1/chat/completions", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "local", messages: input.messages, max_tokens: input.maxTokens, temperature: input.temperature,
        stream: false, chat_template_kwargs: { enable_thinking: false },
        ...(input.schema ? { response_format: { type: "json_schema", json_schema: { schema: input.schema } } } : {}),
      }),
    }, 90_000, async (response) => {
      if (!response.ok) throw new Error(`The local model refused the call (${response.status}). Check its terminal. ${response.status === 503 ? down() : ""}`);
      const data = await response.json() as { choices?: { message?: { content?: unknown }; finish_reason?: string }[]; model?: string; usage?: LocalReply["usage"] };
      const choice = data.choices?.[0];
      if (typeof choice?.message?.content !== "string" || choice.finish_reason === "length") throw new Error("The local model returned an empty or unfinished answer. Try a shorter request.");
      return { content: choice.message.content, model: data.model ?? "local", usage: data.usage };
    });
  } finally {
    pending--;
    release?.();
    if (attempted) record("local", 0, undefined, "provider=local; llama.cpp chat; $0 (attempt, including failures)");
  }
}
