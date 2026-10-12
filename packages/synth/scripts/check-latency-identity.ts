// Compare complete programs to the pre-change compiler without copying user songs into git.
// Usage: node --import tsx ... <songs-dir> <reference-compiler-path>
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { compileSong } from "../src/engine/compile.ts";
import { installedModules } from "../src/node/faust.ts";
import { Song } from "../src/schema/song.ts";
const [dir, reference] = process.argv.slice(2);
if (!dir || !reference) throw new Error("Supply a read-only songs directory and pre-change compiler path.");
const before = (await import(pathToFileURL(path.resolve(reference)).href)).compileSong;
const installed = installedModules();
const modules = new Map([...installed].map(([id, m]) => [id, { ...m, latencySamples: 0 }]));
let count = 0, actualZero = 0;
for (const f of fs.readdirSync(dir).filter((f) => /^song-[0-9a-f]+\.json$/.test(f)).sort()) {
  const s = Song.parse(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
  assert.deepEqual(compileSong(s, modules), before(s, modules), f);
  const original = before(s, installed);
  if (original.latency === 0) {
    assert.deepEqual(compileSong(s, installed), original, `${f}: installed descriptors`);
    actualZero++;
  }
  count++;
}
console.log(`${count}/${count} real songs: complete compiled programs identical with zero-latency descriptors; ${actualZero}/${actualZero} actual zero-latency songs identical with installed descriptors.`);
