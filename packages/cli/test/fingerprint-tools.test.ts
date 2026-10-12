import { Command } from "commander";
import { describe, expect, it, vi } from "vitest";
import { registerFingerprintTools } from "../src/fingerprint-tools.ts";
const api = vi.hoisted(() => ({ identifyAudio: vi.fn(async () => ({ schema: "listen.identify/v1" })), fingerprintAll: vi.fn(async (cb) => { cb({ id: "a", completed: 1, total: 2, status: "indexed" }); return { indexed: 1 }; }), fingerprintAsset: vi.fn(async () => ({})), fingerprintReference: vi.fn(async () => ({})) }));
vi.mock("@creation-studio/analysis", () => api);
function setup() {
  const program = new Command().exitOverride(), out = vi.fn();
  registerFingerprintTools(program, out);
  return { out, run: (args: string[]) => program.parseAsync(args, { from: "user" }) };
}
describe("fingerprint CLI", () => {
  it("passes file/id and excerpt mode through and prints a structured report", async () => {
    const { run, out } = setup();
    await run(["identify", "/tmp/take.wav", "--excerpt"]);
    expect(api.identifyAudio).toHaveBeenLastCalledWith("/tmp/take.wav", { excerpt: true });
    expect(out).toHaveBeenLastCalledWith(expect.any(String), { schema: "listen.identify/v1" });
  });
  it("backfills with progress, indexes assets and keeps reference paths in place", async () => {
    const progress = vi.spyOn(console, "error").mockImplementation(() => {});
    const { run } = setup();
    try {
      await run(["fingerprint", "--all"]);
      expect(progress).toHaveBeenCalledWith("1/2 a: indexed");
      await run(["fingerprint", "asset-a"]);
      expect(api.fingerprintAsset).toHaveBeenLastCalledWith("asset-a");
      await run(["fingerprint", "/tmp/ref.wav", "--reference", "--licence", "CC0"]);
      expect(api.fingerprintReference).toHaveBeenLastCalledWith("/tmp/ref.wav", "CC0");
      await expect(run(["fingerprint", "asset-a", "--all"])).rejects.toThrow(/Use fingerprint/);
    } finally { progress.mockRestore(); }
  });
});
