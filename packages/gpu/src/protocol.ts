// The GPU service contract (Oracle track C1, docs/synth/plans/oracle-2026-10-13.md). Coordinator-owned: lanes build
// against these shapes and never change them. Node talks to one Python helper per model over JSON lines on stdio
// (requests on the helper's stdin, events on fd 3, which the broker opens as a fourth pipe; the helper's stdout is
// logging only, because torch prints). One model process lives at a time; the broker swaps by ending it.
import { z } from "zod";

/** The local models the broker can load. Qwen is the Copilot's llama.cpp server: a client the broker gates, not a task runner. */
export const GpuModel = z.enum(["ace-turbo", "ace-base", "minimax", "demucs", "qwen"]);
export type GpuModel = z.infer<typeof GpuModel>;

/** Scheduling order: a click beats background variations, which beat warm-up fills. */
export const GpuPriority = z.enum(["interactive", "refill", "prefetch"]);
export type GpuPriority = z.infer<typeof GpuPriority>;

const seconds = z.number().positive().max(600);
const seed = z.number().int().min(0).max(2 ** 31 - 1);
/** Which ACE model runs a text, cover or repaint task: turbo (fast, the default) or base (slower, richer; Oracle rows can ask for it). */
const aceModel = z.enum(["ace-turbo", "ace-base"]).optional();

/** ACE-Step 1.5: text to music at an exact length; tempo and key are asked for and later measured (the gate). */
export const AceText = z.object({ task: z.literal("text2music"), model: aceModel, caption: z.string().min(1).max(512), seconds, bpm: z.number().min(30).max(300).optional(), key: z.string().max(16).optional(), seed, instrumental: z.boolean().default(true) });
/** ACE-Step cover: a new take of `src` steered by the caption; strength 0..1 (lower keeps less of the source). */
export const AceCover = z.object({ task: z.literal("cover"), model: aceModel, src: z.string().min(1), caption: z.string().min(1).max(512), strength: z.number().min(0).max(1).default(0.5), seconds: seconds.optional(), bpm: z.number().min(30).max(300).optional(), key: z.string().max(16).optional(), seed });
/** ACE-Step repaint: regenerate [start, end) seconds of `src`; the rest is re-decoded (close to, not bit-identical with, the source). */
export const AceRepaint = z.object({ task: z.literal("repaint"), model: aceModel, src: z.string().min(1), start: z.number().min(0), end: z.number().positive(), caption: z.string().min(1).max(512), bpm: z.number().min(30).max(300).optional(), key: z.string().max(16).optional(), seed });
/** ACE-Step continue (base model only, Oracle C3): write `seconds` more that follow `src`. */
export const AceContinue = z.object({ task: z.literal("continue"), src: z.string().min(1), caption: z.string().min(1).max(512), seconds, bpm: z.number().min(30).max(300).optional(), key: z.string().max(16).optional(), seed });
/** MiniMax Music 3 speech: `lines` spoken (not sung), the voice described in `voice`; no tempo or key control. */
export const MiniMaxSpeech = z.object({ task: z.literal("speech"), lines: z.string().min(1).max(2000), voice: z.string().min(1).max(512), seconds, seed });
/** MiniMax Music 3 atmosphere (no rhythm, no vocals). */
export const MiniMaxAtmos = z.object({ task: z.literal("atmos"), caption: z.string().min(1).max(512), seconds, seed });
/** Demucs: split `src` into drums, bass, other, vocals (htdemucs_ft); `two: "vocals"` gives vocals + no_vocals only. */
export const DemucsStems = z.object({ task: z.literal("stems"), src: z.string().min(1), two: z.literal("vocals").optional() });

export const GpuTask = z.discriminatedUnion("task", [AceText, AceCover, AceRepaint, AceContinue, MiniMaxSpeech, MiniMaxAtmos, DemucsStems]);
export type GpuTask = z.infer<typeof GpuTask>;

/** Which model runs a task. Continue needs the ACE base model; text, cover and repaint run on turbo unless they name base. */
export function modelFor(task: GpuTask): Exclude<GpuModel, "qwen"> {
  switch (task.task) {
    case "text2music": case "cover": case "repaint": return task.model ?? "ace-turbo";
    case "continue": return "ace-base";
    case "speech": case "atmos": return "minimax";
    case "stems": return "demucs";
  }
}

