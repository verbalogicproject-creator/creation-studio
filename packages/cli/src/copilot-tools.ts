import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import type { Command } from "commander";

export function registerCopilotTools(songCommand: Command, out: (human: string, data: unknown) => void) {
  songCommand.command("copilot <id> <request>").description("Propose routing and cable edits with the local model. Free.").option("--apply", "confirm and apply the validated proposal in one command envelope").option("--yes", "apply without an interactive confirmation (requires --apply)").action(async (id: string, request: string, options: { apply?: boolean; yes?: boolean }) => {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(id)) throw new Error("That is not a song id.");
    const { getSong, propose, applyToSong } = await import("@creation-studio/synth/node");
    const { localChat } = await import("@creation-studio/core");
    const song = getSong(id), proposal = await propose(song, request, localChat);
    if ("problem" in proposal) { out(proposal.problem, proposal); return; }
    out(`${proposal.explanation}\n${JSON.stringify(proposal.commands, null, 2)}`, { ...proposal, baseRevision: song.revision });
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
