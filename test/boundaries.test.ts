// The module boundaries, enforced. In patch-bay terms: every package is a module with declared
// jacks (its package name and `exports`); a cable plugged straight into another module's circuit
// board (a relative path into its `src/`) is refused, and so is a feedback loop between modules.
//
// It is a ratchet. Each rule has an allow-list of the violations that existed when the rule was
// written (2026-10-12). A new violation fails; so does a listed one that no longer exists, so the
// lists only shrink. Fixing one means deleting its line here. The plan: docs/workers/briefs/soc-plan.md.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");

/** Cross-unit relative imports (`../../synth/src/…`): use the package name and its `exports`. */
const CROSS_ALLOWED = [
  // core reaches up into synth and analysis (asset references, fingerprints): a loop to invert (soc-plan 2h).
  "packages/core/src/library.ts -> packages/analysis/src/fingerprint/index.ts",
  "packages/core/src/library.ts -> packages/synth/src/engine/compile.ts",
  "packages/core/src/library.ts -> packages/synth/src/schema/song.ts",
  // synth reaches edit's sample recipe; edit sits above analysis, which sits above synth (soc-plan 2h).
  "packages/synth/src/node/projectio.ts -> packages/edit/src/process.ts",
];

/** Desk windows reach the engine through `pages/Synth/session.ts`, never `audio.ts` or `sync.ts`. */
const DESK_ENGINE_ALLOWED = [
  "apps/web/src/desk/ears/EarsBody.tsx -> apps/web/src/pages/Synth/audio.ts",
  "apps/web/src/desk/ears/controller.ts -> apps/web/src/pages/Synth/audio.ts",
  "apps/web/src/desk/history/feed.ts -> apps/web/src/pages/Synth/audio.ts",
  "apps/web/src/desk/mixer/meters.ts -> apps/web/src/pages/Synth/audio.ts",
  "apps/web/src/desk/performance/MidiSection.tsx -> apps/web/src/pages/Synth/audio.ts",
  "apps/web/src/desk/performance/controller.ts -> apps/web/src/pages/Synth/audio.ts",
  "apps/web/src/desk/sag/live.ts -> apps/web/src/pages/Synth/audio.ts",
  "apps/web/src/desk/sag/strip.ts -> apps/web/src/pages/Synth/audio.ts",
  "apps/web/src/desk/windows/mixer.tsx -> apps/web/src/pages/Synth/audio.ts",
];

/** A workspace package imported by name must be a declared dependency of the importer. */
const UNDECLARED_ALLOWED: string[] = [];

/** Units that reach each other (directly or round a loop): the module graph must stay a tree of layers. */
const CYCLES_ALLOWED = [
  "packages/analysis <-> packages/core",
  "packages/analysis <-> packages/edit",
  "packages/analysis <-> packages/synth",
  "packages/core <-> packages/edit",
  "packages/core <-> packages/synth",
  "packages/edit <-> packages/synth",
];

type Edge = { from: string; to: string; unit: string; toUnit: string | null; spec: string };

function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === "dist" || e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx|mts|mjs)$/.test(e.name) && !/\.d\.m?ts$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(p);
    }
  };
  for (const top of ["packages", "apps"]) {
    for (const unit of fs.readdirSync(path.join(root, top))) {
      const src = path.join(root, top, unit, "src");
      if (fs.existsSync(src)) walk(src);
    }
  }
  return out;
}

