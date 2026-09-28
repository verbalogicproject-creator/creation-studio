// Lyria Studio as an MCP server (stdio), so Claude Code, Codex or any MCP client can make
// music inside whatever project it's working on:
//   claude mcp add lyria-studio -- ~/projects/lyria-studio/packages/mcp/bin/lyria-mcp
// Spending always goes through the budget: generate_music returns the price first unless
// confirm is true, and the daily cap still applies.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  assetPath, budget, estimate, exportAsset, findCue, getAsset, ledgerSummary, listAssets, makeLoop, MODELS, packs, PROFILES,
} from "@lyria-studio/core";
import { craftSpecs, cuePrompt, generateSmart, lint, renderPrompt } from "@lyria-studio/prompt";

const server = new McpServer({ name: "lyria-studio", version: "1.0.0" });
const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const json = (v: unknown) => text(JSON.stringify(v, null, 2));
const liveModels = Object.values(MODELS).filter((m) => !m.bestFor.startsWith("Documented, but not served"));

server.registerTool(
  "list_models",
  { description: "Lyria models with what each is best for, length, price per call and features." },
  async () => json(liveModels.map(({ id, name, kind, seconds, usdPerCall, timestamps, bestFor }) => ({ id, name, kind, seconds, usdPerCall, timestamps, bestFor }))),
);

server.registerTool(
  "list_presets",
  { description: "Preset packs (per project/use case) with ready cue prompts, e.g. parents/arrival." },
  async () => json(packs().map((p) => ({ pack: p.pack, label: p.label, rules: p.rules, cues: p.cues.map((c) => ({ ref: `${p.pack}/${c.id}`, title: c.title, model: c.model, brief: c.brief })) }))),
);

server.registerTool(
  "craft_prompt",
  {
    description: "Turn a plain brief into 1-5 Lyria prompts following Google's guidance (genre, instruments, BPM, key, mood, structure), with lint results. Free (no Lyria call).",
    inputSchema: {
      brief: z.string().describe("What the music is for and how it should feel"),
      model: z.string().default("lyria-3-clip-preview"),
      variants: z.number().int().min(1).max(5).default(3),
      pack: z.string().optional().describe("Apply a preset pack's rules, e.g. 'parents'"),
      loop: z.boolean().default(false).describe("Must loop seamlessly"),
    },
  },
  async ({ brief, model, variants, pack, loop }) => {
    const p = pack ? packs().find((x) => x.pack === pack) : undefined;
    const specs = await craftSpecs(brief, { variants, pack: p, loop });
    return json(specs.map((s) => ({ title: s.title, bpm: s.bpm, key: s.key, prompt: renderPrompt(s, model), lint: lint(renderPrompt(s, model), model, { instrumental: s.instrumental }) })));
  },
);

server.registerTool(
  "generate_music",
  {
    description: `Generate takes with Lyria and store them in the library. Costs money: without confirm=true it only returns the price. Daily cap $${budget.dailyUsd}. If Google's filter blocks a harmless prompt, it is rewritten in musical terms and retried.`,
    inputSchema: {
      prompt: z.string().optional().describe("Lyria prompt (or use preset)"),
      preset: z.string().optional().describe("pack/cue, e.g. parents/arrival"),
      model: z.string().optional().describe("Default: the cue's model, or lyria-3-clip-preview"),
      takes: z.number().int().min(1).max(4).default(1),
      project: z.string().optional(),
      title: z.string().optional(),
      images: z.array(z.string()).optional().describe("Paths of up to 10 reference images to inspire the music"),
      confirm: z.boolean().default(false).describe("Set true to actually spend"),
    },
  },
  async (a) => {
    let prompt = a.prompt;
    let model = a.model;
    let meta: { project?: string; cue?: string; preset?: string; title?: string; brief?: string } = {};
    if (a.preset) {
      const { pack, cue } = findCue(a.preset);
      prompt ??= cuePrompt(pack, cue);
      model ??= cue.model === "pro" ? "lyria-3.5" : "lyria-3-clip-preview";
      meta = { project: pack.pack, cue: cue.id, preset: a.preset, title: cue.title, brief: cue.brief };
    }
    if (!prompt) return text("Give a prompt or a preset.");
    model ??= "lyria-3-clip-preview";
    const est = estimate(model, a.takes);
    if (!a.confirm) return text(`This would make ${a.takes} take(s) with ${model} for $${est.usd.toFixed(2)} ($${Math.max(0, budget.dailyUsd - ledgerSummary().today).toFixed(2)} left today). Call again with confirm=true to generate.`);
    const r = await generateSmart(
      { model, prompt, takes: a.takes, images: a.images?.map((path) => ({ path })), project: a.project ?? meta.project, cue: meta.cue, preset: meta.preset, title: a.title ?? meta.title, brief: meta.brief, confirmed: true },
      { fallbackModel: "lyria-3-clip-preview" },
    );
    return json({ notes: r.notes, errors: r.errors, takes: r.assets.map((x) => ({ id: x.id, title: x.title, model: x.model, seconds: x.duration, lufs: x.loudness, file: assetPath(x) })) });
  },
);

server.registerTool(
  "search_library",
  {
    description: "Find takes in the library by text (title, prompt, brief), project or cue.",
    inputSchema: { query: z.string().optional(), project: z.string().optional(), cue: z.string().optional(), kept: z.boolean().optional(), limit: z.number().int().max(100).default(20) },
  },
  async ({ query, project, cue, kept, limit }) =>
    json(listAssets({ text: query, project, cue, favorite: kept, limit }).map((x) => ({ id: x.id, title: x.title, model: x.model, seconds: x.duration, project: x.project, cue: x.cue, rating: x.rating, kept: x.favorite, prompt: x.prompt.slice(0, 200) }))),
);

server.registerTool(
  "get_asset",
  { description: "Full details of one take, including prompt, analysis and file path.", inputSchema: { id: z.string() } },
  async ({ id }) => {
    const x = getAsset(id);
    return x ? json({ ...x, file: assetPath(x) }) : text(`No take ${id}.`);
  },
);

server.registerTool(
  "make_loop",
  { description: "Make a seamless-loop WAV from a take (the end crossfades into the start).", inputSchema: { id: z.string(), crossfade: z.number().min(0.2).max(8).default(2) } },
  async ({ id, crossfade }) => {
    const x = getAsset(id);
    if (!x) return text(`No take ${id}.`);
    return json({ file: await makeLoop(assetPath(x), crossfade) });
  },
);

server.registerTool(
  "export_asset",
  {
    description: `Export a take into a project folder, processed by a profile (${Object.keys(PROFILES).join(", ")}), with a provenance JSON beside it.`,
    inputSchema: { id: z.string(), to: z.string().describe("Folder or file path in the calling project"), profile: z.enum(Object.keys(PROFILES) as [string, ...string[]]).default("web"), loop: z.number().optional().describe("Seconds of loop crossfade"), name: z.string().optional() },
  },
  async ({ id, to, profile, loop, name }) => json(await exportAsset(id, { to, profile, loop, name })),
);

server.registerTool("cost_status", { description: "Spending today and in total, against the daily cap." }, async () => json(ledgerSummary()));

await server.connect(new StdioServerTransport());
