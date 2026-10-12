// The esbuild settings for the browser engine bundles in apps/web/public/wam/_runtime: shared by the bundle script
// (bundle-runtime.ts) and the freshness test (test/runtime-fresh.test.ts), so the test builds exactly what is shipped.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BuildOptions, Plugin } from "esbuild";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const RUNTIME_OUT = path.join(root, "../../apps/web/public/wam/_runtime");
export const RUNTIME_BUNDLES = ["transport-worker", "transport-player", "transport", "synth-core"] as const;

/** A bundle has no file system: the stretch library's worklet text (engine/stretch-source.ts reads it from the package in Node) is put into the bundle. */
const stretchText: Plugin = {
  name: "stretch-source",
  setup(b) {
    b.onLoad({ filter: /engine[\\/]stretch-source\.ts$/ }, () => {
      const text = fs.readFileSync(createRequire(import.meta.url).resolve("signalsmith-stretch"), "utf8");
      return { contents: `export default function stretchSource() { return ${JSON.stringify(text)}; }`, loader: "js" };
    });
  },
};

export const runtimeBuild = (name: (typeof RUNTIME_BUNDLES)[number]): BuildOptions => ({
  entryPoints: [name === "synth-core" ? path.join(root, "src/index.ts") : path.join(root, "src/host/browser", `${name}.ts`)],
  outfile: path.join(RUNTIME_OUT, `${name}.js`),
  bundle: true, format: "esm", target: "es2022", minify: true, sourcemap: false, legalComments: "none",
  banner: { js: `// Built from packages/synth/src/${name === "synth-core" ? "index" : `host/browser/${name}`}.ts by scripts/bundle-runtime.ts. Do not edit.` },
  plugins: [stretchText], logLevel: "warning",
});
