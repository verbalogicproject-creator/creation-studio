import fs from "node:fs";
import { Command } from "commander";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerCopilotTools } from "../src/copilot-tools.ts";
const mocks = vi.hoisted(() => ({ getSong: vi.fn(() => ({ id: "song", revision: 3 })), propose: vi.fn(), localChat: vi.fn(), applyToSong: vi.fn(async () => ({ revision: 4 })) }));
vi.mock("@creation-studio/synth/node", () => ({ getSong: mocks.getSong, propose: mocks.propose, applyToSong: mocks.applyToSong }));
vi.mock("@creation-studio/core", () => ({ localChat: mocks.localChat }));
const commands = [{ op: "add_bus", bus: { id: "space-new", name: "Space", kind: "return" } }];
function setup() {
  const program = new Command().exitOverride(), song = program.command("song"), out = vi.fn(); registerCopilotTools(song, out);
  return { out, run: (args: string[]) => program.parseAsync(["song", "copilot", "song", "Add Space", ...args], { from: "user" }) };
}
beforeEach(() => { vi.clearAllMocks(); mocks.propose.mockResolvedValue({ commands, explanation: "Add Space" }); });
describe("Copilot CLI", () => {
  it("previews by default, registering once", async () => {
    const cli = setup(); await cli.run([]); expect(mocks.applyToSong).not.toHaveBeenCalled();
    expect(cli.out).toHaveBeenCalledWith(expect.stringContaining("Add Space"), { commands, explanation: "Add Space", baseRevision: 3 });
    const entry = fs.readFileSync(new URL("../src/index.ts", import.meta.url), "utf8"); expect(entry.match(/registerCopilotTools\(song, out\)/g)).toHaveLength(1);
  });
  it("--apply sends exactly one envelope at the proposal's revision", async () => {
    await setup().run(["--apply"]); expect(mocks.applyToSong).toHaveBeenCalledTimes(1);
    expect(mocks.applyToSong).toHaveBeenCalledWith("song", { baseRevision: 3, commands, label: "Copilot: Add Space", source: "cli", idempotencyKey: expect.any(String) });
  });
  it("does not apply problems, and propagates a stale apply refusal", async () => {
    mocks.propose.mockResolvedValueOnce({ problem: "Model is down" }); const cli = setup(); await cli.run(["--apply"]);
    expect(cli.out).toHaveBeenCalledWith("Model is down", { problem: "Model is down" }); expect(mocks.applyToSong).not.toHaveBeenCalled();
    mocks.applyToSong.mockRejectedValueOnce(new Error("stale revision")); await expect(setup().run(["--apply"])).rejects.toThrow("stale revision");
  });
});
