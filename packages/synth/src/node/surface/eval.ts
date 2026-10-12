import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Graph } from "@creation-studio/glassbox";
import { Song } from "../../schema/song.ts";
import { COPILOT_PROMPT_BUDGET, COPILOT_SYSTEM, savedPresets, type CopilotResult } from "../copilot.ts";
import type { PresetRef } from "./overlay.ts";
import { loadSurfaceGraph } from "./extract.ts";
import { gate } from "./gate.ts";
import { pack } from "./pack.ts";
import { retrieve } from "./retrieve.ts";

const identity = z.string().trim().min(1);
export const EvalQuery = z.object({
  id: identity,
  request: z.string().max(1200),
  fixture: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
  author: z.enum(["user", "coordinator"]),
  independent: z.boolean(),
  context: z.object({ focusedWindow: identity.optional(), openWindows: z.array(identity).max(100).optional() }).strict().optional(),
  expect: z.object({
    outcome: z.enum(["call", "clarify", "noop", "withheld", "problem"]),
    must_retrieve: z.array(identity).optional(),
    forbidden: z.array(identity).optional(),
    must_cite: z.array(identity).optional(),
  }).strict(),
}).strict();
export type EvalQuery = z.infer<typeof EvalQuery>;
export const EvalQueries = z.array(EvalQuery).superRefine((queries, ctx) => {
  const seen = new Set<string>();
  for (const [index, q] of queries.entries()) {
    if (seen.has(q.id)) ctx.addIssue({ code: "custom", path: [index, "id"], message: "Query ids must be unique." });
    seen.add(q.id);
  }
});
export const evalRoot = new URL("../../../test/surface-eval/", import.meta.url);
export function readEvalQueries(): EvalQuery[] {
  return EvalQueries.parse(JSON.parse(fs.readFileSync(new URL("queries.json", evalRoot), "utf8")));
}
/** Frozen song data; never createSong/getSong and never writes to the song library. */
export function evalFixture(name: string): Song {
  const safe = EvalQuery.shape.fixture.parse(name);
  return Song.parse(JSON.parse(fs.readFileSync(new URL(`fixtures/${safe}.json`, evalRoot), "utf8")));
}
export type RetrievalObservation = { retrieved: string[]; packed: string[]; text: string; clarified: boolean };
/** Model-free retrieval, evidence gate and packing; rejected evidence is never packed. It sees the same saved presets
 * (and the same prompt budget) `propose` uses, so the observation is the list the model saw. */
export function retrievalOnly(query: EvalQuery, song: Song, graph: Graph = loadSurfaceGraph(), presets: readonly PresetRef[] = savedPresets(), budget = COPILOT_PROMPT_BUDGET): RetrievalObservation {
  const retrieved = retrieve(graph, query.request, { song, context: query.context, presets }).hits.map((h) => h.id);
  const gated = gate(graph, song, query.request, query.context, presets);
  if ("kind" in gated) return { retrieved, packed: [], text: "", clarified: true };
  const packed = pack(gated.hits, { tokens: budget - query.request.length / 3, graph, song, request: query.request, rules: COPILOT_SYSTEM, presets });
  return { retrieved, packed: packed.packedIds, text: packed.text, clarified: false };
}
export function retrievalChecks(query: EvalQuery, observation: RetrievalObservation): string[] {
  const failures: string[] = [];
  for (const id of query.expect.must_retrieve ?? []) {
    if (!observation.retrieved.includes(id)) failures.push(`Missing retrieval: ${id}`);
    if (!observation.packed.includes(id)) failures.push(`Missing packed fact: ${id}`);
  }
  for (const id of query.expect.forbidden ?? []) {
    if (observation.retrieved.includes(id) || observation.packed.includes(id) || observation.text.includes(id)) failures.push(`Forbidden evidence: ${id}`);
  }
  if (query.expect.outcome === "clarify" && !observation.clarified) failures.push("Expected evidence clarification.");
  return failures;
}
export function resultOutcome(result: CopilotResult): EvalQuery["expect"]["outcome"] {
  return "commands" in result ? "call" : result.kind ?? "problem";
}
export function liveChecks(query: EvalQuery, result: CopilotResult, observation: RetrievalObservation): string[] {
  const failures = retrievalChecks(query, observation);
  if (resultOutcome(result) !== query.expect.outcome) failures.push(`Expected ${query.expect.outcome}, received ${resultOutcome(result)}.`);
  const cites = "cites" in result ? Object.values(result.cites).flat() : [];
  for (const id of query.expect.must_cite ?? []) if (!cites.includes(id)) failures.push(`Missing citation: ${id}`);
  for (const id of query.expect.forbidden ?? []) {
    if (JSON.stringify(result).includes(id)) failures.push(`Forbidden result identity: ${id}`);
  }
  return failures;
}
export type EvalResult = { query: EvalQuery; failures: string[] };
export type Component = { state: "ok" | "degraded" | "off" | "failing"; reason?: string };
export type Components = Record<string, Component>;
/** Qualification doctrine, not a score: missing model evidence also fails closed. */
export function evaluate(results: readonly EvalResult[], { components }: { components: Components }) {
  const independent = new Map(results.filter((r) => r.query.author === "user" && r.query.independent)
    .map((r) => [r.query.id, r.query]));
  const uniqueRequests = new Set([...independent.values()].map((q) => q.request.trim().toLowerCase()));
  const reasons: string[] = [];
  if (uniqueRequests.size < 20) reasons.push(`Only ${uniqueRequests.size} independent user-written queries were evaluated; at least 20 are required.`);
  if (!components.model) reasons.push("The model component was not evaluated.");
  for (const [name, component] of Object.entries(components)) {
    if (component.state !== "ok") reasons.push(`${name} is ${component.state}${component.reason ? `: ${component.reason}` : "."}`);
  }
  if (results.some((r) => r.failures.length)) reasons.push("Some expected outcomes or evidence checks failed.");
  return { status: reasons.length ? "NOT_ESTABLISHED" as const : "ESTABLISHED" as const,
    reason: reasons.join(" ") || "At least 20 independent user-written queries passed with no degraded component." };
}

/** Exclusive report creation avoids replacing another run or any user data. */
export function writeEvalReport(dataDir: string, name: string, report: unknown): string {
  const dir = path.join(dataDir, "evals");
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, name);
  fs.writeFileSync(target, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  return target;
}
