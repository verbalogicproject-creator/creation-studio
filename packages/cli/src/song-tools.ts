import { Command, InvalidArgumentError } from "commander";

type Out = (human: string, data: unknown) => void;
const revisionNumber = (value: string) => {
  const revision = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(revision)) throw new InvalidArgumentError("Revision must be a non-negative integer.");
  return revision;
};

export function registerSongTools(songCommand: Command, program: Command, out: Out) {
  songCommand.command("commands [op]").description("Discover command ops and their JSON schemas. Free.").action(async (op?: string) => {
    const node = await import("@creation-studio/synth/node");
    const data = { commands: node.commandCatalog().filter((c) => !op || c.op === op), schema: node.commandSchema(op) };
    out(op ? JSON.stringify(data, null, 2) : data.commands.map((c) => `${c.op}: ${c.description}`).join("\n"), data);
  });
  songCommand.command("versions <id>").description("List saved versions, newest first. Free.").action(async (id: string) => {
    const versions = (await import("@creation-studio/synth/node")).listVersions(id);
    out(versions.map((v) => `r${v.revision}  ${v.at}  ${v.label}`).join("\n") || "No saved versions.", versions);
  });
  songCommand.command("version <id> <label>").description("Label and save the current revision. Free.").action(async (id: string, label: string) => {
    const node = await import("@creation-studio/synth/node");
    const version = node.saveVersion(node.getSong(id), label);
    out(`Saved r${version.revision}: ${version.label}`, version);
  });
  songCommand.command("restore <id>").argument("<revision>", "saved revision", revisionNumber).description("Restore a version as a new revision of the same song. Free.").action(async (id: string, revision: number) => {
    const song = (await import("@creation-studio/synth/node")).restoreVersion(id, revision);
    out(`${song.id}  r${song.revision}  ${song.title}`, song);
  });
  songCommand.command("branch <id>").argument("<revision>", "saved revision", revisionNumber).option("--title <title>", "title of the new song").description("Copy a saved revision into a new song. Free.").action(async (id: string, revision: number, options: { title?: string }) => {
    const song = (await import("@creation-studio/synth/node")).branchSong(id, revision, options.title, true);
    out(`${song.id}  r${song.revision}  ${song.title}`, song);
  });
  program.command("modules [id]").description("List modules or inspect parameters and ports. Free.").action(async (id?: string) => {
    const node = await import("@creation-studio/synth/node");
    if (id) {
      const spec = node.moduleInfo(id);
      out(JSON.stringify(spec, null, 2), spec);
    } else {
      const modules = node.listModules();
      out(modules.map((m) => `${m.id}  ${m.name}  ${m.category}  ${m.version}  ${m.licence ?? "unspecified licence"}`).join("\n"), modules);
    }
  });
  songCommand.command("missing <id>").description("List missing library sample ids. Free.").action(async (id: string) => {
    const missing = (await import("@creation-studio/synth/node")).missingProjectMedia(id);
    out(missing.join("\n") || "No missing media.", missing);
  });
  songCommand.command("relink <id> <from> <to>").description("Relink a library sample to an available sample id. Free.").action(async (id: string, from: string, to: string) => {
    const song = (await import("@creation-studio/synth/node")).relinkSong(id, from, to);
    out(`${song.id}  r${song.revision}: relinked ${from} to ${to}`, song);
  });
}
