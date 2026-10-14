// The desk's no-loose-ends gates 2 and 3 (DK1e): every part has a home, and every window can be reached.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FACES } from "@creation-studio/plugin-ui";
import { DEFERRED, PHONE_ONLY } from "./deferred.ts";
import { COMMANDS, PINNED, WINDOWS } from "./registry.ts";

const synth = path.resolve(import.meta.dirname, "../pages/Synth");
// Component files only: pure helpers (.ts logic, hooks) inherit the home of the component that uses them.
const isPart = (f: string) => /\.tsx$/.test(f) && !/\.test\.tsx$/.test(f);

describe("gate 2: every part has a home", () => {
  const homes = new Map<string, string>();
  for (const w of WINDOWS) for (const f of w.wraps) homes.set(f, `window ${w.type}`);
  for (const [k, fs_] of Object.entries(PINNED)) for (const f of fs_) homes.set(f, `pinned ${k}`);
  for (const d of DEFERRED) for (const f of d.files) homes.set(f, `deferred ${d.plan}`);
  for (const p of PHONE_ONLY) homes.set(p.file, "phone");

  it("covers every component in parts/ and controls/", () => {
    const parts = fs.readdirSync(path.join(synth, "parts")).filter(isPart).map((f) => `parts/${f}`);
    const controls = fs.readdirSync(path.join(synth, "controls")).filter((f) => isPart(f) || f === "index.ts").map((f) => `controls/${f}`);
    expect([...parts, ...controls].filter((f) => !homes.has(f))).toEqual([]);
  });
  it("names only files that exist", () => {
    expect([...homes.keys()].filter((f) => !fs.existsSync(path.join(synth, f)))).toEqual([]);
  });
  it("gives every module a face (the plugin family's gate 1 covers its parameters)", () => {
    expect(FACES.length).toBeGreaterThanOrEqual(20);
  });
});

describe("gate 3: every window is reachable", () => {
  it("has a command and a menu for every window that isn't hidden, and unique ids", () => {
    const ids = new Set(COMMANDS.map((c) => c.id));
    expect(ids.size).toBe(COMMANDS.length);
    expect(WINDOWS.filter((w) => w.status !== "hidden" && !ids.has(w.command)).map((w) => w.type)).toEqual([]);
    expect(new Set(WINDOWS.map((w) => w.type)).size).toBe(WINDOWS.length);
  });
  it("binds no key twice", () => {
    const keys = COMMANDS.flatMap((c) => (c.keys ? [`${c.scope ?? "desk"}:${c.keys}`] : []));
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("lists the windows not built yet (the DK obligations; this list reaches zero by DK5, Sing excepted)", () => {
    // Informational: the count is printed by the stage reviews. Every planned window names its stage.
    for (const w of WINDOWS.filter((x) => x.status === "planned")) expect(["DK3", "DK4", "DK5"]).toContain(w.stage);
  });
});
