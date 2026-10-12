import { Command } from "commander";
import { describe, expect, it, vi } from "vitest";
import { registerListenTools } from "../src/listen-tools.ts";

const al = vi.hoisted(() => ({
  listen: vi.fn(async () => ({ schema: "listen.report/v1" })), toText: vi.fn(() => "text"), spectrogram: vi.fn(),
  listenDiffOf: vi.fn(async () => ({ diff: { schema: "listen.diff/v1" } })), diffToText: vi.fn(() => "diff text"),
  listenRegion: vi.fn(async () => ({ schema: "listen.region/v1" })), regionToText: vi.fn(() => "region text"),
  TEXT_COLUMNS: ["t", "sub", "chord"],
}));
vi.mock("@creation-studio/analysis", () => al);
vi.mock("@creation-studio/core", () => ({ assetPath: vi.fn(), getAsset: vi.fn(() => undefined) }));

function setup() {
  const program = new Command().exitOverride();
  program.configureOutput({ writeErr: () => {} });
  program.command("song");
  const out = vi.fn();
  registerListenTools(program, out);
  return { program, out, run: (args: string[]) => program.parseAsync(args, { from: "user" }) };
}

describe("listen CLI (AL1)", () => {
  it("registers listen with its diff subcommand and a song listen command", () => {
    const { program } = setup();
    const listen = program.commands.find((c) => c.name() === "listen")!;
    expect(listen.commands.map((c) => c.name())).toEqual(["diff"]);
    expect(program.commands.find((c) => c.name() === "song")!.commands.map((c) => c.name())).toEqual(["listen"]);
  });
  it("passes --columns to the text form", async () => {
    const { run } = setup();
    await run(["listen", "song-a", "--text", "--columns", "t, chord"]);
    expect(al.listen).toHaveBeenCalledWith({ song: "song-a" }, { detail: "bars" });
    expect(al.toText).toHaveBeenLastCalledWith(expect.anything(), { columns: ["t", "chord"] });
  });
  it("diffs two songs", async () => {
    const { run, out } = setup();
    await run(["listen", "diff", "song-a", "song-b", "--text"]);
    expect(al.listenDiffOf).toHaveBeenCalledWith({ song: "song-a" }, { song: "song-b" });
    expect(out).toHaveBeenLastCalledWith("diff text", { schema: "listen.diff/v1" });
  });
  it("listens to a region of a song, eight bars by default", async () => {
    const { run, out } = setup();
    await run(["song", "listen", "song-a", "--from-bar", "5"]);
    expect(al.listenRegion).toHaveBeenLastCalledWith("song-a", 5, 12);
    await run(["song", "listen", "song-a", "--from-bar", "2", "--to-bar", "3", "--text"]);
    expect(al.listenRegion).toHaveBeenLastCalledWith("song-a", 2, 3);
    expect(out).toHaveBeenLastCalledWith("region text", { schema: "listen.region/v1" });
  });
});
