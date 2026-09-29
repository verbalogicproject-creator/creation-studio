// `studio licence-audit`: what each licence profile would ship, and whether it may be sold.
// Pure logic over the files in the repo (no network): the Faust modules' descriptor.json, the
// production dependencies of the packages that ship, and the packages/*-gpl packs.
//
// Profiles:
//   personal  everything is included; nothing fails.
//   sellable  the *-gpl packs (and dependencies only they use) are left out, and the audit FAILS
//             if anything that remains is GPL or AGPL. LGPL is allowed (it ships as separate
//             files). A licence that is missing or unrecognised is "unknown": a warning in both.
import fs from "node:fs";
import path from "node:path";

export type Profile = "personal" | "sellable";
export type Kind = "module" | "dependency" | "pack";
/** How restrictive a licence is, least first. gpl and agpl fail the sellable profile. */
export type Family = "permissive" | "faust-exception" | "lgpl" | "other" | "unknown" | "gpl" | "agpl";

export type Item = {
  kind: Kind;
  name: string;
  version?: string;
  /** The licence text as found ("MIT", "Apache-2.0 OR GPL-3.0", "unknown"). */
  licence: string;
  /** For a dependency: the shipping packages that need it (e.g. "apps/web"). For a module or pack: where it lives. */
  usedBy: string[];
};

const RANK: Record<Family, number> = { permissive: 0, "faust-exception": 1, lgpl: 2, other: 3, unknown: 4, gpl: 5, agpl: 6 };

/** A note shown beside a family in the tables. */
export const FAMILY_NOTE: Partial<Record<Family, string>> = {
  "faust-exception": "LGPL with the Faust exception: compiled code may be distributed under any licence",
};
const FAMILY_BY_RANK = Object.keys(RANK) as Family[];

const PERMISSIVE = /^(MIT(-0)?|ISC|BSD(-\d-Clause(-.+)?)?|Apache([- ]?2(\.0)?)?|0BSD|Unlicense|CC0(-1\.0)?|BlueOak-1\.0\.0|Zlib|Python-2\.0|CC-BY-\d(\.\d)?|WTFPL|Artistic-2\.0|Public Domain|X11|Libpng|OFL-1\.1|LicenseRef-STK-4\.3)$/i;

/** Faust's own libraries: LGPL with an exception that lets the compiled code ship under any licence. Allowed in the sellable profile. */
const FAUST_EXCEPTION = /^LicenseRef-LGPL-2\.1-or-later-with-Faust-exception$/i;

/** The family of one plain licence id (no OR/AND). */
function familyOfId(id: string): Family {
  const s = id.trim().replace(/^\(|\)$/g, "").trim();
  if (s === "" || /^(unknown|unlicensed|none|see license in .*|see licence in .*)$/i.test(s)) return "unknown";
  if (FAUST_EXCEPTION.test(s)) return "faust-exception";
  if (/AGPL/i.test(s)) return "agpl";
  if (/LGPL/i.test(s)) return "lgpl";
  if (/GPL/i.test(s)) return "gpl";
  if (PERMISSIVE.test(s.replace(/\+$/, ""))) return "permissive";
  return "other";
}

/**
 * The family of an SPDX expression. `A OR B` is a choice, so the least restrictive side counts;
 * `A AND B` needs both, so the most restrictive side counts.
 */
export function classify(licence: string | undefined): Family {
  if (licence === undefined || licence.trim() === "") return "unknown";
  const choice = licence.split(/\s+OR\s+/i).map((alt) => {
    const both = alt.split(/\s+AND\s+/i).map(familyOfId);
    return Math.max(...both.map((f) => RANK[f]));
  });
  return FAMILY_BY_RANK[Math.min(...choice)]!;
}

// ---------- reading the repo ----------

const readJson = (file: string): Record<string, unknown> | undefined => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
};

