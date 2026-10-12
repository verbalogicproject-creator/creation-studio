import fs from "node:fs";
import { Command } from "commander";
import { describe, expect, it, vi } from "vitest";
import { registerSongTools } from "../src/song-tools.ts";

const node = vi.hoisted(() => ({
  commandCatalog: vi.fn(() => [{ op: "set", description: "Set" }]), commandSchema: vi.fn(() => ({ type: "object" })),
  listVersions: vi.fn(() => [{ revision: 0, at: "today", label: "Saved" }]), getSong: vi.fn(() => ({ id: "song" })),
  saveVersion: vi.fn(() => ({ revision: 0, label: "Saved" })), restoreVersion: vi.fn(() => ({ id: "song", revision: 2, title: "Restored" })),
  branchSong: vi.fn(() => ({ id: "copy", revision: 0, title: "Copy" })), listModules: vi.fn(() => [{ id: "comp", name: "Comp", category: "effect", version: "1", licence: "MIT" }]),
  moduleInfo: vi.fn(() => ({ id: "comp", ports: [] })), missingProjectMedia: vi.fn(() => ["lost"]), relinkSong: vi.fn(() => ({ id: "song", revision: 3 })),
}));
vi.mock("@creation-studio/synth/node", () => node);
function setup() {
  const program = new Command().exitOverride();
  program.configureOutput({ writeErr: () => {} });
  const song = program.command("song");
  const out = vi.fn();
  registerSongTools(song, program, out);
  return { program, song, out, run: (args: string[]) => program.parseAsync(args, { from: "user" }) };
}

describe("Synth CLI registration", () => {
  it("registers each command once and wires the entrypoint once", () => {
    const { program, song } = setup();
    expect(song.commands.map((c) => c.name()).sort()).toEqual(["branch", "commands", "missing", "relink", "restore", "version", "versions"]);
    expect(program.commands.map((c) => c.name()).sort()).toEqual(["modules", "song"]);
    const entry = fs.readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
    expect(entry.match(/registerSongTools\(song, program, out\)/g)).toHaveLength(1);
  });
  it("forwards discovery, versions and media commands and emits machine data", async () => {
    const { run, out } = setup();
    await run(["song", "commands", "set"]); expect(node.commandSchema).toHaveBeenCalledWith("set");
    expect(out).toHaveBeenLastCalledWith(expect.any(String), { commands: [{ op: "set", description: "Set" }], schema: { type: "object" } });
    await run(["song", "versions", "song"]); expect(node.listVersions).toHaveBeenCalledWith("song");
    await run(["song", "version", "song", "Saved"]); expect(node.saveVersion).toHaveBeenCalledWith({ id: "song" }, "Saved");
    await run(["song", "restore", "song", "0"]); expect(node.restoreVersion).toHaveBeenCalledWith("song", 0);
    await run(["song", "branch", "song", "0", "--title", "Copy"]); expect(node.branchSong).toHaveBeenCalledWith("song", 0, "Copy", true);
    await run(["modules"]); expect(node.listModules).toHaveBeenCalled();
    await run(["modules", "comp"]); expect(node.moduleInfo).toHaveBeenCalledWith("comp");
    await run(["song", "missing", "song"]); expect(node.missingProjectMedia).toHaveBeenCalledWith("song");
    await run(["song", "relink", "song", "lost", "found"]); expect(node.relinkSong).toHaveBeenCalledWith("song", "lost", "found");
  });
  it("rejects invalid revision arguments", async () => {
    for (const revision of ["nope", "-1", "1.5", "9007199254740992"]) {
      await expect(setup().run(["song", "restore", "song", revision])).rejects.toThrow();
    }
  });
});