const unitOf = (abs: string): string | null => {
  const [top, name] = path.relative(root, abs).split(path.sep);
  return top === "packages" || top === "apps" ? `${top}/${name}` : null;
};
const rel = (abs: string) => path.relative(root, abs).split(path.sep).join("/");
const IMPORT = /(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|^\s*import\s*["']([^"']+)["']/gm;

function edges(): Edge[] {
  const out: Edge[] = [];
  for (const file of sourceFiles()) {
    const unit = unitOf(file)!;
    for (const m of fs.readFileSync(file, "utf8").matchAll(IMPORT)) {
      const spec = m[1] ?? m[2] ?? m[3];
      if (spec.startsWith(".")) {
        const target = path.resolve(path.dirname(file), spec);
        out.push({ from: rel(file), to: rel(target), unit, toUnit: unitOf(target), spec });
      } else {
        const ws = spec.match(/^@creation-studio\/([^/]+)/);
        out.push({ from: rel(file), to: spec, unit, toUnit: ws ? `packages/${ws[1]}` : null, spec });
      }
    }
  }
  return out;
}

const all = edges();
const sorted = (xs: Iterable<string>) => [...new Set(xs)].sort();

/** The ratchet: what is found must equal what is allowed, so new ones fail and fixed ones must be struck off. */
function ratchet(found: string[], allowed: string[]) {
  const f = new Set(found), a = new Set(allowed);
  return { added: sorted(found.filter((x) => !a.has(x))), fixed: sorted(allowed.filter((x) => !f.has(x))) };
}

describe("module boundaries", () => {
  it("finds the source files (the scanner works)", () => {
    expect(all.length).toBeGreaterThan(1000);
  });

  it("never imports an app from a package", () => {
    const bad = all.filter((e) => e.unit.startsWith("packages/") && e.toUnit?.startsWith("apps/"));
    expect(bad.map((e) => `${e.from} -> ${e.to}`)).toEqual([]);
  });

  it("crosses into another unit only through its package name", () => {
    const found = all.filter((e) => e.spec.startsWith(".") && e.toUnit && e.toUnit !== e.unit).map((e) => `${e.from} -> ${e.to}`);
    expect(ratchet(found, CROSS_ALLOWED)).toEqual({ added: [], fixed: [] });
  });

  it("lets desk windows reach the engine only through the session", () => {
    const found = all
      .filter((e) => e.from.startsWith("apps/web/src/desk/") && /^apps\/web\/src\/pages\/Synth\/(audio|sync)\.ts$/.test(e.to))
      .map((e) => `${e.from} -> ${e.to}`);
    expect(ratchet(found, DESK_ENGINE_ALLOWED)).toEqual({ added: [], fixed: [] });
  });

  it("keeps glassbox and the director free of dependencies", () => {
    const bad = all.filter((e) => (e.unit === "packages/glassbox" || e.unit === "packages/director")
      && (e.spec.startsWith(".") ? e.toUnit !== e.unit : !e.spec.startsWith("node:") && !(e.unit === "packages/director" && e.spec === "react")));
    expect(bad.map((e) => `${e.from} -> ${e.spec}`)).toEqual([]);
  });

  it("keeps the GPU service free of workspace packages (callers pass the ledger and asset writers in)", () => {
    const bad = all.filter((e) => e.unit === "packages/gpu" && (e.spec.startsWith(".") ? e.toUnit !== e.unit : e.spec.startsWith("@creation-studio/")));
    expect(bad.map((e) => `${e.from} -> ${e.spec}`)).toEqual([]);
  });

  it("declares every workspace package it imports", () => {
    const found: string[] = [];
    for (const unit of sorted(all.map((e) => e.unit))) {
      const pj = JSON.parse(fs.readFileSync(path.join(root, unit, "package.json"), "utf8"));
      const declared = new Set(Object.keys({ ...pj.dependencies, ...pj.devDependencies, ...pj.peerDependencies }));
      for (const e of all) {
        if (e.unit !== unit || e.spec.startsWith(".") || !e.toUnit || e.toUnit === unit) continue;
        const name = e.spec.match(/^(@creation-studio\/[^/]+)/)![1];
        if (!declared.has(name)) found.push(`${unit} -> ${name.slice("@creation-studio/".length)}`);
      }
    }
    expect(ratchet(sorted(found), UNDECLARED_ALLOWED)).toEqual({ added: [], fixed: [] });
  });

  it("has no loops between units", () => {
    const graph = new Map<string, Set<string>>();
    for (const e of all) if (e.toUnit && e.toUnit !== e.unit) (graph.get(e.unit) ?? graph.set(e.unit, new Set()).get(e.unit)!).add(e.toUnit);
    const reach = (from: string) => {
      const seen = new Set<string>(), stack = [from];
      while (stack.length) for (const n of graph.get(stack.pop()!) ?? []) if (!seen.has(n)) { seen.add(n); stack.push(n); }
      return seen;
    };
    const units = sorted(graph.keys()), found: string[] = [];
    for (const a of units) for (const b of reach(a)) if (a < b && reach(b).has(a)) found.push(`${a} <-> ${b}`);
    expect(ratchet(found, CYCLES_ALLOWED)).toEqual({ added: [], fixed: [] });
  });
});
