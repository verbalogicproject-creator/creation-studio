// Repeatable stage gate. Each heavy job holds the phone lock separately.
import { spawnSync } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { source } from "./faust-source.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const steps = ["build", "test", "compat", "licence-audit", "benchmark"];
const report = { startedAt: new Date().toISOString(), sourceHash: createHash("sha256").update(source()).digest("hex"), steps: [], passed: false };
await mkdir(`${root}artifacts`, { recursive: true });
for (const step of steps) {
  const start = performance.now();
  const result = spawnSync("flock", ["/root/projects/.heavy.lock", "npm", "run", step], { cwd: root, stdio: "inherit" });
  report.steps.push({ step, status: result.status, signal: result.signal, milliseconds: performance.now() - start });
  if (result.status !== 0) break;
}
if (report.steps.length === steps.length && report.steps.every(s => s.status === 0)) {
  const descriptor = JSON.parse(await readFile(`${root}dist/proeq/descriptor.json`));
  const benchmark = JSON.parse(await readFile(`${root}artifacts/benchmark.json`));
  report.benchmark = benchmark;
  report.passed = descriptor.sourceHash === report.sourceHash && benchmark.sourceHash === report.sourceHash &&
    [benchmark.results.eightBells, benchmark.results.eightCuts].every(r => r.percentOfCore < 5);
}
report.finishedAt = new Date().toISOString();
await writeFile(`${root}artifacts/stage1-check.json`, JSON.stringify(report, null, 2));
console.log(`Stage 1 ${report.passed ? "PASS" : "FAIL"}; report: ${root}artifacts/stage1-check.json`);
process.exitCode = report.passed ? 0 : 1;
