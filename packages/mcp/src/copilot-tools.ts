import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export function registerCopilotTools(server: McpServer, { json }: { json: (data: unknown) => { content: { type: "text"; text: string }[] } }) {
  server.registerTool("copilot_propose", {
    description: "Propose routing and cable edits in plain words using the local model. Validated preview only; never applies. provider=local (default) is free; provider=cloud (Claude Haiku 5.5) costs about $0.001 an ask: without confirm=true it only returns the estimate and spends nothing.",
    inputSchema: { id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/), request: z.string().trim().min(1).max(1200), provider: z.enum(["local", "cloud"]).default("local"), confirm: z.boolean().default(false).describe("Set true to actually spend on a cloud ask") },
  }, async ({ id, request, provider, confirm }) => {
    const { getSong, propose } = await import("@creation-studio/synth/node");
    const core = await import("@creation-studio/core");
    const song = getSong(id);
    if (provider !== "cloud") return json({ ...await propose(song, request, core.localChat), baseRevision: song.revision });
    const run = (chat: Parameters<typeof propose>[2]) => propose(song, request, chat, { contextTokens: core.CLOUD_CONTEXT_TOKENS });
    const plan = await core.planCloud(run);
    if (plan.kind === "done") return json({ ...plan.result, baseRevision: song.revision }); // needed no model: nothing spent
    core.assertCloudBudget(plan);
    if (!confirm) return json({ spent: false, provider, model: plan.model, estimateUsd: plan.usd, message: `This would ask ${plan.model} for at most $${plan.usd === null ? "?" : plan.usd.toFixed(4)} (up to two model calls: the second is a repair after an invalid proposal). Call again with confirm=true to spend it.`, baseRevision: song.revision });
    const { result, recordedUsd } = await core.runCloud(run, core.cloudChat, plan.usd ?? 0);
    return json({ ...result, baseRevision: song.revision, spent: true, recordedUsd });
  });
}
