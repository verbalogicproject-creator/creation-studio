// Creation Studio server app: the JSON API, job progress (SSE), audio streaming and the RealTime
// relay. The API key stays here. By default only this device may call it; set STUDIO_TOKEN
// (and STUDIO_HOST=0.0.0.0) to deploy it behind a bearer token. This file only builds the Hono
// app; index.ts opens the listener, so tests can import the real app without starting a server.
import fs from "node:fs";
import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { createNodeWebSocket } from "@hono/node-ws";
import { Hono, type Context, type Next } from "hono";
import { streamSSE } from "hono/streaming";
import {
  assetPath, budget, deleteAsset, discoverModels, estimate, exportAsset, getAsset, ledgerSummary, listAssets, makeLoop,
  dataDir, embeddingUsd, MODELS, packs, peaks, PROFILES, projects, repoRoot, SCALES, tokenUsd, updateAsset,
} from "@creation-studio/core";
import { craftSpecs, cuePrompt, lint, renderPrompt, renderRealtime, TEXT_MODEL } from "@creation-studio/prompt";
import { describe as describeTake, indexLibrary, judge, pendingIndex, revisePrompt, sectionLoop, semanticSearch, transcribe } from "@creation-studio/labs";
import { credits, deleteProject, getProject, importSfx, listProjects, newProject, redo, render, saveProject, searchSfx, slices, undo, type Project } from "@creation-studio/edit";
import { jobStream, startJob } from "./jobs.ts";
import { registerBridge } from "./bridge.ts";
import { originGuard, parseAllowedOrigins } from "./origin-guard.ts";
import { realtimeSocket } from "./realtime.ts";
import { renderJobRoutes } from "./render-jobs.ts";
import { midiRoutes } from "./midi.ts";
import { songRoutes } from "./synth.ts";
import { kitRoutes } from "./kits.ts";
import { packRoutes } from "./packs.ts";
import { sampleRoutes } from "./samples.ts";
import { wavetableRoutes } from "./wavetables.ts";
import { soundRoutes } from "./sounds.ts";
import { templateRoutes } from "./templates.ts";
import { localRoutes } from "./local.ts";
import { findingsRoutes } from "./findings.ts";
import { surfaceRoutes } from "./surface.ts";
import { canvasRoutes } from "./canvas.ts";
import { earsRoutes } from "./ears.ts";
import { gpuRoutes } from "./gpu.ts";
import { stemsRoutes } from "./stems.ts";
import { grooveRoutes } from "./groove.ts";
import { oracleRoutes } from "./oracle.ts";
import { conformRoutes } from "./conform.ts";

const TOKEN = process.env.STUDIO_TOKEN;
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

export const app = new Hono();
export const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });

// Access 1: which web pages may call. A page on another site, open in the same browser, reaches
// 127.0.0.1 from this device (simple POSTs need no preflight and WebSockets have no CORS), and a
// DNS name can rebind to it. Refused here, before any handler, on every /api/* route including the
// RealTime WebSocket upgrade. Requests without an Origin (curl, CLI, MCP, the parents proxy) pass.
app.use("/api/*", originGuard({ tokenSet: Boolean(TOKEN), allowedOrigins: parseAllowedOrigins(process.env.STUDIO_ALLOWED_ORIGINS) }));

// Access 2: loopback only, unless a token is configured (deployment).
app.use("/api/*", async (c, next) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ip = (c.env as any)?.incoming?.socket?.remoteAddress ?? "";
  if (TOKEN) {
    const auth = c.req.header("authorization") ?? `Bearer ${c.req.query("token") ?? ""}`;
    if (auth !== `Bearer ${TOKEN}`) return c.json({ error: "Sign in with the studio token." }, 401);
  } else if (!LOOPBACK.has(ip)) {
    return c.json({ error: "Creation Studio only accepts requests from this device. Set STUDIO_TOKEN to allow others." }, 403);
  }
  await next();
});

app.onError((err, c) => c.json({ error: err.message }, 400));

app.get("/api/models", async (c) => {
  const discovery = await discoverModels().catch(() => null);
  return c.json({ models: Object.values(MODELS), discovery, scales: SCALES, profiles: Object.values(PROFILES), budget });
});

