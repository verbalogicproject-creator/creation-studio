import { Command } from "commander";
import { expect, it, vi } from "vitest";
import { registerDeskTools } from "../src/desk-tools.ts";
it("routes desk find, act and report through checked bridge requests", async () => {
  const p = new Command(), request = vi.fn(async () => ({ ok: true })), out = vi.fn();
  registerDeskTools(p, out, request);
  await p.parseAsync(["desk", "find", "bass cutoff"], { from: "user" });
  expect(request).toHaveBeenLastCalledWith("ui.find", { words: "bass cutoff" });
  await p.parseAsync(["desk", "act", "c:transport.play", '{"type":"click"}'], { from: "user" });
  expect(request).toHaveBeenLastCalledWith("ui.act", { id: "c:transport.play", action: { type: "click" } });
  await p.parseAsync(["desk", "report"], { from: "user" });
  expect(request).toHaveBeenLastCalledWith("ui.surface", { report: true });
  await expect(p.parseAsync(["desk", "act", "c:transport.play", '{"type":"eval"}'], { from: "user" })).rejects.toThrow();
});
