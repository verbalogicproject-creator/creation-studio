// Every store the Synth page creates is in the state registry (DK1a): a new store must say who owns it on the desk.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { STATE } from "./state.ts";

const root = path.resolve(import.meta.dirname, "../pages/Synth");
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? files(path.join(dir, d.name)) : /\.tsx?$/.test(d.name) && !/\.test\.tsx?$/.test(d.name) ? [path.join(dir, d.name)] : []);

/** Exported zustand stores (`export const useX = create<…>()`) and store factories (functions that call `createStore`). */
function storesIn(file: string): string[] {
  const src = fs.readFileSync(file, "utf8");
  const out = [...src.matchAll(/export const (\w+) = (?:create|createStore)</g)].map((m) => m[1]!);
  if (/createStore</.test(src)) for (const m of src.matchAll(/export function (create\w+)\(/g)) out.push(m[1]!);
  return out;
}

describe("the state registry", () => {
  it("lists every store the Synth page has, in the file it lives in", () => {
    const found = files(root).flatMap((f) => storesIn(f).map((name) => `${path.relative(root, f)}#${name}`)).sort();
    const listed = STATE.map((s) => `${s.file}#${s.name}`).sort();
    expect(found).toEqual(listed);
  });

  it("gives every window-owned store an instance key", () => {
    expect(STATE.filter((s) => s.owner === "window" && s.instanceKey === undefined).map((s) => s.name)).toEqual([]);
  });
});