// ---- Node -> helper (one JSON object per line on the helper's stdin) ----
export const RunRequest = z.object({ op: z.literal("run"), id: z.string().min(1), task: GpuTask, outDir: z.string().min(1) });
export const CancelRequest = z.object({ op: z.literal("cancel"), id: z.string().min(1) });
export const PingRequest = z.object({ op: z.literal("ping") });
export const QuitRequest = z.object({ op: z.literal("quit") });
export const HelperRequest = z.discriminatedUnion("op", [RunRequest, CancelRequest, PingRequest, QuitRequest]);
export type HelperRequest = z.infer<typeof HelperRequest>;

// ---- helper -> Node (one JSON object per line on the protocol fd) ----
/** A file the helper wrote. `role` names a stem ("drums", "bass", "other", "vocals", "no_vocals") or "main". */
export const OutFile = z.object({ path: z.string().min(1), role: z.string().min(1).default("main"), seconds: z.number().nonnegative(), sampleRate: z.number().int().positive() });
export type OutFile = z.infer<typeof OutFile>;
export const DoneMeta = z.object({ seed: seed.optional(), gpuSeconds: z.number().nonnegative(), peakVramMb: z.number().nonnegative().optional(), engineVersion: z.string().optional() });
export const ReadyEvent = z.object({ event: z.literal("ready"), model: GpuModel, loadSeconds: z.number().nonnegative(), vramMb: z.number().nonnegative().optional() });
export const ProgressEvent = z.object({ event: z.literal("progress"), id: z.string(), stage: z.string().max(64), frac: z.number().min(0).max(1) });
export const DoneEvent = z.object({ event: z.literal("done"), id: z.string(), files: z.array(OutFile).min(1), meta: DoneMeta });
export const ErrorEvent = z.object({ event: z.literal("error"), id: z.string().optional(), message: z.string().max(2000) });
export const PongEvent = z.object({ event: z.literal("pong") });
export const HelperEvent = z.discriminatedUnion("event", [ReadyEvent, ProgressEvent, DoneEvent, ErrorEvent, PongEvent]);
export type HelperEvent = z.infer<typeof HelperEvent>;

// ---- the broker's job record (persisted as $STUDIO_DATA/gpu/jobs/<id>.json) ----
export const GpuJobStatus = z.enum(["queued", "waiting", "loading", "running", "done", "failed", "cancelled"]);
export type GpuJobStatus = z.infer<typeof GpuJobStatus>;
export const GpuJob = z.object({
  id: z.string().min(1),
  model: GpuModel,
  task: GpuTask,
  priority: GpuPriority,
  status: GpuJobStatus,
  /** Why a job is not running yet, in plain words ("paused for a worker wave", "the Copilot's model holds the GPU", "not enough free memory"). */
  reason: z.string().max(200).optional(),
  progress: z.number().min(0).max(1).default(0),
  stage: z.string().max(64).optional(),
  files: z.array(OutFile).default([]),
  meta: DoneMeta.optional(),
  error: z.string().max(2000).optional(),
  /** Caller context (song id, cell id, asset id...): opaque to the broker. */
  tag: z.record(z.string(), z.string()).default({}),
  created: z.string(),
  updated: z.string(),
});
export type GpuJob = z.infer<typeof GpuJob>;

/** What the server, CLI and MCP see of the broker (they reach it through the server's HTTP routes). */
export interface GpuStatus {
  loaded: GpuModel | null;
  paused: boolean;
  /** A model process the broker did not start holds the GPU (a hand-started llama-server, a trial script). */
  foreign: string[];
  queue: { id: string; model: GpuModel; priority: GpuPriority; status: GpuJobStatus; reason?: string }[];
  /** Leases keep a model loaded past its idle time (the Oracle window while it is open). */
  leases: { holder: string; model: GpuModel; until: string }[];
}

/** The broker's public face. Lane A implements it in broker.ts; until then index.ts exports a stub that refuses work. */
export interface GpuBroker {
  submit(task: GpuTask, options?: { priority?: GpuPriority; tag?: Record<string, string> }): GpuJob;
  get(id: string): GpuJob | undefined;
  cancel(id: string): GpuJob | undefined;
  status(): GpuStatus;
  /** Wait for the GPU for a client model (the Copilot's Qwen); resolves with a release function. */
  acquire(model: "qwen", options?: { signal?: AbortSignal }): Promise<() => void>;
  /** Keep `model` loaded for `holder` until released or `ms` pass (renewable). */
  lease(holder: string, model: GpuModel, ms: number): void;
  release(holder: string): void;
  /** Hold every model load (a worker wave is running) or allow loads again. */
  pause(on: boolean): void;
  /** Unload the current model now. */
  unload(): Promise<void>;
  onJob(listener: (job: GpuJob) => void): () => void;
  close(): Promise<void>;
}
