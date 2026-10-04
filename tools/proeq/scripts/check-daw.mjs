// Cheap per-change gate; --full adds the full regression suite. Do not wrap this in flock.
import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const cwd = fileURLToPath(new URL("../../../", import.meta.url));
const focused = ["packages/synth/test/proeq.test.ts", "apps/web/src/pages/Synth/hqfx.test.ts", "apps/web/src/pages/Synth/proeq/proeq.test.ts", "apps/web/src/pages/Synth/proeq/xy.test.ts", "apps/web/src/pages/Synth/nav.test.tsx", "apps/web/src/pages/Synth/shell.test.tsx", "apps/web/src/pages/Synth/fxsheet.test.tsx", "apps/web/src/pages/Synth/bay.test.tsx", "apps/web/src/pages/Synth/wire.test.tsx"];
const steps = [
  ["DSP contracts", ["npm", "test", "--prefix", "tools/proeq"]],
  ["DAW contracts", ["npm", "test", "--", ...focused]],
  ["Typecheck", ["npm", "run", "typecheck"]],
  ["Web build", ["npm", "run", "build"]],
  ["Sellable audit", ["npm", "run", "studio", "--", "licence-audit", "--profile", "sellable"]],
  ...(process.argv.includes("--full") ? [["Full suite", ["npm", "test"]]] : []),
];
const out = new URL("../artifacts/daw-check.json", import.meta.url);
await mkdir(new URL("../artifacts/", import.meta.url), { recursive: true });
const report = { startedAt: new Date().toISOString(), full: process.argv.includes("--full"), steps: [], passed: false };
for (const [name, args] of steps) {
  console.log(`Checking ${name}`);
  const start = performance.now();
  const result = spawnSync("flock", ["/root/projects/.heavy.lock", ...args], { cwd, stdio: "inherit" });
  report.steps.push({ name, status: result.status, signal: result.signal, milliseconds: performance.now() - start });
  if (result.status !== 0) break;
}
report.passed = report.steps.length === steps.length && report.steps.every(s => s.status === 0);
report.finishedAt = new Date().toISOString();
await writeFile(out, JSON.stringify(report, null, 2));
console.log(`DAW checks ${report.passed ? "PASS" : "FAIL"}; ${fileURLToPath(out)}. Browser and listening checks are separate.`);
process.exitCode = report.passed ? 0 : 1;