app.get("/api/presets", (c) => c.json(packs().map((p) => ({ ...p, cues: p.cues.map((cue) => ({ ...cue, prompt: cuePrompt(p, cue) })) }))));
app.get("/api/projects", (c) => c.json(projects()));

app.post("/api/prompt/craft", async (c) => {
  const b = await c.req.json<{ brief: string; variants?: number; model?: string; pack?: string; loop?: boolean; lengthSeconds?: number }>();
  const model = b.model ?? "lyria-3-clip-preview";
  const pack = b.pack ? packs().find((p) => p.pack === b.pack) : undefined;
  const specs = await craftSpecs(b.brief, { variants: b.variants, pack, loop: b.loop, lengthSeconds: b.lengthSeconds });
  return c.json(specs.map((spec) => {
    const prompt = renderPrompt(spec, model);
    return { spec, prompt, realtime: renderRealtime(spec), lint: lint(prompt, model, { instrumental: spec.instrumental }) };
  }));
});

app.post("/api/prompt/lint", async (c) => {
  const b = await c.req.json<{ prompt: string; model: string }>();
  return c.json(lint(b.prompt, b.model, { instrumental: /instrumental/i.test(b.prompt) }));
});

app.post("/api/estimate", async (c) => {
  const b = await c.req.json<{ model?: string; takes?: number; operation?: "prompt" | "search"; text?: string; pack?: string }>();
  let e;
  if (b.operation === "prompt" || b.operation === "search") {
    const model = b.operation === "prompt" ? TEXT_MODEL : "gemini-embedding-2";
    const rules = b.pack ? packs().find((p) => p.pack === b.pack)?.rules?.guidance ?? "" : "";
    // Prompt writing reserves 8,000 output tokens. Allow for its guide, schema and project rules;
    // the billed call settles the actual token usage. Search uses the embedding call's token estimate.
    const usd = b.operation === "prompt"
      ? tokenUsd(model, { input: Math.ceil(((b.text ?? "").length + rules.length) / 3) + 1000, output: 8000 })
      : embeddingUsd(model, { textTokens: Math.ceil((b.text ?? "").length / 3) + 10 });
    if (usd === null) return c.json({ error: `The price of ${model} is unknown.` }, 422);
    e = { model, calls: 1, usd, unknownPrice: false };
  } else {
    if (typeof b.model !== "string") return c.json({ error: "Choose a model or a prompt/search estimate." }, 422);
    e = estimate(b.model, b.takes ?? 1);
  }
  const s = ledgerSummary();
  return c.json({ ...e, needsConfirm: e.usd > budget.confirmAboveUsd, leftToday: Math.max(0, s.dailyCap - s.today) });
});

app.post("/api/generate", async (c) => {
  const b = await c.req.json();
  const id = startJob(b, b.fallbackModel ?? "lyria-3-clip-preview");
  return c.json({ job: id });
});

app.get("/api/jobs/:id/events", (c) => {
  const job = jobStream(c.req.param("id"));
  if (!job) return c.json({ error: "No such job (it may have finished more than 10 minutes ago)." }, 404);
  return streamSSE(c, async (stream) => {
    for (const e of job.events) await stream.writeSSE({ data: JSON.stringify(e) });
    if (job.done) return;
    await new Promise<void>((resolve) => {
      const on = async (e: { type: string }) => {
        await stream.writeSSE({ data: JSON.stringify(e) });
        if (e.type === "done") {
          job.bus.off("event", on);
          resolve();
        }
      };
      job.bus.on("event", on);
      stream.onAbort(() => {
        job.bus.off("event", on);
        resolve();
      });
    });
  });
});

app.get("/api/assets", (c) => {
  const q = c.req.query();
  return c.json(listAssets({ project: q.project, cue: q.cue, kind: q.kind, model: q.model, text: q.q, favorite: q.favorite === "1", limit: Number(q.limit ?? 100) }));
});

app.get("/api/assets/:id", (c) => {
  const a = getAsset(c.req.param("id"));
  return a ? c.json(a) : c.json({ error: "Not found" }, 404);
});

