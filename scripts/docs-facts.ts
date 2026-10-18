// The numbers the docs state, read from the sources (T37, Wave 3 lane B). `docs-facts.json` is committed;
// `test/docs-facts.test.ts` fails when it is stale and when a number written in a doc disagrees with it.
// Regenerate: `npm run docs:facts`. No number here is typed in: every fact is counted from a file or folder.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const json = (p: string) => JSON.parse(read(p)) as unknown;
const dirs = (p: string) => fs.readdirSync(path.join(root, p), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

/** Every test file in the repo (vitest's own default pattern, minus what vitest.config.ts excludes). */
function testFiles(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) {
      if (["node_modules", ".claude", "dist", ".git"].includes(e.name) || rel === "tools/proeq/test") continue;
      testFiles(rel, out);
    } else if (/\.test\.tsx?$/.test(e.name)) out.push(rel);
  }
  return out;
}

export type DocsFacts = {
  windowTypes: number;
  windowTypesHidden: number;
  factorySounds: number;
  wavetables: number;
  kits: number;
  modules: number;
  labsSections: number;
  testFiles: number;
};

export function computeFacts(): DocsFacts {
  const registry = read("apps/web/src/desk/registry.ts");
  const windows = [...registry.matchAll(/^\s*\{ type: "(\w+)",.*status: "(\w+)" \},?\s*$/gm)];
  const sounds = (json("apps/web/public/sounds/index.json") as { sounds: unknown[] }).sounds;
  const tables = (json("apps/web/public/wavetables/index.json") as { tables: unknown[] }).tables;
  const labs = [...read("LABS.md").matchAll(/^## (\d+)\./gm)].map((m) => Number(m[1]));
  return {
    windowTypes: windows.length,
    windowTypesHidden: windows.filter((m) => m[2] === "hidden").length,
    factorySounds: sounds.length,
    wavetables: tables.length,
    kits: dirs("apps/web/public/kits").filter((d) => fs.existsSync(path.join(root, "apps/web/public/kits", d, "kit.json"))).length,
    modules: dirs("apps/web/public/wam").filter((d) => fs.existsSync(path.join(root, "apps/web/public/wam", d, "descriptor.json"))).length,
    labsSections: Math.max(...labs),
    testFiles: testFiles(".").length,
  };
}

/** The few exact places a doc states a fact. `re` has one capture: the number. */
export const MATCHERS: { file: string; fact: keyof DocsFacts; re: RegExp; says: string }[] = [
  { file: "README.md", fact: "factorySounds", re: /(\d+) factory Sounds \(/g, says: "N factory Sounds (" },
  { file: "index.md", fact: "factorySounds", re: /(\d+) factory Sounds \(/g, says: "N factory Sounds (" },
  { file: "README.md", fact: "windowTypes", re: /(\d+) window types/g, says: "N window types" },
  { file: "index.md", fact: "windowTypes", re: /(\d+) window types/g, says: "N window types" },
  { file: "HANDOFF.md", fact: "windowTypes", re: /(\d+) window types/g, says: "N window types" },
  { file: "index.md", fact: "labsSections", re: /LABS §18–§(\d+)/g, says: "LABS §18–§N" },
  { file: "index.md", fact: "labsSections", re: /(\d+) findings: Lyria/g, says: "N findings: Lyria" },
  { file: "index.md", fact: "labsSections", re: /\(§18–§(\d+)\) \|/g, says: "(§18–§N) |" },
];

/** Each matcher hit as {file, line, says, written, actual}. */
export function checkDocs(facts: DocsFacts) {
  const hits: { file: string; line: number; says: string; written: number; actual: number }[] = [];
  for (const m of MATCHERS) {
    const text = read(m.file);
    for (const x of text.matchAll(m.re)) {
      hits.push({ file: m.file, line: text.slice(0, x.index).split("\n").length, says: m.says, written: Number(x[1]), actual: facts[m.fact] });
    }
  }
  return hits;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const facts = computeFacts();
  fs.writeFileSync(path.join(root, "docs-facts.json"), JSON.stringify(facts, null, 2) + "\n");
  console.log("docs-facts.json:", JSON.stringify(facts));
  for (const h of checkDocs(facts).filter((x) => x.written !== x.actual)) console.log(`  disagrees: ${h.file}:${h.line} "${h.says}" says ${h.written}, the source has ${h.actual}`);
}
