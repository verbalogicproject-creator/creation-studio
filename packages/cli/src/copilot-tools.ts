import { randomUUID } from "node:crypto";
import type { Command } from "commander";

export function registerCopilotTools(songCommand: Command, out: (human: string, data: unknown) => void) {
  songCommand.command("copilot <id> <request>").description("Propose routing and cable edits with the local model. Free.").option("--apply", "apply the validated proposal in one command envelope").action(async (id: string, request: string, options: { apply?: boolean }) => {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(id)) throw new Error("That is not a song id.");
    const { getSong, propose, applyToSong } = await import("@creation-studio/synth/node");
    const { localChat } = await import("@creation-studio/core");
    const song = getSong(id), proposal = await propose(song, request, localChat);
    if ("problem" in proposal) { out(proposal.problem, proposal); return; }
    if (!options.apply) { out(`${proposal.explanation}\n${JSON.stringify(proposal.commands, null, 2)}`, { ...proposal, baseRevision: song.revision }); return; }
    const applied = await applyToSong(id, { baseRevision: song.revision, idempotencyKey: randomUUID(), commands: proposal.commands, label: `Copilot: ${request}`.slice(0, 120), source: "cli" });
    out(`Applied at r${applied.revision}: ${proposal.explanation}`, { ...proposal, revision: applied.revision });
  });
}