app.patch("/api/assets/:id", async (c) => c.json(updateAsset(c.req.param("id"), await c.req.json())));
app.delete("/api/assets/:id", async (c) => {
  try {
    deleteAsset(c.req.param("id"));
    return c.json({ ok: true });
  } catch (e) {
    const { AssetInUseError } = await import("@creation-studio/core");
    if (e instanceof AssetInUseError) return c.json({ error: "in_use", refs: e.refs }, 409);
    throw e;
  }
});

// Audio with HTTP range support, so the browser can seek.
app.get("/api/assets/:id/audio", (c) => {
  const a = getAsset(c.req.param("id"));
  if (!a) return c.json({ error: "Not found" }, 404);
  const file = assetPath(a);
  const size = fs.statSync(file).size;
  const range = c.req.header("range");
  const headers: Record<string, string> = { "Content-Type": a.mime, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=31536000, immutable" };
  if (range) {
    const [s, e] = range.replace("bytes=", "").split("-");
    const start = Number(s);
    const end = e ? Number(e) : size - 1;
    return new Response(fs.createReadStream(file, { start, end }) as never, { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
  }
  return new Response(fs.createReadStream(file) as never, { headers: { ...headers, "Content-Length": String(size) } });
});

// Waveform envelope, cached beside the file.
app.get("/api/assets/:id/peaks", async (c) => {
  const a = getAsset(c.req.param("id"));
  if (!a) return c.json({ error: "Not found" }, 404);
  const cache = path.join(path.dirname(assetPath(a)), "peaks.json");
  if (!fs.existsSync(cache)) fs.writeFileSync(cache, JSON.stringify(await peaks(assetPath(a), 480)));
  return c.body(fs.readFileSync(cache, "utf8"), 200, { "Content-Type": "application/json", "Cache-Control": "private, max-age=31536000" });
});

app.post("/api/assets/:id/loop", async (c) => {
  const a = getAsset(c.req.param("id"));
  if (!a) return c.json({ error: "Not found" }, 404);
  const b = await c.req.json<{ crossfade?: number }>().catch(() => ({ crossfade: 2 }));
  return c.json({ file: await makeLoop(assetPath(a), b.crossfade ?? 2) });
});

app.post("/api/assets/:id/export", async (c) => {
  const b = await c.req.json<{ to: string; profile?: string; loop?: number; name?: string }>();
  const to = b.to.startsWith("~") ? path.join(process.env.HOME ?? "", b.to.slice(1)) : b.to;
  return c.json(await exportAsset(c.req.param("id"), { ...b, to }));
});

app.get("/api/cost", (c) => c.json(ledgerSummary()));

// Labs
app.post("/api/labs/judge", async (c) => {
  const b = await c.req.json<{ ids: string[]; brief: string; prompt?: string; model?: string; takes?: number }>();
  const cards = await judge(b.ids, b.brief);
  const revised = b.prompt ? await revisePrompt(b.prompt, b.brief, cards) : null;
  // The price of trying again is shown, never spent here.
  const retry = b.model ? estimate(b.model, b.takes ?? cards.length) : null;
  return c.json({ cards, revised, retry });
});
app.post("/api/labs/loop", async (c) => {
  const b = await c.req.json<{ id: string; pick?: number }>();
  const r = await sectionLoop(b.id, { pick: b.pick });
  return c.json({ ...r, url: `/api/assets/${b.id}/files/${path.basename(r.file)}` });
});
app.post("/api/labs/midi", async (c) => {
  const b = await c.req.json<{ id: string }>();
  const t = await transcribe(b.id);
  return c.json({ ...t, url: `/api/assets/${b.id}/files/${path.basename(t.midi)}` });
});
app.post("/api/assets/:id/export-file", async (c) => {
  const b = await c.req.json<{ file: string; to: string; profile?: string }>();
  const a = getAsset(c.req.param("id"));
  if (!a) return c.json({ error: "Not found" }, 404);
  const src = path.join(path.dirname(assetPath(a)), path.basename(b.file));
  const to = b.to.startsWith("~") ? path.join(process.env.HOME ?? "", b.to.slice(1)) : b.to;
  return c.json(await exportAsset(a.id, { to, profile: b.profile ?? "bed", sourceFile: src, name: `${a.cue ?? a.id}.loop`, note: path.basename(b.file) }));
});
// Derived files next to a take (loops, MIDI, covers). Basename only: no path traversal.
app.get("/api/assets/:id/files/:name", (c) => {
  const a = getAsset(c.req.param("id"));
  if (!a) return c.json({ error: "Not found" }, 404);
  const f = path.join(path.dirname(assetPath(a)), path.basename(c.req.param("name")));
  if (!fs.existsSync(f)) return c.json({ error: "Not found" }, 404);
  const type = f.endsWith(".wav") ? "audio/wav" : f.endsWith(".mid") ? "audio/midi" : f.endsWith(".png") ? "image/png" : "application/octet-stream";
  return new Response(fs.createReadStream(f) as never, { headers: { "Content-Type": type, "Content-Disposition": f.endsWith(".mid") ? `attachment; filename="${path.basename(f)}"` : "inline" } });
});
app.post("/api/labs/describe", async (c) => c.json(await describeTake((await c.req.json<{ id: string }>()).id)));
// Searching by text embeds the query, and indexing embeds new takes: both are paid, so this is a
// POST (a GET can be fired from another site by an <img> tag with no preflight). Searching never
// indexes on its own: the page asks first ({ index: true }).
app.post("/api/labs/find", async (c) => {
  const q = await c.req.json<{ q?: string; like?: string; index?: boolean; limit?: number }>().catch(() => ({}) as { q?: string; like?: string; index?: boolean; limit?: number });
  if (q.index === true) await indexLibrary();
  const results = q.q || q.like ? await semanticSearch({ text: q.q, like: q.like }, Number(q.limit ?? 12)) : [];
  return c.json({ results, pending: pendingIndex() });
});

// Narration panel API for projects (the story app's dev server proxies /__narration here).
const VOICE_READ_ROUTES = new Set(["state", "plan"]);
app.get("/api/voice/:scene/file", async (c) => {
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore: JS module
  const { takeFile } = await import("@creation-studio/voice/api");
  const f = takeFile(c.req.param("scene"), c.req.query("name") ?? "", { root: c.req.query("root") || undefined });
  if (!fs.existsSync(f)) return c.json({ error: "Not found" }, 404);
  return new Response(fs.createReadStream(f) as never, { headers: { "Content-Type": "audio/wav" } });
});
app.on(["GET", "POST"], "/api/voice/:scene/:route", async (c) => {
  // Only the read-only routes may answer a GET: `generate` spends, and a GET can be fired from
  // another site with no preflight. The narration panel already sends everything else as POST.
  if (c.req.method === "GET" && !VOICE_READ_ROUTES.has(c.req.param("route"))) {
    return c.json({ error: `The ${c.req.param("route")} route changes things or spends money, so it only answers POST.` }, 405);
  }
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore: JS module
  const { voiceApi } = await import("@creation-studio/voice/api");
  const body = c.req.method === "POST" ? await c.req.json().catch(() => ({})) : {};
  const [status, json] = await voiceApi(c.req.param("scene"), c.req.param("route"), body, { root: c.req.query("root") || undefined });
  return c.json(json, status);
});

// ---------- Edit (DAW) ----------
const clipIds = (p: Project) => p.tracks.flatMap((t) => t.clips.map((c) => c.sourceId));
app.get("/api/edits", (c) => c.json(listProjects()));
app.post("/api/edits", async (c) => {
  const b = await c.req.json<{ title?: string; bpm?: number }>().catch(() => ({ title: undefined, bpm: undefined }));
  return c.json(newProject(b.title ?? "Untitled arrangement", b.bpm ?? 90));
});
app.get("/api/edits/:id", (c) => c.json(getProject(c.req.param("id"))));
app.put("/api/edits/:id", async (c) => c.json(saveProject(await c.req.json())));
app.post("/api/edits/:id/undo", (c) => c.json(undo(c.req.param("id"))));
app.post("/api/edits/:id/redo", (c) => c.json(redo(c.req.param("id"))));
app.delete("/api/edits/:id", (c) => (deleteProject(c.req.param("id")), c.json({ ok: true })));
app.post("/api/edits/:id/render", async (c) => {
  const b = await c.req.json<{ toLibrary?: boolean }>().catch(() => ({ toLibrary: false }));
  const p = getProject(c.req.param("id"));
  const r = await render(p, { toLibrary: b.toLibrary });
  return c.json({ ...r, url: `/api/renders/${path.basename(r.file)}`, credits: credits(clipIds(p)) });
});
app.get("/api/renders/:name", (c) => {
  const f = path.join(dataDir, "renders", path.basename(c.req.param("name")));
  if (!fs.existsSync(f)) return c.json({ error: "Not found" }, 404);
  return new Response(fs.createReadStream(f) as never, { headers: { "Content-Type": "audio/wav" } });
});
app.post("/api/assets/:id/slices", async (c) => {
  const b = await c.req.json<{ everyBeats?: number }>().catch(() => ({ everyBeats: 2 }));
  return c.json(await slices(c.req.param("id"), { everyBeats: b.everyBeats }));
});
app.get("/api/sfx/search", async (c) => c.json(await searchSfx(c.req.query("q") ?? "", { max: 12 })));
app.post("/api/sfx/import", async (c) => {
  const b = await c.req.json<{ hit: Parameters<typeof importSfx>[0]; project?: string }>();
  return c.json(await importSfx(b.hit, b.project));
});

app.get("/api/realtime", upgradeWebSocket(realtimeSocket));

// ---------- Synth ----------
app.route("/api", localRoutes);
app.route("/api/gpu", gpuRoutes);
app.route("/api/gpu", stemsRoutes);
app.route("/api", grooveRoutes);
app.route("/api/oracle", oracleRoutes);
app.route("/api/conform", conformRoutes);
app.route("/api", surfaceRoutes);
app.route("/api/canvas", canvasRoutes);
app.route("/api/ears", earsRoutes);
app.route("/api/songs", songRoutes);
app.route("/api/midi", midiRoutes);
app.route("/api/render-jobs", renderJobRoutes);
// Samples for the Drum Kit: upload, slice, convert, and the magic recipe.
app.route("/api/samples", sampleRoutes);
// Wavetables: import a table, or make one from library audio (free).
app.route("/api/wavetables", wavetableRoutes);
// Kits: the built-in ones and the user's saved ones (eight pads of library samples).
app.route("/api/kits", kitRoutes);
// Sample packs: a folder of one-shots registered in place (never copied), listed, previewed and used (see packs.ts for the allowed places).
app.route("/api/packs", packRoutes);
// Sounds (presets): the factory ones that ship with the app and the user's own, which live in the data folder.
app.route("/api/sounds", soundRoutes);
// Song templates: the user's own, kept in the data folder (tracks, Sounds and sections; no notes, no audio).
app.route("/api/templates", templateRoutes);
// The findings review: GET reads (no spend); POST writes only with the dev flag (see findings.ts).
app.route("/api/surface/findings", findingsRoutes);
app.route("/api/module-presets", (await import("./module-presets.ts")).modulePresetRoutes);
// The agent bridge exists only when STUDIO_DEV_BRIDGE=1 (see bridge.ts for its three locks).
registerBridge(app, upgradeWebSocket, { tokenSet: Boolean(TOKEN) });

// The built web app (apps/web/dist) in production; Vite serves it in development.
const webDist = path.join(repoRoot, "apps/web/dist");
if (fs.existsSync(webDist)) {
  // Cross-origin isolation (SharedArrayBuffer) for the synth engine's render-ahead workers: every
  // response that serves the web app (pages, scripts, the worker and worklet files under /wam/) is
  // isolated, because the Synth tab lives inside the app and needs the whole page isolated.
  // `credentialless` rather than `require-corp`: the Edit page plays Freesound previews straight
  // from Freesound's CDN (an <audio> element, no CORS). We don't control that host, and
  // require-corp would block it unless it sent Cross-Origin-Resource-Policy. credentialless lets
  // such no-cors loads through, sent without cookies.
  const isolate = async (c: Context, next: Next) => {
    await next();
    c.header("Cross-Origin-Opener-Policy", "same-origin");
    c.header("Cross-Origin-Embedder-Policy", "credentialless");
  };
  app.use("/*", isolate);
  app.use("/*", serveStatic({ root: path.relative(process.cwd(), webDist) }));
  app.get("*", (c) => c.html(fs.readFileSync(path.join(webDist, "index.html"), "utf8")));
}

export const tokenRequired = Boolean(TOKEN);
