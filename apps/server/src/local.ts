// Mounted under /api after the shared Origin and device/token guards.
import { Hono, type Context } from "hono";
import { z } from "zod";
import { assertCloudBudget, CLOUD_CONTEXT_TOKENS, cloudChat, localChat, localHealth, planCloud, runCloud } from "@creation-studio/core";
import { getSong, propose } from "@creation-studio/synth/node";

export const localRoutes = new Hono();
const ChatBody = z.object({
  messages: z.array(z.object({ role: z.enum(["system", "user", "assistant"]), content: z.string().max(24000) }).strict()).min(1).max(16),
  schema: z.record(z.unknown()).optional(), maxTokens: z.number().int().min(1).max(4096), temperature: z.number().min(0).max(2),
}).strict();
const SagId = z.string().min(1).max(240);
// `provider: "cloud"` is Claude Haiku 5.5 and spends (about $0.001 an ask); POST only, from the user's Propose click.
export const CopilotBody = z.object({
  request: z.string().trim().min(1).max(1200), baseRevision: z.number().int().min(0), provider: z.enum(["local", "cloud"]).optional(),
  /** A cloud ask carries the price the user was shown (from /copilot/estimate); the server holds the spend to it. */
  confirmUsd: z.number().min(0).max(10).optional(),
  context: z.object({ focusedWindow: SagId.optional(), openWindows: z.array(SagId).max(40).optional(), selection: z.array(SagId).max(40).optional() }).strict().optional(),
}).strict();
localRoutes.get("/local/health", async (c) => c.json(await localHealth()));
localRoutes.post("/local/chat", async (c) => {
  const body = ChatBody.safeParse(await c.req.json().catch(() => undefined));
  if (!body.success) return c.json({ error: "Send messages, optional schema, maxTokens (1–4096), and temperature (0–2)." }, 422);
  if (Math.ceil(body.data.messages.reduce((n, m) => n + m.content.length, 0) / 3) + body.data.maxTokens > 7900 || JSON.stringify(body.data.schema ?? {}).length > 24000) return c.json({ error: "The request is too large for the local model's 8k context." }, 422);
  try { return c.json(await localChat(body.data)); }
  catch (error) { return c.json({ error: error instanceof Error ? error.message : "The local model could not answer." }, 503); }
});
function copilotRequest(c: Context, body: unknown) {
  const id = c.req.param("id") ?? "";
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(id)) return { fail: c.json({ error: "That is not a song id." }, 404) };
  const parsed = CopilotBody.safeParse(body);
  if (!parsed.success) {
    // Name the real problem: a page newer than the server sends fields this server does not know yet.
    const issue = parsed.error.issues[0];
    const error = issue?.code === "unrecognized_keys" ? `This server does not accept ${issue.keys.join(", ")} yet. Restart the studio server, then reload the page.`
      : issue?.path[0] === "request" ? "Write the request in 1–1200 characters."
      : `Send {request, baseRevision, provider?, context?}: ${issue?.path.join(".") || "body"} is not valid.`;
    return { fail: c.json({ error }, 422) };
  }
  let song;
  try { song = getSong(id); }
  catch (error) {
    if (error instanceof Error && /^No song /.test(error.message)) return { fail: c.json({ error: error.message }, 404) };
    throw error;
  }
  if (song.revision !== parsed.data.baseRevision) return { fail: c.json({ error: "The song changed. Wait for it to save, then propose again.", current: song.revision }, 409) };
  return { song, body: parsed.data };
}
// The price of a cloud ask, before any call: the packed prompt of both rounds (the repair round included). Spends nothing.
localRoutes.post("/songs/:id/copilot/estimate", async (c) => {
  const r = copilotRequest(c, await c.req.json().catch(() => undefined));
  if ("fail" in r) return r.fail;
  const plan = await planCloud((chat) => propose(r.song, r.body.request, chat, { context: r.body.context, contextTokens: CLOUD_CONTEXT_TOKENS }));
  if (plan.kind === "done") return c.json({ spends: false, usd: 0, baseRevision: r.song.revision });
  return c.json({ spends: true, usd: plan.usd, model: plan.model, baseRevision: r.song.revision });
});
localRoutes.post("/songs/:id/copilot", async (c) => {
  const r = copilotRequest(c, await c.req.json().catch(() => undefined));
  if ("fail" in r) return r.fail;
  const { song, body } = r;
  if (body.provider !== "cloud") {
    const result = await propose(song, body.request, localChat, { context: body.context, contextTokens: 7900 });
    return c.json({ ...result, baseRevision: song.revision });
  }
  // The cloud model has a 1M context; 32k keeps an ask near a tenth of a cent while leaving the local 8k guard intact.
  // The ask must carry the price the user was shown; the server recomputes it and holds the spend to it (both rounds).
  if (body.confirmUsd === undefined) return c.json({ error: "A cloud ask needs the price you confirmed. Reload the page, then ask again." }, 422);
  const run = (chat: Parameters<typeof propose>[2]) => propose(song, body.request, chat, { context: body.context, contextTokens: CLOUD_CONTEXT_TOKENS });
  const plan = await planCloud(run);
  if (plan.kind === "done") return c.json({ ...plan.result, baseRevision: song.revision });
  if (plan.usd === null || plan.usd > body.confirmUsd + 1e-9) return c.json({ error: `This ask now costs ${plan.usd === null ? "an unknown price" : `up to $${plan.usd.toFixed(4)}`}, more than the $${body.confirmUsd.toFixed(4)} you confirmed. Ask again to see the new price.` }, 409);
  try { assertCloudBudget(plan); }
  catch (error) { return c.json({ error: error instanceof Error ? error.message : "Today's budget does not cover this ask." }, 402); }
  const { result } = await runCloud(run, cloudChat, plan.usd);
  // A slow model can finish after an edit from another client; the preview still carries its original revision.
  return c.json({ ...result, baseRevision: song.revision });
});
