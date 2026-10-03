// Explicit generation; the Faust source and response share equations.mjs.
import { mkdir, writeFile, copyFile } from "node:fs/promises";
import { source } from "./faust-source.mjs";
await writeFile(new URL("../../../packages/synth-dsp/dsp/proeq.dsp", import.meta.url), source({ host: true }));
const out = new URL("../../../apps/web/public/wam/proeq/", import.meta.url);
await mkdir(out, { recursive: true });
await copyFile(new URL("../THIRD_PARTY.md", import.meta.url), new URL("THIRD_PARTY.md", out));
console.log("Generated DAW Pro EQ source and retained attribution.");