/** A package.json's licence, in any of the old and new spellings. */
export function licenceOfManifest(pkg: Record<string, unknown> | undefined): string {
  if (pkg === undefined) return "unknown";
  const one = (v: unknown): string | undefined => (typeof v === "string" ? v : typeof v === "object" && v !== null && typeof (v as { type?: unknown }).type === "string" ? (v as { type: string }).type : undefined);
  const direct = one(pkg.license) ?? one(pkg.licence);
  if (direct !== undefined) return direct;
  if (Array.isArray(pkg.licenses)) {
    const all = pkg.licenses.map(one).filter((x): x is string => x !== undefined);
    if (all.length > 0) return all.join(" OR ");
  }
  return "unknown";
}

/** The folders that ship: apps/web, apps/server and every package. */
export function shippingPackages(root: string): string[] {
  const dirs = ["apps/web", "apps/server"];
  const pk = path.join(root, "packages");
  if (fs.existsSync(pk)) for (const d of fs.readdirSync(pk).sort()) if (fs.existsSync(path.join(pk, d, "package.json"))) dirs.push(`packages/${d}`);
  return dirs.filter((d) => fs.existsSync(path.join(root, d, "package.json")));
}

/** `packages/<name>-gpl`: the only place GPL code may live. */
export const isGplPack = (dir: string): boolean => /^packages\/[^/]+-gpl$/.test(dir);

/** Where node would find `name` from `from`: the nearest node_modules up the tree. */
function resolveDependency(name: string, from: string, root: string): string | undefined {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, "node_modules", name);
    if (fs.existsSync(path.join(candidate, "package.json"))) return candidate;
    if (dir === root || dir === path.dirname(dir)) return undefined;
  }
}

/** The Faust modules the web app ships: apps/web/public/wam/<id>/descriptor.json, field `licence`. */
export function collectModules(root: string): Item[] {
  const base = path.join(root, "apps/web/public/wam");
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base).sort().flatMap((id) => {
    if (id.startsWith("_") || id.startsWith(".")) return [];
    const file = path.join(base, id, "descriptor.json");
    if (!fs.existsSync(file)) return [];
    const d = readJson(file);
    const licence = typeof d?.licence === "string" && d.licence.trim() !== "" ? d.licence : "unknown";
    return [{ kind: "module" as const, name: id, version: typeof d?.version === "string" ? d.version : undefined, licence, usedBy: [`apps/web/public/wam/${id}`] }];
  });
}

/** Pack folders, `packages/*-gpl`, each with its own licence field (unknown if it has none). */
export function collectPacks(root: string): Item[] {
  return shippingPackages(root).filter(isGplPack).map((dir) => {
    const pkg = readJson(path.join(root, dir, "package.json"));
    return { kind: "pack" as const, name: dir, version: typeof pkg?.version === "string" ? pkg.version : undefined, licence: licenceOfManifest(pkg), usedBy: [dir] };
  });
}

/**
 * Production dependencies (and theirs, all the way down) of every shipping package. Workspace
 * packages are skipped as items because their own manifests are walked instead. A dependency the
 * install lacks (an optional one for another platform) is skipped.
 */
export function collectDependencies(root: string): Item[] {
  const found = new Map<string, Item>();
  const walked = new Set<string>();
  const walk = (dir: string, owner: string) => {
    const pkg = readJson(path.join(dir, "package.json"));
    const deps = Object.keys({ ...((pkg?.dependencies as object) ?? {}), ...((pkg?.optionalDependencies as object) ?? {}) });
    for (const name of deps) {
      if (name.startsWith("@creation-studio/")) continue;
      const at = resolveDependency(name, dir, root);
      if (at === undefined) continue;
      const manifest = readJson(path.join(at, "package.json"));
      const version = typeof manifest?.version === "string" ? manifest.version : undefined;
      const key = `${name}@${version ?? "?"}`;
      const item = found.get(key) ?? { kind: "dependency" as const, name, version, licence: licenceOfManifest(manifest), usedBy: [] };
      if (!item.usedBy.includes(owner)) item.usedBy.push(owner);
      found.set(key, item);
      const visit = `${owner}|${at}`;
      if (!walked.has(visit)) {
        walked.add(visit);
        walk(at, owner);
      }
    }
  };
  for (const dir of shippingPackages(root)) walk(path.join(root, dir), dir);
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name) || (a.version ?? "").localeCompare(b.version ?? ""));
}

export function collectItems(root: string): Item[] {
  return [...collectModules(root), ...collectPacks(root), ...collectDependencies(root)];
}

