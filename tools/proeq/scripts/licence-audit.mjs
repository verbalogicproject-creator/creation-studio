import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, basename } from "node:path";
import { createHash } from "node:crypto";

const root = new URL("../", import.meta.url);
const descriptor = JSON.parse(await readFile(new URL("dist/proeq/descriptor.json", root)));
assert.equal(descriptor.licence, "LicenseRef-Creation-Studio-Original");
assert.equal(descriptor.licenceDetail.derived[0].licence, "MIT");
const notice = await readFile(new URL("dist/THIRD_PARTY.md", root), "utf8");
assert.match(notice, /Copyright \(c\) 2021 Geraint Luff \/ Signalsmith Audio Ltd\./);
assert.match(notice, /EXCEPTION TO THE LGPL LICENSE/);
const source = await readFile(new URL("src/proeq.dsp", root), "utf8");
assert.equal(createHash("sha256").update(source).digest("hex"), descriptor.sourceHash);
const helpers = [...new Set(source.match(/\b(?:ma|ba|fi|an|ef|os|si|de|en)\.\w+/g))].sort();
assert.deepEqual(helpers, ["ba.sAndH", "ba.selectn", "ma.PI", "ma.SR"], "New library helpers require a licence review.");
const pkgDir = dirname(createRequire(import.meta.url).resolve("@grame/faustwasm/package.json"));
const pkg = JSON.parse(await readFile(join(pkgDir, "package.json")));
assert.equal(pkg.version, "0.18.5", "Compiler update requires a licence review.");
const compilerDir = join(pkgDir, "libfaust-wasm");
const js = await readFile(join(compilerDir, "libfaust-wasm.js"), "utf8");
const table = /"?files"?:\s*(\[[^\]]*\])/.exec(js);
assert.ok(table, "Compiler library layout changed.");
const files = JSON.parse(table[1].replace(/([{,])"?(\w+)"?:/g, '$1"$2":'));
const data = await readFile(join(compilerDir, "libfaust-wasm.data"));
for (const name of ["maths.lib", "platform.lib", "basics.lib"]) {
  const file = files.find(f => basename(f.filename) === name); assert.ok(file);
  const text = data.subarray(file.start, file.end).toString("utf8");
  if (name === "basics.lib") assert.match(text, /sAndH\(trig\)/, "Reviewed sample-and-hold helper missing");
  assert.match(text, /EXCEPTION TO THE LGPL LICENSE/, `${name} compiled-code exception missing`);
}
async function inspect(url) {
  for (const entry of await readdir(url, { withFileTypes: true })) {
    const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), url);
    if (entry.isDirectory()) await inspect(child);
    else if (/\.(?:js|mjs)$/.test(entry.name)) {
      const text = await readFile(child, "utf8");
      assert.doesNotMatch(text, /@grame\/faustwasm|FaustWasmInstantiator|WebAudioModule|faust-wam\.js/, `Compiler or foreign runtime bundled: ${entry.name}`);
    }
  }
}
await inspect(new URL("dist/", root));
console.log("Pro EQ licence audit passed: retained MIT notice, pinned Faust compiled-code exception, original runtime, no compiler/runtime bundle. Public licence remains the owner's decision.");
