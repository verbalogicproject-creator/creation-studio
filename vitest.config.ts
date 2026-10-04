import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Tests never touch the real library: each run gets a throwaway data folder.
export default defineConfig({
  test: {
    env: { STUDIO_DATA: path.join(os.tmpdir(), `studio-test-${process.pid}`), STUDIO_DAILY_USD: "0" },
    testTimeout: 120_000,
    pool: "forks",
    fileParallelism: false,
    // Agent worktrees live under .claude/worktrees; never run their copies of the tests.
    // The standalone Pro EQ uses node:test; run it with npm test --prefix tools/proeq.
    exclude: ["**/node_modules/**", "**/.claude/**", "**/dist/**", "tools/proeq/test/**"],
  },
});
