import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { Option, type Command } from "commander";
import { assertBudget, cloudChat, cloudWorstUsd, CLOUD_COPILOT_MODEL, dataDir, localChat,
  type LocalChatInput, type LocalReply } from "@creation-studio/core";
import { buildCopilotContext, buildNaiveEvalPrompt, copilotSchema, evalFixture, evaluate, liveChecks,
  promptBudget, propose, readEvalQueries, resultOutcome, retrievalOnly, writeEvalReport,
  type Components, type EvalQuery, type EvalResult } from "@creation-studio/synth/node";
import type { Song } from "@creation-studio/synth";

export type EvalOptions = { provider: "local" | "cloud"; naive?: boolean; yes?: boolean };
type Out = (human: string, data: unknown) => void;
/** Injectable effects let CLI tests exercise the real propose path with zero network/spend. */
export type EvalDependencies = {
  queries: () => EvalQuery[];
  fixture: (name: string) => Song;
  chat: (input: LocalChatInput) => Promise<LocalReply>;
  checkBudget: (usd: number) => void;
  confirm: (question: string) => Promise<boolean>;
  write: (name: string, report: unknown) => string;
};
async function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Cloud evaluation without a TTY requires --yes. Review the cost first.");
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try { return /^y(es)?$/i.test((await terminal.question(question)).trim()); }
  finally { terminal.close(); }
}
const inputFor = (text: string, request: string): LocalChatInput => ({
  messages: [{ role: "system", content: text }, { role: "user", content: request }],
  schema: copilotSchema, maxTokens: 1400, temperature: 0.15,
});
/** Two-round upper estimate: the second call reserves the entire 32k context room.
 * cloudWorstUsd uses the existing dated prices table, including schema overhead.
 */
