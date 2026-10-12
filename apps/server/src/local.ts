// Mounted under /api after the shared Origin and device/token guards.
import { Hono } from "hono";
import { z } from "zod";
import { cloudChat, localChat, localHealth } from "@creation-studio/core";
import { getSong, propose, type CopilotContext } from "@creation-studio/synth/node";

export const localRoutes = new Hono();
const ChatBody = z.object({
  messages: z.array(z.object({ role: z.enum(["system", "user", "assistant"]), content: z.string().max(24000) }).strict()).min(1).max(16),
  schema: z.record(z.unknown()).optional(), maxTokens: z.number().int().min(1).max(4096), temperature: z.number().min(0).max(2),
}).strict();
const SagId = z.string().min(1).max(240);
// `provider: "cloud"` is Claude Haiku 5.5 and spends (about $0.001 an ask); POST only, from the user's Propose click.
export const CopilotBody = z.object({
  request: z.string().trim().min(1).max(1200), baseRevision: z.number().int().min(0), provider: z.enum(["local", "cloud"]).optional(),
  context: z.object({ focusedWindow: SagId.optional(), openWindows: z.array(SagId).max(40).optional(), selection: z.array(SagId).max(40).optional() }).strict().optional(),
}).strict();
// Transport seam only: the coordinator adds this optional fourth argument to SG2's propose.
const proposeWithContext: (song: Parameters<typeof propose>[0], request: string, chat: Parameters<typeof propose>[2], context?: CopilotContext) => ReturnType<typeof propose> = propose;
localRoutes.get("/local/health", async (c) => c.json(await localHealth()));
localRoutes.post("/local/chat", async (c) => {
  const body = ChatBody.safeParse(await c.req.json().catch(() => undefined));
  if (!body.success) return c.json({ error: "Send messages, optional schema, maxTokens (1–4096), and temperature (0–2)." }, 422);
  if (Math.ceil(body.data.messages.reduce((n, m) => n + m.content.length, 0) / 3) + body.data.maxTokens > 7900 || JSON.stringify(body.data.schema ?? {}).length > 24000) return c.json({ error: "The request is too large for the local model's 8k context." }, 422);
  try { return c.json(await localChat(body.data)); }
  catch (error) { return c.json({ error: error instanceof Error ? error.message : "The local model could not answer." }, 503); }
});
localRoutes.post("/songs/:id/copilot", async (c) => {
  const id = c.req.param("id");
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(id)) return c.json({ error: "That is not a song id." }, 404);
  const body = CopilotBody.safeParse(await c.req.json().catch(() => undefined));
  if (!body.success) {
    // Name the real problem: a page newer than the server sends fields this server does not know yet.
    const issue = body.error.issues[0];
    const error = issue?.code === "unrecognized_keys" ? `This server does not accept ${issue.keys.join(", ")} yet. Restart the studio server, then reload the page.`
      : issue?.path[0] === "request" ? "Write the request in 1–1200 characters."
      : `Send {request, baseRevision, provider?, context?}: ${issue?.path.join(".") || "body"} is not valid.`;
    return c.json({ error }, 422);
  }
  let song;
  try { song = getSong(id); }
  catch (error) {
    if (error instanceof Error && /^No song /.test(error.message)) return c.json({ error: error.message }, 404);
    throw error;
  }
  if (song.revision !== body.data.baseRevision) return c.json({ error: "The song changed. Wait for it to save, then propose again.", current: song.revision }, 409);
  const result = await proposeWithContext(song, body.data.request, body.data.provider === "cloud" ? cloudChat : localChat, body.data.context);
  // A slow model can finish after an edit from another client; the preview still carries its original revision.
  return c.json({ ...result, baseRevision: song.revision });
});
