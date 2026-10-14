// Oracle jobs produce library audio and cell proposals. Only the page commits to song.oracle.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { z, ZodError } from "zod";
import { addAsset, assetPath, dataDir, getAsset, recordLocal, type Asset } from "@creation-studio/core";
import { analyseKey, analyseTempo, gateKeyName, oracleGate, pitchClass, type GateMeasurement, type GateTarget } from "@creation-studio/analysis";
import { AssetRef, Id, OracleCell, OracleRecipe, type OracleCell as Cell, type OracleRow, type Song } from "@creation-studio/synth";
import { conformOracle, decodeOracleWav, getSong, oracleMono, sumOracleStems } from "@creation-studio/synth/node";
import { renderOraclePrompt } from "@creation-studio/prompt/oracle";
import { GpuPriority, GpuTask, type GpuBroker, type GpuJob, type GpuTask as Task } from "@creation-studio/gpu";
import { gpuBroker } from "./gpu.ts";

const Recipe = OracleRecipe.extend({
  seed: z.number().int().min(0).max(2 ** 31 - 1).optional(),
  knobs: OracleRecipe.shape.knobs.removeDefault().strict().default({}),
  key: OracleRecipe.shape.key.unwrap().strict().optional(),
  source: AssetRef.strict().optional(),
}).strict();
const Body = z.object({ oracle: Id, priority: GpuPriority.default("interactive"), cells: z.array(z.object({
  id: Id, row: Id, col: z.number().int().min(0).max(15), recipe: Recipe, oneShot: z.boolean().default(false),
}).strict()).min(1).max(128) }).strict();
type RequestCell = z.infer<typeof Body>["cells"][number];
type Status = "queued" | "waiting" | "loading" | "running" | "done" | "failed" | "cancelled";
export type OracleJob = {
  id: string; song: string; oracle: string; cell: string; status: Status; stage: string; attempt: number;
  gpuJobs: string[]; created: string; updated: string; result?: Cell; error?: string; reason?: string;
};
const jobDir = () => path.join(dataDir, "oracle", "jobs");
const jobFile = (id: string) => path.join(jobDir(), `${id}.json`);
function persist(job: OracleJob): void {
  fs.mkdirSync(jobDir(), { recursive: true });
  const tmp = `${jobFile(job.id)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(job));
  fs.renameSync(tmp, jobFile(job.id));
}
function readJob(id: string): OracleJob | undefined {
  if (!/^oracle-[a-f0-9-]{36}$/.test(id)) return undefined;
  try { return JSON.parse(fs.readFileSync(jobFile(id), "utf8")) as OracleJob; } catch { return undefined; }
}
const ref = (a: Asset, provider: string, parent?: string) => AssetRef.parse({ id: a.id, hash: a.meta.contentHash, provider, model: a.model,
  licence: a.meta.licence, parentAsset: parent, sensitive: a.meta.sensitive === true });
const randomSeed = () => crypto.randomInt(0, 2 ** 31);
const termsDate = "2026-10-13"; // Repo's local-model trial and adopted provenance policy, not a fresh terms audit.
function provenance(engine: string, recipe: RequestCell["recipe"], version: string, seed: number, parent?: Asset) {
  return { engine, version, weights: engine === "minimax" ? "MiniMax-Music3 (nf4)" : engine.startsWith("ace") ?
    `acestep-v15-${engine === "ace-base" ? "base" : "turbo"}; acestep-5Hz-lm-1.7B` : "not applicable",
    licence: engine === "minimax" ? "MiniMax-Music3 community licence" : engine === "own" ? String(parent?.meta.licence ?? "unknown") : "MIT",
    termsCheckedOn: engine === "own" ? "not found" : termsDate, seed, recipe,
    ...(engine === "minimax" ? { releaseCheck: { required: true, credit: "MiniMax-Music3", note: "Check community terms before release; commercial product display and revenue conditions apply." } } : {}),
    ...(parent?.meta.provenance ? { sourceProvenance: parent.meta.provenance } : {}) };
}

export type OracleServices = {
  broker?: () => GpuBroker;
  readSong?: (id: string) => Song;
  measure?: (audio: Uint8Array) => GateMeasurement | Promise<GateMeasurement>;
  conform?: typeof conformOracle;
};
function measureAudio(bytes: Uint8Array): GateMeasurement {
  const data = decodeOracleWav(bytes), mono = oracleMono(data);
  const tempo = analyseTempo(mono, data.rate), key = analyseKey(mono, data.rate);
  // A silent/ambiguous profile has no winning key/tempo. Never replace a missing measurement with the requested values.
  return { bpm: tempo.confidence > 0 && tempo.bpm > 0 ? tempo.bpm : null,
    key: key.strength > 0 ? `${key.key} ${key.scale}` : null };
}

export function createOracleRoutes(services: OracleServices = {}): Hono {
  const routes = new Hono(), getBroker = services.broker ?? gpuBroker, loadSong = services.readSong ?? getSong;
  const measure = services.measure ?? measureAudio, conform = services.conform ?? conformOracle;
  const active = new Set<string>();
  const change = (job: OracleJob, patch: Partial<OracleJob>) => { Object.assign(job, patch, { updated: new Date().toISOString() }); persist(job); };

  /** Observe completions on POST-started work, including synchronous fakes; no GET ever observes/ingests/submits. */
  function gpuWork(broker: GpuBroker, pipeline: OracleJob, task: Task, priority: z.infer<typeof GpuPriority>, stage: string): Promise<GpuJob> {
    change(pipeline, { status: "queued", stage, reason: undefined });
    return new Promise((resolve, reject) => {
      let id: string | undefined;
      const observe = (job: GpuJob) => {
        if (job.id !== id) return;
        if (job.status === "done" || job.status === "failed" || job.status === "cancelled") {
          unsubscribe(); clearTimeout(timeout);
          if (job.status === "done") { change(pipeline, { status: "running", reason: undefined }); resolve(job); }
          else { change(pipeline, { status: job.status }); reject(new Error(job.error ?? job.reason ?? `Oracle ${stage} was ${job.status}.`)); }
        } else change(pipeline, { status: job.status, reason: job.reason });
      };
      const unsubscribe = broker.onJob(observe);
      const timeout = setTimeout(() => {
        unsubscribe(); if (id) broker.cancel(id); reject(new Error(`Oracle ${stage} timed out after 30 minutes.`));
      }, 30 * 60_000);
      timeout.unref();
      try {
        const job = broker.submit(task, { priority, tag: { oracleJob: pipeline.id, song: pipeline.song, cell: pipeline.cell } });
        id = job.id; pipeline.gpuJobs.push(job.id); persist(pipeline); observe(broker.get(id) ?? job);
      } catch (error) { unsubscribe(); clearTimeout(timeout); reject(error); }
    });
  }

  async function run(job: OracleJob, input: RequestCell, row: OracleRow, target: GateTarget, beatsPerBar: number, priority: z.infer<typeof GpuPriority>) {
    active.add(job.id);
    let raw: Asset | undefined, gate: Cell["gate"];
    try {
      const broker = getBroker(), speech = input.recipe.task === "quote", oneShot = input.oneShot || speech;
      const material = speech ? "speech" : row.role === "drums" || row.role === "fx" ? "unpitched" : "pitched";
      let seed = input.recipe.seed ?? randomSeed();
      const requestedBeats = input.recipe.bars * beatsPerBar;
      const seconds = (input.recipe.bars + 1) * beatsPerBar * 60 / target.bpm;
      let recipe = { ...input.recipe, bpm: target.bpm, key: target.key, seed };
      let prov: ReturnType<typeof provenance>;
      for (let attempt = 0; ; attempt++) {
        change(job, { attempt, stage: "generating", status: "running" });
        recipe = { ...recipe, seed };
        const source = recipe.source ? getAsset(recipe.source.id)! : undefined;
        const prompt = renderOraclePrompt(recipe, { role: row.role, prompt: row.prompt, ...target, bars: recipe.bars + 1 });
        let audio: Uint8Array, made: GpuJob | undefined;
        if (recipe.engine === "own") {
          audio = fs.readFileSync(assetPath(source!));
        } else {
          const common = { caption: prompt, seconds, bpm: target.bpm, key: gateKeyName(target.key), seed, ...(recipe.engine === "ace-base" ? { model: "ace-base" as const } : {}) };
          const task = recipe.engine === "minimax" ? speech ? { task: "speech", lines: recipe.prompt, voice: prompt, seconds, seed } :
            { task: "atmos", caption: prompt, seconds, seed } : recipe.task === "cover" ?
            { task: "cover", src: assetPath(source!), ...common } : { task: "text2music", instrumental: row.role !== "vox", ...common };
          made = await gpuWork(broker, job, GpuTask.parse(task), priority, "generating");
          if (made.files.length !== 1 || made.files[0]!.role !== "main" || !made.meta) throw new Error("Oracle generator must return one main WAV and completion metadata.");
          audio = fs.readFileSync(made.files[0]!.path);
          seed = made.meta.seed ?? seed;
          recipe = { ...recipe, seed };
        }
        const decoded = decodeOracleWav(audio); // Validate before admitting anything to the library.
        if (!(decoded.rate > 0) || !decoded.channels[0]?.length || decoded.channels.some((channel) => channel.some((v) => !Number.isFinite(v)))) throw new Error("Oracle generator/source returned empty or non-finite WAV audio.");
        prov = provenance(recipe.engine, recipe, made?.meta?.engineVersion ?? (recipe.engine === "own" ? "user import" : "not reported"), seed, source);
        raw = await addAsset({ source: recipe.engine === "own" ? "process" : "local-model", kind: "derived", model: recipe.engine,
          title: `Oracle · ${row.name} · raw`, prompt, audio: Buffer.from(audio), ext: "wav", mime: "audio/wav", licence: prov.licence,
          ...(source ? { parentIds: [source.id] } : {}), meta: { provenance: prov, sensitive: source?.meta.sensitive === true } });
        recordLocal({ engine: recipe.engine, task: recipe.task, assetId: raw.id, gpuSeconds: made?.meta?.gpuSeconds ?? 0,
          audioSeconds: decoded.channels[0]!.length / decoded.rate });
        change(job, { stage: "gate", status: "running" });
        gate = oracleGate(speech ? { bpm: null, key: null } : await measure(audio), target, material);
        if (gate.verdict !== "rejected") break;
        if (attempt === 0 && (recipe.engine === "ace-turbo" || recipe.engine === "ace-base")) {
          // Exactly one free ACE retry. Never turn this pipeline into a paid Lyria path.
          const previous = seed; seed = (seed + 1 + crypto.randomInt(0, 2 ** 31 - 1)) % (2 ** 31);
          if (seed === previous) seed = (previous + 1) % (2 ** 31);
          continue;
        }
        change(job, { status: "failed", stage: "rejected", error: "The measured tempo or key is outside Oracle's correction range.",
          result: OracleCell.parse({ ...input, recipe, status: "failed", raw: ref(raw, recipe.engine), gate, error: "Tempo/key gate rejected this cell." }) });
        return;
      }
      // Demucs starts immediately after admission, on the raw audio. All outputs are then baked identically.
      const split = await gpuWork(broker, job, { task: "stems", src: assetPath(raw!) }, priority, "stems");
      const roles = ["drums", "bass", "other", "vocals"] as const;
      if (!split.meta || split.files.length !== 4 || roles.some((r) => split.files.filter((f) => f.role === r).length !== 1)) throw new Error("Demucs must return exactly drums, bass, other, vocals with metadata.");
      const stemBytes = Object.fromEntries(roles.map((r) => [r, fs.readFileSync(split.files.find((f) => f.role === r)!.path)]));
      change(job, { stage: "conform", status: "running" });
      const options = { bpm: target.bpm, key: gateKeyName(target.key), lengthBeats: requestedBeats, oneShot };
      const full = conform(fs.readFileSync(assetPath(raw!)), gate!, options);
      const baked = roles.map((r) => ({ role: r, bake: conform(stemBytes[r]!, gate!, options) }));
      if (baked.some((s) => s.bake.srcOut !== full.srcOut)) throw new Error("Demucs stem lengths do not match the Oracle cell.");
      const stems = {} as NonNullable<Cell["stems"]>;
      for (const s of baked) {
        const made = await addAsset({ source: "stems", kind: "derived", model: "htdemucs_ft", title: `Oracle · ${row.name} · ${s.role}`,
          prompt: `Demucs ${s.role}; Oracle conform`, audio: Buffer.from(s.bake.audio), ext: "wav", mime: "audio/wav", parentIds: [raw!.id],
          meta: { sensitive: raw!.meta.sensitive === true, stem: s.role, gate: full.gate, provenance: { ...prov!, engine: "demucs", version: split.meta.engineVersion ?? "not reported",
            weights: "htdemucs_ft", licence: "MIT", generation: prov!, processing: "Signalsmith Stretch 1.3.2 (MIT); Oracle seam" } } });
        stems[s.role] = ref(made, "demucs", raw!.id);
        recordLocal({ engine: "demucs", task: "stems", assetId: made.id, gpuSeconds: split.meta.gpuSeconds / 4, audioSeconds: s.bake.srcOut });
      }
      const nodrums = await addAsset({ source: "process", kind: "derived", model: "oracle-nodrums", title: `Oracle · ${row.name} · No drums`,
        prompt: "Bass + other + vocals", audio: Buffer.from(sumOracleStems(baked.filter((s) => s.role !== "drums").map((s) => s.bake.audio))), ext: "wav", mime: "audio/wav",
        parentIds: [stems.bass.id, stems.other.id, stems.vocals.id], meta: { sensitive: raw!.meta.sensitive === true, provenance: { ...prov!, processing: "Oracle stem sum" }, gate: full.gate } });
      stems.nodrums = ref(nodrums, "oracle", raw!.id);
      const played = speech ? stems.vocals : ref(await addAsset({ source: "process", kind: "derived", model: "oracle-conform", title: `Oracle · ${row.name}`,
        prompt: "Oracle tempo/key conform and loop seam", audio: Buffer.from(full.audio), ext: "wav", mime: "audio/wav", parentIds: [raw!.id],
        meta: { sensitive: raw!.meta.sensitive === true, provenance: { ...prov!, processing: "Signalsmith Stretch 1.3.2 (MIT); Oracle seam" }, gate: full.gate } }), "oracle", raw!.id);
      const root = material === "pitched" ? pitchClass(target.key?.tonic ?? (gate!.key?.split(" ")[0] ?? "")) : undefined;
      const cell = OracleCell.parse({ id: input.id, row: input.row, col: input.col, job: job.id, status: "ready", recipe, oneShot,
        asset: played, raw: ref(raw!, recipe.engine), stems, gate: full.gate, srcIn: full.srcIn, srcOut: full.srcOut, lengthBeats: full.lengthBeats,
        ...(root === undefined ? {} : { root: 60 + root }) });
      change(job, { status: "done", stage: "ready", result: cell, reason: undefined });
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      change(job, { status: job.status === "cancelled" ? "cancelled" : "failed", stage: "failed", error: message,
        result: OracleCell.parse({ id: input.id, row: input.row, col: input.col, status: "failed", recipe: input.recipe,
          ...(raw ? { raw: ref(raw, input.recipe.engine) } : {}), ...(gate ? { gate } : {}), error: message }) });
    } finally { active.delete(job.id); }
  }

  routes.post("/:song/cells", async (c) => {
    const body = Body.parse(await c.req.json());
    if (body.cells.some((cell) => cell.recipe.engine === "lyria")) return c.json({ error: "Lyria needs your priced click: POST /api/estimate, then confirm POST /api/generate (generateSmart). Oracle never queues or retries Lyria." }, 422);
    const songId = Id.parse(c.req.param("song"));
    let song: Song;
    try { song = loadSong(songId); } catch { return c.json({ error: `No readable song ${songId}.` }, 404); }
    const grid = song.oracle.find((o) => o.id === body.oracle);
    if (!grid) return c.json({ error: `No Oracle grid ${body.oracle} in this song.` }, 404);
    const target: GateTarget = { bpm: song.tempo[0]!.bpm, key: song.key };
    const meter = song.meter[0]!, beatsPerBar = meter.numerator * 4 / meter.denominator;
    const places = new Set<string>(), ids = new Set<string>();
    // Validate the entire batch before any submit, file write or ingestion.
    for (const input of body.cells) {
      const recipe = input.recipe, row = grid.rows.find((r) => r.id === input.row), place = `${input.row}:${input.col}`;
      if (!row || places.has(place) || ids.has(input.id)) return c.json({ error: "Cells need existing rows, distinct ids and distinct row/column positions." }, 422);
      places.add(place); ids.add(input.id);
      const existing = grid.cells.find((cell) => cell.id === input.id || (cell.row === input.row && cell.col === input.col));
      if (existing && (existing.id !== input.id || existing.row !== input.row || existing.col !== input.col)) return c.json({ error: "This cell id or position belongs to another cell." }, 422);
      if (recipe.task === "continue") return c.json({ error: "Continue is reserved for C3." }, 422);
      if ((recipe.engine === "own" && recipe.task !== "import") || (recipe.engine === "minimax" && !["text2music", "quote"].includes(recipe.task)) ||
          ((recipe.engine === "ace-turbo" || recipe.engine === "ace-base") && !["text2music", "cover"].includes(recipe.task))) return c.json({ error: "Choose own/import, MiniMax text2music/quote, or ACE (turbo or base) text2music/cover." }, 422);
      if (recipe.task === "quote" && !recipe.prompt.trim()) return c.json({ error: "A quote needs spoken text." }, 422);
      if (recipe.task === "quote" && row.role !== "vox") return c.json({ error: "Put spoken quotes on a vox row." }, 422);
      if (["cover", "import"].includes(recipe.task) && !recipe.source) return c.json({ error: "Cover/import needs a source asset." }, 422);
      if (!["cover", "import"].includes(recipe.task) && recipe.source) return c.json({ error: "Only cover/import recipes use a source asset in C2." }, 422);
      if (recipe.source) {
        const source = getAsset(recipe.source.id);
        if (!source) return c.json({ error: `No source asset ${recipe.source.id}.` }, 404);
        if (!["audio/wav", "audio/x-wav"].includes(source.mime)) return c.json({ error: "Convert the source to WAV first with POST /api/samples/:id/wav." }, 415);
      }
      if (target.bpm < 30 || target.bpm > 300 || (target.key && pitchClass(target.key.tonic) === undefined) ||
          (input.recipe.bars + 1) * beatsPerBar * 60 / target.bpm > 600) return c.json({ error: "Oracle requires 30–300 BPM, a valid tonic, and at most 600 seconds including the extra bar." }, 422);
      if ((recipe.bpm !== undefined && recipe.bpm !== target.bpm) || (recipe.key && gateKeyName(recipe.key) !== gateKeyName(target.key))) return c.json({ error: "The recipe tempo/key is stale. Replan against the current song." }, 422);
    }
    if (grid.cells.length + body.cells.filter((cell) => !grid.cells.some((existing) => existing.id === cell.id)).length > 128) return c.json({ error: "An Oracle grid holds at most 128 cells. Replace a cell or clear a position first." }, 422);
    const jobs = body.cells.map((input) => {
      const now = new Date().toISOString();
      const job: OracleJob = { id: `oracle-${crypto.randomUUID()}`, song: songId, oracle: body.oracle, cell: input.id, status: "queued", stage: "queued", attempt: 0, gpuJobs: [], created: now, updated: now };
      persist(job);
      void run(job, input, grid.rows.find((r) => r.id === input.row)!, target, beatsPerBar, body.priority);
      return { id: job.id, cell: input.id };
    });
    return c.json({ jobs }, 202);
  });
  routes.get("/jobs/:id", (c) => {
    const job = readJob(c.req.param("id"));
    if (!job) return c.json({ error: "No such Oracle job." }, 404);
    // Restart recovery is a read-only answer; never resume generation or ingestion from a GET.
    if (!["done", "failed", "cancelled"].includes(job.status) && !active.has(job.id)) return c.json({ ...job, status: "failed", error: "The server restarted before this cell finished. Submit a new recipe to recover." });
    return c.json(job);
  });
  routes.onError((error, c) => c.json({ error: error.message }, error instanceof ZodError || error instanceof SyntaxError ? 422 : 400));
  return routes;
}
export const oracleRoutes = createOracleRoutes();
