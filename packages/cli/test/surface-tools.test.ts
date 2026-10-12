import fs from "node:fs";
import { Command } from "commander";
import { afterEach, expect, it, vi } from "vitest";
import { registerSurfaceTools } from "../src/surface-tools.ts";
import { surfaceGraphPath } from "@creation-studio/synth/surface";
const originalExit = process.exitCode;
afterEach(() => { process.exitCode = originalExit; });
function cli() {
  const program = new Command(), out = vi.fn(); registerSurfaceTools(program, out);
  return { out, run: (args: string[]) => program.parseAsync(["surface", ...args], { from: "user" }) };
}
it("checks the committed surface and registers once", async () => {
  const c = cli(); await c.run(["check"]);
  expect(c.out.mock.calls[0][1]).toMatchObject({ ok: true });
  expect(c.out.mock.calls[0][1].nodes.module).toBeGreaterThan(0);
  expect(fs.readFileSync(new URL("../src/index.ts", import.meta.url), "utf8").match(/registerSurfaceTools\(program, out\)/g)).toHaveLength(1);
});
it("shows source and admitted edges and refuses unknown ids", async () => {
  const c = cli(); await c.run(["show", "module::comp"]);
  const result = c.out.mock.calls[0][1];
  expect(result.node).toMatchObject({ id: "module::comp", file_path: "apps/web/public/wam/comp/descriptor.json" });
  expect(result.edges.some((e: { type: string }) => e.type === "has_port")).toBe(true);
  expect(result.edges.every((e: { admission: string }) => e.admission === "admitted")).toBe(true);
  await expect(c.run(["show", "module::invented"])).rejects.toThrow(/Unknown admitted/);
});
it("reports drift as a failed check and exits nonzero", async () => {
  const original = fs.readFileSync(surfaceGraphPath, "utf8"), c = cli();
  try {
    fs.writeFileSync(surfaceGraphPath, original + " ");
    await c.run(["check"]);
    expect(c.out.mock.calls[0][1]).toMatchObject({ ok: false });
    expect(c.out.mock.calls[0][1].issues.some((i: { check: string }) => i.check === "drift")).toBe(true);
    expect(process.exitCode).toBe(1);
  } finally { fs.writeFileSync(surfaceGraphPath, original); }
});
it("finds declared facts using literal FTS words and explains empty results", async () => {
  const c = cli(); await c.run(["find", "comp"]);
  const results = c.out.mock.calls[0][1].results;
  expect(results.some((r: { id: string }) => r.id === "module::comp")).toBe(true);
  expect(results.every((r: { label: string }) => r.label === "lexical")).toBe(true);
  await c.run(["find", "***"]);
  expect(c.out.mock.calls[1]).toEqual(["No declared surface facts matched.", { results: [] }]);
});