export function evalCost(text: string, request: string): number {
  const first = inputFor(text, request);
  const repair = inputFor("x".repeat(3 * (32000 - 1400)), "");
  const a = cloudWorstUsd(first), b = cloudWorstUsd(repair);
  if (a === null || b === null) throw new Error("Cloud evaluation price is unknown.");
  return a + b;
}
export async function runCopilotEval(options: EvalOptions, out: Out, effects: Partial<EvalDependencies> = {}) {
  const deps: EvalDependencies = {
    queries: readEvalQueries, fixture: evalFixture,
    chat: options.provider === "cloud" ? cloudChat : localChat,
    checkBudget: (usd) => assertBudget({ calls: 1, usd, model: CLOUD_COPILOT_MODEL, unknownPrice: false }),
    confirm, write: (name, report) => writeEvalReport(dataDir, name, report), ...effects,
  };
  const components: Components = { retrieval: { state: "ok" }, packing: { state: "ok" },
    model: { state: "off", reason: "No model response was observed." } };
  const prepared = deps.queries().map((query) => {
    try {
      const song = structuredClone(deps.fixture(query.fixture));
      // The room `propose` packs for this provider (the cloud model gets more than the local 8k).
      const budget = promptBudget(options.provider === "cloud" ? 32000 : 7900);
      const observation = retrievalOnly(query, song, undefined, undefined, budget);
      const context = buildCopilotContext(song, query.request, query.context, budget);
      const text = options.naive ? buildNaiveEvalPrompt(song, query.request) : "text" in context ? context.text : "";
      return { query, song, observation, text, usd: options.provider !== "cloud" || !query.request.trim() || "kind" in context ? 0 : evalCost(text, query.request) };
    } catch (error) {
      components.retrieval = { state: "degraded", reason: error instanceof Error ? error.message : String(error) };
      return { query, error: components.retrieval.reason! };
    }
  });
  const estimateUsd = prepared.reduce((n, p) => n + ("usd" in p ? p.usd! : 0), 0);
  if (options.provider === "cloud") {
    out(`Cloud evaluation estimate (including one repair per query): $${estimateUsd.toFixed(6)} (${CLOUD_COPILOT_MODEL}, prices table).`, { estimateUsd, model: CLOUD_COPILOT_MODEL });
    deps.checkBudget(estimateUsd);
    if (!options.yes && !await deps.confirm(`Spend up to the estimated $${estimateUsd.toFixed(6)} on cloud evaluation? [y/N] `)) {
      out("Evaluation cancelled before any model call.", { cancelled: true });
      return;
    }
    deps.checkBudget(estimateUsd);
  }
  const results: Array<EvalResult & Record<string, unknown>> = [];
  let failedModel = false;
  for (const p of prepared) {
    const started = performance.now();
    if ("error" in p) {
      results.push({ query: p.query, failures: [p.error!], outcome: "problem", problem: p.error, milliseconds: performance.now() - started });
      continue;
    }
    let calls = 0, promptTokens = 0, completionTokens = 0, usageComplete = true;
    const chat = async (input: LocalChatInput) => {
      calls++;
      const sent = options.naive ? { ...input, messages: input.messages.map((m) => m.role === "system" ? { ...m, content: p.text! } : m) } : input;
      try {
        const contextTokens = options.provider === "cloud" ? 32000 : 7900;
        if (Math.ceil((sent.messages.reduce((n, m) => n + m.content.length, 0) + (calls === 1 ? 3800 : 0)) / 3) + sent.maxTokens > contextTokens) {
          throw new Error("The evaluation prompt exceeds the provider's context budget.");
        }
        if (options.provider === "cloud") {
          const usd = cloudWorstUsd(sent);
          if (usd === null) throw new Error("Cloud evaluation price is unknown.");
          deps.checkBudget(usd);
        }
        const reply = await deps.chat(sent);
        if (!failedModel) components.model = { state: "ok" };
        if (reply.usage?.prompt_tokens === undefined || reply.usage?.completion_tokens === undefined) usageComplete = false;
        promptTokens += reply.usage?.prompt_tokens ?? 0;
        completionTokens += reply.usage?.completion_tokens ?? 0;
        return reply;
      } catch (error) {
        usageComplete = false;
        failedModel = true;
        components.model = { state: "failing", reason: error instanceof Error ? error.message : String(error) };
        throw error;
      }
    };
    try {
      const result = await propose(structuredClone(p.song!), p.query.request, chat, {
        context: p.query.context, contextTokens: options.provider === "cloud" ? 32000 : 7900,
      });
      const failures = liveChecks(p.query, result, p.observation!);
      results.push({ query: p.query, failures, outcome: resultOutcome(result),
        cites: "cites" in result ? result.cites : {},
        withheldReasons: "kind" in result && result.kind === "withheld" ? { problem: result.problem, unresolved: result.unresolved, unpacked: result.unpacked ?? [], findings: result.findings ?? [] } : null,
        result, retrieved: p.observation!.retrieved, packed: p.observation!.packed,
        tokens: calls ? { prompt: usageComplete ? promptTokens : null, completion: usageComplete ? completionTokens : null } : { prompt: 0, completion: 0 },
        calls, milliseconds: performance.now() - started });
    } catch (error) {
      const problem = error instanceof Error ? error.message : String(error);
      components.packing = { state: "degraded", reason: problem };
      results.push({ query: p.query, failures: [problem], outcome: "problem", problem, calls, milliseconds: performance.now() - started });
    }
  }
  const verdict = evaluate(results, { components });
  const report = { version: 1, provider: options.provider, variant: options.naive ? "naive-prompt-current-host-gates" : "grounded",
    estimateUsd: options.provider === "cloud" ? estimateUsd : 0, components, verdict, results };
  const table = ["Query\tExpected\tActual\tChecks\tTime (ms)", ...results.map((r) => `${r.query.id}\t${r.query.expect.outcome}\t${r.outcome}\t${r.failures.length ? r.failures.join("; ") : "pass"}\t${Number(r.milliseconds).toFixed(1)}`),
    `${verdict.status}: ${verdict.reason}`].join("\n");
  // The run may have spent money: print its results first, then try to save them; a failed save is reported, never lets them be lost.
  out(table, report);
  let file: string;
  try { file = deps.write(`${new Date().toISOString().replace(/[:.]/g, "-")}-${options.provider}-${options.naive ? "naive" : "grounded"}-${randomUUID()}.json`, report); }
  catch (error) { throw new Error(`The results above are printed, but the report could not be saved: ${error instanceof Error ? error.message : String(error)}`); }
  out(`Report: ${file}`, { file });
  return report;
}
export function registerCopilotEval(program: Command, out: Out, effects: Partial<EvalDependencies> = {}) {
  program.command("copilot").description("Copilot evaluation tools; live runs require the user's word.")
    .command("eval").description("Evaluate frozen queries without applying edits. Cloud spends.")
    .addOption(new Option("--provider <provider>", "chat provider").choices(["local", "cloud"]).default("local"))
    .option("--naive", "A/B with the pre-SG2 whole-catalogue prompt and current host gates")
    .option("--yes", "confirm cloud spending without an interactive prompt")
    .action(async (options: EvalOptions) => { await runCopilotEval(options, out, effects); });
}
