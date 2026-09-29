// Compiles dsp/<id>.dsp to apps/web/public/wam/<id>/ (dsp-module.wasm, dsp-meta.json,
// mixer-module.wasm for instruments, descriptor.json). One module at a time; skipped when
// the source hash is unchanged. Usage: npm run build -w packages/synth-dsp [-- <id>...]
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error untyped JS helper shipped by faustwasm
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { createRequire } from "node:module";
import { copyFileSync, rmSync } from "node:fs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outRoot = join(root, "../../apps/web/public/wam");
const only = process.argv.slice(2);

// The shared runtime (our WAM wrapper + faustwasm + WAM SDK), copied as single ESM files.
const require = createRequire(import.meta.url);
const pkgFile = (pkg: string, file: string) => join(dirname(require.resolve(`${pkg}/package.json`)), file);
mkdirSync(join(outRoot, "_runtime"), { recursive: true });
for (const [from, to] of [
  [join(root, "runtime/faust-wam.js"), "faust-wam.js"],
  [join(root, "runtime/engine-processor.js"), "engine-processor.js"],
  [join(root, "runtime/engine.js"), "engine.js"],
  [pkgFile("@grame/faustwasm", "dist/esm/index.js"), "faustwasm.js"],
  [pkgFile("@webaudiomodules/sdk", "dist/index.js"), "wam-sdk.js"],
  [pkgFile("@webaudiomodules/sdk-parammgr", "dist/index.js"), "wam-parammgr.js"],
]) copyFileSync(from, join(outRoot, "_runtime", to));

const ids = readdirSync(join(root, "dsp")).filter((f) => f.endsWith(".dsp")).map((f) => f.slice(0, -4))
  .filter((id) => !only.length || only.includes(id));

for (const id of ids) {
  const src = join(root, "dsp", `${id}.dsp`);
  const code = readFileSync(src, "utf8");
  const hash = createHash("sha256").update(code).digest("hex").slice(0, 16);
  const out = join(outRoot, id);
  const descPath = join(out, "descriptor.json");
  if (existsSync(descPath) && JSON.parse(readFileSync(descPath, "utf8")).sourceHash === hash) {
    console.log(`${id}: unchanged`);
    continue;
  }
  const poly = /\[nvoices:\d+\]/.test(code);
  mkdirSync(out, { recursive: true });
  const t0 = Date.now();
  const { dspMeta } = await faust2wasmFiles(src, out, ["-ftz", "2"], poly);
  // Effects compile with their own memory for WAM; the engine needs every module to import
  // env.memory so many instances share one WASM memory (see LABS.md, WASM memory ceiling).
  let shared = "dsp-module.wasm";
  if (!poly) {
    const tmp = join(out, ".shared");
    await faust2wasmFiles(src, tmp, ["-ftz", "2"], true);
    shared = "dsp-module-shared.wasm";
    copyFileSync(join(tmp, "dsp-module.wasm"), join(out, shared));
    rmSync(tmp, { recursive: true });
  }
  const meta: Record<string, string> = Object.assign({}, ...dspMeta.meta);
  const descriptor = {
    identifier: `studio.synth.${id}`,
    name: meta.name ?? id,
    vendor: "Creation Studio",
    version: meta.version ?? "0.0.0",
    apiVersion: "2.0.0",
    isInstrument: poly,
    hasAudioInput: dspMeta.inputs > 0,
    hasAudioOutput: true,
    hasMidiInput: true,
    hasMidiOutput: false,
    sharedModule: shared,
    faustMeta: { poly, voices: poly ? Number(/\[nvoices:(\d+)\]/.exec(code)![1]) : 0 },
    sourceHash: hash,
  };
  writeFileSync(join(out, "index.js"), `import { makeFaustWam } from "../_runtime/faust-wam.js";\nexport default makeFaustWam(import.meta.url);\n`);
  writeFileSync(descPath, JSON.stringify(descriptor, null, 2) + "\n");
  const rss = Math.round(process.resourceUsage().maxRSS / 1024);
  console.log(`${id}: built in ${Date.now() - t0} ms, peak RSS ${rss} MB`);
}
