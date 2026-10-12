// The family's wording and colour rules, checked in the source of the desk and the plugin faces: rendered-markup tests
// miss strings built in handlers (menu labels, shape names, status lines), which is where workers kept adding them.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const roots = [join(__dirname), join(__dirname, "../../../../packages/plugin-ui/src")];
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return files(p);
  return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
});
/** The code without its comments (line and block), so notes may use any punctuation. */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/(^|[^:"'`])\/\/.*$/, "$1"));

describe("desk and face wording", () => {
  const all = roots.flatMap(files);
  it("finds the sources", () => { expect(all.length).toBeGreaterThan(50); });
  it("has no middle dot and no spaced em dash in user-facing strings", () => {
    const bad = all.flatMap((f) => code(readFileSync(f, "utf8")).flatMap((l, i) => (/·| — /.test(l) ? [`${f}:${i + 1}: ${l.trim()}`] : [])));
    expect(bad).toEqual([]);
  });
  it("takes colours from the tokens, not hard-coded hex in inline styles (defining a face's own token is fine)", () => {
    const bad = all.flatMap((f) => code(readFileSync(f, "utf8")).flatMap((l, i) => (/style=\{\{[^}]*["'`]#[0-9a-fA-F]{3,8}\b/.test(l.replace(/"--[a-z-]+":\s*"#[0-9a-fA-F]+"/g, "")) ? [`${f}:${i + 1}: ${l.trim().slice(0, 120)}`] : [])));
    expect(bad).toEqual([]);
  });
});
