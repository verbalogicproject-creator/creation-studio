// Bundle the browser side of the engine (TypeScript in src/host/browser) into single ESM files
// in apps/web/public/wam/_runtime, committed like the Faust modules.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "../../apps/web/public/wam/_runtime");
for (const name of ["transport-worker", "transport-player", "transport"]) {
  await build({
    entryPoints: [path.join(root, "src/host/browser", `${name}.ts`)],
    outfile: path.join(out, `${name}.js`),
    bundle: true, format: "esm", target: "es2022", minify: true, sourcemap: false, legalComments: "none",
    banner: { js: `// Built from packages/synth/src/host/browser/${name}.ts by scripts/bundle-runtime.ts. Do not edit.` },
    logLevel: "warning",
  });
  console.log(`${name}.js`);
}
