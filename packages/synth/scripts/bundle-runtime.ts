// Bundle the browser side of the engine (TypeScript in src/host/browser) into single ESM files
// in apps/web/public/wam/_runtime, committed like the Faust modules. Run it after any change under
// packages/synth/src: test/runtime-fresh.test.ts fails while a committed bundle is stale.
import { build } from "esbuild";
import { RUNTIME_BUNDLES, runtimeBuild } from "./runtime-config.ts";

for (const name of RUNTIME_BUNDLES) {
  await build(runtimeBuild(name));
  console.log(`${name}.js`);
}
