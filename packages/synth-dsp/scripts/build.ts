// Compiles dsp/<id>.dsp to apps/web/public/wam/<id>/ (dsp-module.wasm, dsp-meta.json,
// mixer-module.wasm for instruments, descriptor.json). One module at a time; the Faust compile is
// skipped when the source hash is unchanged.
//
// Every run, compiled or not, then records facts about each module in its descriptor.json:
//   imports / importsAllowed  the functions the wasm imports from JavaScript; the build FAILS on one
//                             that is not on the allow-list in facts.ts (a per-sample math call is slow)
//   parameters                what the compiled module really exposes, checked against the code
//   latency                   in samples, measured with an impulse or a note
//   licence / licenceDetail   our .dsp plus every Faust library function it uses (licence.ts)
//   cpu                       measured cost of one voice or instance, in Node on this device
//
// Usage: npm run build -w packages/synth-dsp [-- <id>...] [--no-measure] [--measure]
//   The CPU measurement takes 5 to 15 seconds per module, so it runs only for a module that was just
//   compiled or has no cpu yet. --no-measure skips it (the last measured values are kept);
//   --measure measures every listed module again.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error untyped JS helper shipped by faustwasm
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { createRequire } from "node:module";
import { copyFileSync, rmSync } from "node:fs";
import { assertImports, checkParameters, functionImports, IMPORT_ALLOW, LATENCY_PROBE, measureLatency, parameterList, PORTS, staleAllowed, type FaustMetaJson } from "./facts.ts";
import { LICENCE_EXTRAS, loadFaustLibs, moduleLicence, rank } from "./licence.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outRoot = join(root, "../../apps/web/public/wam");
const expandedDir = join(root, ".expanded"); // the .dsp files with their own libraries inlined (git-ignored)
const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith("--"));
const noMeasure = args.includes("--no-measure"), forceMeasure = args.includes("--measure");

// The shared runtime (engine, WAM wrapper, faustwasm, WAM SDK), copied as single ESM files.
const require = createRequire(import.meta.url);
const pkgFile = (pkg: string, file: string) => join(dirname(require.resolve(`${pkg}/package.json`)), file);
mkdirSync(join(outRoot, "_runtime"), { recursive: true });
for (const [from, to] of [
  ...readdirSync(join(root, "runtime")).map((f) => [join(root, "runtime", f), f]),
  [pkgFile("@grame/faustwasm", "dist/esm/index.js"), "faustwasm.js"],
  [pkgFile("@webaudiomodules/sdk", "dist/index.js"), "wam-sdk.js"],
  [pkgFile("@webaudiomodules/sdk-parammgr", "dist/index.js"), "wam-parammgr.js"],
]) copyFileSync(from, join(outRoot, "_runtime", to));

const ids = readdirSync(join(root, "dsp")).filter((f) => f.endsWith(".dsp")).map((f) => f.slice(0, -4))
  .filter((id) => !only.length || only.includes(id));

const libs = loadFaustLibs();
const failures: string[] = [];

