// The committed browser engine bundles match the source (DK1b; the review's K5): tests run the TypeScript, the browser
// runs apps/web/public/wam/_runtime, and they must be the same engine. Fix a failure with `npm run bundle -w @creation-studio/synth`.
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { RUNTIME_BUNDLES, RUNTIME_OUT, runtimeBuild } from "../scripts/runtime-config.ts";

describe("the browser engine bundles", () => {
  for (const name of RUNTIME_BUNDLES) {
    it(`${name}.js is built from the current source`, async () => {
      const r = await build({ ...runtimeBuild(name), write: false });
      const built = r.outputFiles![0]!.text;
      const committed = fs.readFileSync(path.join(RUNTIME_OUT, `${name}.js`), "utf8");
      expect(built === committed, `${name}.js is stale: run npm run bundle -w @creation-studio/synth`).toBe(true);
    }, 30_000);
  }
});
