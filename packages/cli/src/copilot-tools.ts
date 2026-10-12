import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import type { Command } from "commander";

type CopilotResult = Awaited<ReturnType<typeof import("@creation-studio/synth/node").propose>>;
type CopilotChatFn = Parameters<typeof import("@creation-studio/core").planCloud>[0] extends (chat: infer C) => unknown ? C : never;

/** One readable block per outcome kind: clarify with candidates, nothing to do, withheld with its reason, or a problem. */
function describeOutcome(r: Exclude<CopilotResult, { commands: unknown }>): string {
  const lines = (title: string, items: string[]) => items.length ? `\n${title}: ${items.join(", ")}` : "";
  const tokens = r.receipt ? `\nPrompt tokens: ${Object.entries(r.receipt.parts).map(([k, v]) => `${k} ${v}`).join(", ")}` : "";
  if (r.kind === "clarify") return `Clarify: ${r.problem}${lines("Candidates", r.candidates.map((c) => c.id))}`;
  if (r.kind === "noop") return `Nothing to do (${r.code}): ${r.problem}`;
  if (r.kind === "withheld") return `Withheld: ${r.problem}${lines("Unresolved", r.unresolved)}${lines("Not in the prompt", r.unpacked ?? [])}${r.proposal ? `\nWithheld proposal: ${r.proposal.explanation}` : ""}${tokens}`;
  return `${r.problem}${tokens}`;
}

export function registerCopilotTools(songCommand: Command, out: (human: string, data: unknown) => void) {
  songCommand.command("copilot <id> <request>").description("Propose routing and cable edits. The local model is free; --provider cloud (Claude Haiku 5.5) spends about $0.001 an ask, so it shows the estimate and asks first.").option("--provider <provider>", "local (default, free) or cloud (paid)", "local").option("--apply", "confirm and apply the validated proposal in one command envelope").option("--yes", "apply without an interactive confirmation (requires --apply)").action(async (id: string, request: string, options: { apply?: boolean; yes?: boolean; provider?: string }) => {
    if (options.provider !== "local" && options.provider !== "cloud") throw new Error("--provider is local or cloud.");
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(id)) throw new Error("That is not a song id.");
    const { getSong, propose, applyToSong } = await import("@creation-studio/synth/node");
    const core = await import("@creation-studio/core");
    const song = getSong(id);
    let proposal: CopilotResult, recorded: number | undefined;
    if (options.provider === "cloud") {
      const run = (chat: CopilotChatFn) => propose(song, request, chat, { contextTokens: core.CLOUD_CONTEXT_TOKENS });
      const plan = await core.planCloud(run);
      if (plan.kind === "done") proposal = plan.result; // needed no model: nothing was spent
      else {
        core.assertCloudBudget(plan); // refuses before asking when today's cap would be crossed
        const worst = plan.usd === null ? "an unknown price" : `at most $${plan.usd.toFixed(4)} for up to two model calls, the second a repair`;
        if (!options.yes) {
          if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error(`The cloud Copilot costs ${worst} with ${plan.model}. Without a TTY, add --yes to spend it.`);
          const terminal = createInterface({ input: process.stdin, output: process.stdout });
          let answer: string;
          try { answer = await terminal.question(`Ask ${plan.model} (${worst})? [y/N] `); }
          finally { terminal.close(); }
          if (!/^y(es)?$/i.test(answer.trim())) { out("Not asked. Nothing was spent.", { asked: false, estimateUsd: plan.usd }); return; }
        }
        const spent = await core.runCloud(run, core.cloudChat, plan.usd ?? 0);
        proposal = spent.result;
        recorded = spent.recordedUsd;
      }
    } else proposal = await propose(song, request, core.localChat);
    const cost = () => { if (recorded !== undefined) out(`Cloud ask recorded in the ledger: $${recorded.toFixed(4)}.`, { recordedUsd: recorded }); };
    if (!("commands" in proposal)) { out(describeOutcome(proposal), proposal); cost(); return; }
    out(`${proposal.explanation}\n${JSON.stringify(proposal.commands, null, 2)}${Object.entries(proposal.cites ?? {}).map(([i, ids]) => `\ncommand ${Number(i) + 1} cites: ${ids.join(", ")}`).join("")}`, { ...proposal, baseRevision: song.revision });
    if (proposal.receipt) out(`Prompt tokens: ${Object.entries(proposal.receipt.parts).map(([k, v]) => `${k} ${v}`).join(", ")}`, { parts: proposal.receipt.parts });
    cost();
    if (!options.apply) return;
    if (!options.yes) {
      if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Applying without a TTY requires --apply --yes. Review the proposal first.");
      const terminal = createInterface({ input: process.stdin, output: process.stdout });
      let answer: string;
      try { answer = await terminal.question(`Apply these ${proposal.commands.length} commands? [y/N] `); }
      finally { terminal.close(); }
      if (!/^y(es)?$/i.test(answer.trim())) { out("Proposal not applied.", { applied: false }); return; }
    }
    const applied = await applyToSong(id, { baseRevision: song.revision, idempotencyKey: randomUUID(), commands: proposal.commands, label: `Copilot: ${request}`.slice(0, 120), source: "cli" });
    out(`Applied at r${applied.revision}: ${proposal.explanation}`, { ...proposal, revision: applied.revision });
  });
}