for (const id of ids) {
  const src = join(root, "dsp", `${id}.dsp`);
  const rawCode = readFileSync(src, "utf8");
  // Our own libraries (dsp/<name>.lib) are inlined where the .dsp imports them: the Faust compiler here has no cross-file import. The inlined
  // text is what is hashed, compiled and scanned for licences (it is our code, so it is the least restrictive part).
  const code = rawCode.replace(/^import\("(\w+\.lib)"\);[ \t]*$/gm, (whole, lib: string) => (lib === "stdfaust.lib" || !existsSync(join(root, "dsp", lib)) ? whole : `// ---- ${lib} (inlined) ----\n${readFileSync(join(root, "dsp", lib), "utf8")}\n// ---- end ${lib} ----`));
  const hash = createHash("sha256").update(code).digest("hex").slice(0, 16);
  const out = join(outRoot, id);
  const descPath = join(out, "descriptor.json");
  const old = existsSync(descPath) ? JSON.parse(readFileSync(descPath, "utf8")) : undefined;
  const poly = /\[nvoices:\d+\]/.test(code);
  const shared = poly ? "dsp-module.wasm" : "dsp-module-shared.wasm";
  let compiled = false;
  if (old?.sourceHash === hash && existsSync(join(out, shared))) console.log(`${id}: compile skipped, source unchanged`);
  else {
    compiled = true;
    mkdirSync(out, { recursive: true });
    const t0 = Date.now();
    const compileSrc = code === rawCode ? src : join(expandedDir, `${id}.dsp`);
    if (code !== rawCode) { mkdirSync(expandedDir, { recursive: true }); writeFileSync(compileSrc, code); }
    await faust2wasmFiles(compileSrc, out, ["-ftz", "2"], poly);
    // Effects compile with their own memory for WAM; the engine needs every module to import
    // env.memory so many instances share one WASM memory (see LABS.md, WASM memory ceiling).
    if (!poly) {
      const tmp = join(out, ".shared");
      await faust2wasmFiles(compileSrc, tmp, ["-ftz", "2"], true);
      copyFileSync(join(tmp, "dsp-module.wasm"), join(out, shared));
      rmSync(tmp, { recursive: true });
    }
    console.log(`${id}: compiled in ${Date.now() - t0} ms, peak RSS ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
  }
  const dspMeta = JSON.parse(readFileSync(join(out, "dsp-meta.json"), "utf8")) as FaustMetaJson;
  const meta: Record<string, string> = Object.assign({}, ...(dspMeta.meta ?? []));
  const wasm = new WebAssembly.Module(readFileSync(join(out, shared)));

  // Facts. A problem is collected, the descriptor is still written, and the build fails at the end.
  const imports = functionImports(wasm);
  const allow = IMPORT_ALLOW[id];
  try { assertImports(id, imports, allow); } catch (e) { failures.push((e as Error).message); }
  for (const name of staleAllowed(imports, allow)) console.warn(`${id}: "${name}" is on the allow-list but the module no longer imports it; remove it from IMPORT_ALLOW.`);
  const parameterProblems = checkParameters(wasm, dspMeta);
  if (parameterProblems.length > 0) failures.push(`${id}: the metadata does not match the compiled module:\n  ${parameterProblems.join("\n  ")}`);
  // An effect's latency is the frame its output first answers a unit impulse. An instrument has no
  // input, so its latency is 0 by definition; what is measured is how many frames after a note-on
  // the first audible sample comes (its onset), which the engine does not compensate.
  const probe = LATENCY_PROBE[id];
  const firstSound = measureLatency(wasm, dspMeta, poly, probe?.params);
  if (firstSound < 0) failures.push(`${id}: no sound within 1024 frames of the impulse or note; the latency could not be measured.`);
  const latency = poly || probe?.wetOnly ? 0 : firstSound;
  const extras = LICENCE_EXTRAS[id] ?? { derived: [], notes: [] };
  const licenceDetail = moduleLicence(code, libs, extras.derived, extras.notes);
  if (licenceDetail.licence === "unknown") {
    const who = [...licenceDetail.functions.filter((f) => f.licence === "unknown").map((f) => f.fn), ...licenceDetail.derived.filter((d) => d.licence === "unknown").map((d) => `${d.fn} (copied into the .dsp)`)];
    console.warn(`${id}: licence is UNKNOWN because no declaration was found for: ${who.join(", ")}. See licenceDetail.notes in its descriptor.json.`);
  }
  // Shipped modules stay permissive: a GPL or AGPL library function (for example the RMS and peak
  // gains in Faust's compressors.lib, GPL-3.0-only) fails the build here, not only the sellable audit.
  if (rank(licenceDetail.licence) >= rank("GPL-3.0-only")) {
    const gpl = licenceDetail.functions.filter((f) => rank(f.licence) >= rank("GPL-3.0-only")).map((f) => `${f.fn} (${f.licence}, ${f.declaredAt})`);
    failures.push(`${id}: uses GPL or AGPL library code, which a shipped module may not: ${gpl.join(", ")}. Write it ourselves or move it to a packages/*-gpl pack.`);
  }

  const descriptor: Record<string, unknown> = {
    identifier: `studio.synth.${id}`,
    name: meta.name ?? id,
    vendor: "Creation Studio",
    version: meta.version ?? "0.0.0",
    // Only explicitly declared, audio-verified older parameter contracts are compatible.
    ...(meta.compatible_versions ? { compatibleVersions: meta.compatible_versions.split(",").map((v) => v.trim()) } : {}),
    apiVersion: "2.0.0",
    isInstrument: poly,
    hasAudioInput: dspMeta.inputs > 0,
    hasAudioOutput: true,
    hasMidiInput: true,
    hasMidiOutput: false,
    sharedModule: shared,
    faustMeta: { poly, voices: poly ? Number(/\[nvoices:(\d+)\]/.exec(code)![1]) : 0 },
    sourceHash: hash,
    imports,
    importsAllowed: Object.fromEntries(imports.map((n) => [n, allow?.[n] ?? "NOT ALLOWED"])),
    latency,
    latencyMethod: poly
      ? "instrument: no audio input, so 0; onsetFrames is the first frame above -140 dBFS after a note-on at frame 0 (parameters at their defaults)"
      : probe?.wetOnly
        ? `effect with no dry path: recorded as 0. Its echo time is the effect, not latency. Heard with ${JSON.stringify(probe.params)} at frame ${firstSound} after a unit impulse`
        : probe?.params.mix === 0
          ? "effect: compensation delay measured through the exact dry path at mix 0. Oversampling wet phase may vary with frequency; the graph compensates this fixed integer timeline delay"
          : "effect: the first frame above -140 dBFS after a unit impulse on both inputs (parameters at their defaults; the dry path answers at once). A look-ahead limiter shows its look-ahead here",
    ...(poly ? { onsetFrames: firstSound } : {}),
    ...(PORTS[id] ? { ports: PORTS[id] } : {}),
    // The routing parts (DK2 C) are their own category: the Mixer and the browser list them apart from effects.
    ...(["blend", "utility", "crossover", "mix"].includes(id) ? { category: "utility" } : {}),
    parameters: parameterList(dspMeta),
    licence: licenceDetail.licence,
    licenceDetail,
  };
  if (old?.cpu) descriptor.cpu = old.cpu;
  writeFileSync(join(out, "index.js"), `import { makeFaustWam } from "../_runtime/faust-wam.js";\nexport default makeFaustWam(import.meta.url);\n`);
  writeFileSync(descPath, JSON.stringify(descriptor, null, 2) + "\n"); // the measurement reads it
  if (!noMeasure && (forceMeasure || compiled || !old?.cpu)) {
    const { measureCpu } = await import("./measure.ts");
    const t0 = Date.now();
    descriptor.cpu = measureCpu(outRoot, id);
    const c = descriptor.cpu as { percentOfCore: number; per: string; runs: number[] };
    console.log(`${id}: cpu ${c.percentOfCore}% of a core per ${c.per} (runs ${c.runs.join(", ")}), measured in ${Math.round((Date.now() - t0) / 1000)} s`);
  }
  writeFileSync(descPath, JSON.stringify(descriptor, null, 2) + "\n");
  console.log(`${id}: imports [${imports.join(" ")}], latency ${latency}, ${parameterList(dspMeta).length} parameters, licence ${licenceDetail.licence}`);
}

// Native modules (run by the engine core, no WASM): the Drum Kit's descriptor.
if (!only.length || only.includes("drumkit")) {
  const { writeDrumkitDescriptor } = await import("./native.ts");
  console.log(writeDrumkitDescriptor(outRoot, forceMeasure || (!noMeasure && only.includes("drumkit"))));
}

if (!only.length || only.includes("samplesynth")) {
  const { writeSamplesynthDescriptor } = await import("./native.ts");
  console.log(writeSamplesynthDescriptor(outRoot, forceMeasure || (!noMeasure && only.includes("samplesynth"))));
}

const MODS = ["lfo", "envfollow", "random"];
if (!only.length || only.some((x) => MODS.includes(x))) {
  const { writeModulatorDescriptors } = await import("./native.ts");
  for (const line of writeModulatorDescriptors(outRoot, forceMeasure || (!noMeasure && only.some((x) => MODS.includes(x))))) console.log(line);
}

if (failures.length > 0) {
  console.error(`\nBUILD FAILED\n${failures.join("\n")}`);
  process.exit(1);
}