// ---------- the audit ----------

export type Row = Item & { family: Family };
export type Report = {
  profile: Profile;
  /** What the profile ships. */
  included: Row[];
  /** What the profile leaves out (the GPL packs and dependencies only they use). */
  excluded: Row[];
  /** GPL or AGPL items that remain in a sellable profile. Empty for personal. */
  failures: Row[];
  /** Items whose licence is missing or unrecognised, in what is included. */
  warnings: Row[];
  ok: boolean;
  counts: Record<string, number>;
};

export function audit(items: Item[], profile: Profile): Report {
  const rows: Row[] = items.map((i) => ({ ...i, family: classify(i.licence) }));
  const leftOut = (r: Row) => profile === "sellable" && (r.kind === "pack" || (r.kind === "dependency" && r.usedBy.length > 0 && r.usedBy.every(isGplPack)));
  const included = rows.filter((r) => !leftOut(r));
  const excluded = rows.filter(leftOut);
  const failures = profile === "sellable" ? included.filter((r) => r.family === "gpl" || r.family === "agpl") : [];
  const warnings = included.filter((r) => r.family === "unknown");
  const counts: Record<string, number> = {};
  for (const r of included) counts[r.licence] = (counts[r.licence] ?? 0) + 1;
  return { profile, included, excluded, failures, warnings, ok: failures.length === 0, counts };
}

// ---------- the table ----------

const pad = (s: string, n: number) => (s.length >= n ? s : s + " ".repeat(n - s.length));

function table(rows: Row[]): string[] {
  if (rows.length === 0) return ["  (none)"];
  const name = Math.min(44, Math.max(...rows.map((r) => `${r.name}${r.version ? `@${r.version}` : ""}`.length)));
  const lic = Math.min(36, Math.max(...rows.map((r) => r.licence.length)));
  return rows.map((r) => `  ${pad(`${r.name}${r.version ? `@${r.version}` : ""}`, name)}  ${pad(r.licence, lic)}  ${r.family}${FAMILY_NOTE[r.family] === undefined ? "" : ` (${FAMILY_NOTE[r.family]})`}`);
}

/** A readable report. Dependencies are summarised by licence; only the ones that are not plainly permissive are listed, unless `all`. */
export function formatReport(report: Report, opts: { all?: boolean } = {}): string {
  const of = (kind: Kind) => report.included.filter((r) => r.kind === kind);
  const deps = of("dependency");
  const lines: string[] = [`Licence audit, profile "${report.profile}"`, ""];
  lines.push(`Faust modules (${of("module").length})`, ...table(of("module")), "");
  lines.push(`Packs, packages/*-gpl (${of("pack").length})`, ...table(of("pack")), "");
  lines.push(`Production dependencies (${deps.length})`);
  const byLicence = Object.entries(deps.reduce<Record<string, number>>((m, r) => ((m[r.licence] = (m[r.licence] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
  lines.push(...byLicence.map(([l, n]) => `  ${pad(String(n), 5)}${l}`), "");
  const notable = deps.filter((r) => r.family !== "permissive");
  lines.push(opts.all ? "  All dependencies:" : `  Not plainly permissive (${notable.length}):`, ...table(opts.all ? deps : notable), "");
  if (report.excluded.length > 0) lines.push(`Left out of this profile (${report.excluded.length})`, ...table(report.excluded), "");
  if (report.warnings.length > 0) {
    lines.push(`WARNING: ${report.warnings.length} item(s) with an unknown licence. Find out what they are before you ship:`, ...table(report.warnings), "");
  }
  if (report.failures.length > 0) {
    lines.push(`FAILED: ${report.failures.length} GPL or AGPL item(s) remain in the sellable profile:`, ...table(report.failures), "");
    lines.push("Move them into a packages/*-gpl pack or a separate helper process, or replace them.");
  } else {
    lines.push(report.profile === "sellable" ? "OK: nothing GPL or AGPL remains in the sellable profile." : "OK: the personal profile includes everything; nothing fails.");
  }
  return lines.join("\n");
}

/** Run the whole audit on a repo. */
export function runAudit(root: string, profile: Profile): Report {
  return audit(collectItems(root), profile);
}
