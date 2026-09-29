import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { audit, classify, collectItems, formatReport, runAudit, type Item } from "../src/licence-audit.ts";

const item = (over: Partial<Item> & Pick<Item, "name" | "licence">): Item => ({ kind: "dependency", usedBy: ["apps/web"], ...over });

describe("Faust licences", () => {
  it("STK-4.3 is permissive; the Faust exception is its own class, allowed in sellable and shown with a note", () => {
    const items: Item[] = [
      { kind: "module", name: "a", licence: "LicenseRef-STK-4.3", usedBy: ["x"] },
      { kind: "module", name: "b", licence: "LicenseRef-LGPL-2.1-or-later-with-Faust-exception", usedBy: ["x"] },
      { kind: "module", name: "c", licence: "unknown", usedBy: ["x"] },
      { kind: "module", name: "d", licence: "GPL-3.0-only", usedBy: ["x"] },
    ];
    const r = audit(items, "sellable");
    expect(r.failures.map((f) => f.name)).toEqual(["d"]);
    expect(r.warnings.map((f) => f.name)).toEqual(["c"]);
    expect(formatReport(r)).toContain("compiled code may be distributed under any licence");
    const ok = audit(items.slice(0, 2), "sellable");
    expect(ok.ok).toBe(true);
    expect(ok.warnings).toEqual([]);
  });
});

describe("classify", () => {
  it("knows the families", () => {
    expect(classify("MIT")).toBe("permissive");
    expect(classify("Apache-2.0")).toBe("permissive");
    expect(classify("BSD-3-Clause")).toBe("permissive");
    expect(classify("LGPL-2.1-or-later")).toBe("lgpl");
    expect(classify("GPL-3.0-only")).toBe("gpl");
    expect(classify("AGPL-3.0")).toBe("agpl");
    expect(classify("MPL-2.0")).toBe("other");
    expect(classify("LicenseRef-STK-4.3")).toBe("permissive");
    expect(classify("LicenseRef-LGPL-2.1-or-later-with-Faust-exception")).toBe("faust-exception");
    expect(classify("unknown")).toBe("unknown");
    expect(classify(undefined)).toBe("unknown");
    expect(classify("SEE LICENSE IN LICENSE.md")).toBe("unknown");
  });

  it("reads OR as a choice and AND as both", () => {
    expect(classify("MIT OR GPL-3.0")).toBe("permissive");
    expect(classify("(MIT OR Apache-2.0)")).toBe("permissive");
    expect(classify("MIT AND GPL-3.0")).toBe("gpl");
    expect(classify("GPL-2.0 OR GPL-3.0")).toBe("gpl");
    expect(classify("(MIT AND CC-BY-4.0) OR LGPL-3.0")).toBe("permissive");
  });
});

describe("profiles", () => {
  const pack = { kind: "pack" as const, name: "packages/faust-gpl", licence: "GPL-3.0", usedBy: ["packages/faust-gpl"] };
  const onlyByPack = item({ name: "gpl-helper", licence: "GPL-3.0", usedBy: ["packages/faust-gpl"] });

  it("personal includes everything and never fails", () => {
    const r = audit([item({ name: "a", licence: "MIT" }), item({ name: "g", licence: "GPL-3.0" }), pack, onlyByPack], "personal");
    expect(r.ok).toBe(true);
    expect(r.failures).toEqual([]);
    expect(r.included).toHaveLength(4);
    expect(r.excluded).toHaveLength(0);
  });

  it("sellable fails when GPL or AGPL remains", () => {
    for (const licence of ["GPL-3.0", "GPL-2.0-only", "AGPL-3.0"]) {
      const r = audit([item({ name: "a", licence: "MIT" }), item({ name: "bad", licence })], "sellable");
      expect(r.ok).toBe(false);
      expect(r.failures.map((f) => f.name)).toEqual(["bad"]);
    }
    const module = { kind: "module" as const, name: "reverb", licence: "GPL-3.0", usedBy: ["apps/web/public/wam/reverb"] };
    expect(audit([module], "sellable").ok).toBe(false);
  });

  it("sellable lets LGPL through", () => {
    const r = audit([item({ name: "lib", licence: "LGPL-2.1" }), item({ name: "lib3", licence: "LGPL-3.0-or-later" })], "sellable");
    expect(r.ok).toBe(true);
    expect(r.failures).toEqual([]);
  });

  it("warns about unknown licences in both profiles, without failing", () => {
    for (const profile of ["personal", "sellable"] as const) {
      const r = audit([item({ name: "mystery", licence: "unknown" }), item({ kind: "module", name: "kick", licence: "unknown", usedBy: ["apps/web/public/wam/kick"] })], profile);
      expect(r.ok).toBe(true);
      expect(r.warnings.map((w) => w.name)).toEqual(["mystery", "kick"]);
      expect(formatReport(r)).toMatch(/WARNING: 2 item\(s\) with an unknown licence/);
    }
  });

  it("sellable leaves out the packs and the dependencies only they use", () => {
    const shared = item({ name: "shared", licence: "GPL-3.0", usedBy: ["packages/faust-gpl", "apps/web"] });
    const r = audit([pack, onlyByPack, shared], "sellable");
    expect(r.excluded.map((e) => e.name).sort()).toEqual(["gpl-helper", "packages/faust-gpl"]);
    // A GPL dependency that a shipping package also needs still fails.
    expect(r.failures.map((f) => f.name)).toEqual(["shared"]);
    const clean = audit([pack, onlyByPack], "sellable");
    expect(clean.ok).toBe(true);
    expect(clean.included).toEqual([]);
  });

  it("prints a readable report", () => {
    const r = audit([item({ name: "a", version: "1.0.0", licence: "MIT" }), item({ name: "g", version: "2.0.0", licence: "GPL-3.0" })], "sellable");
    const text = formatReport(r);
    expect(text).toMatch(/profile "sellable"/);
    expect(text).toMatch(/FAILED: 1 GPL or AGPL item/);
    expect(text).toMatch(/g@2\.0\.0\s+GPL-3\.0\s+gpl/);
  });
});

describe("reading a repo", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });
  const write = (root: string, file: string, value: unknown) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), JSON.stringify(value));
  };

  function fakeRepo() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "licence-audit-"));
    dirs.push(root);
    write(root, "apps/web/package.json", { name: "web", dependencies: { react: "*", "@creation-studio/synth": "*" }, devDependencies: { vite: "*" } });
    write(root, "apps/server/package.json", { name: "server", dependencies: { hono: "*" } });
    write(root, "packages/synth/package.json", { name: "@creation-studio/synth", license: "MIT", dependencies: { zod: "*" } });
    write(root, "packages/faust-gpl/package.json", { name: "@creation-studio/faust-gpl", version: "0.1.0", license: "GPL-3.0-only", dependencies: { "gpl-only-dep": "*" } });
    write(root, "node_modules/react/package.json", { name: "react", version: "19.0.0", license: "MIT", dependencies: { "loose-envify": "*" } });
    write(root, "node_modules/loose-envify/package.json", { name: "loose-envify", version: "1.4.0", licenses: [{ type: "MIT" }] });
    write(root, "node_modules/hono/package.json", { name: "hono", version: "4.0.0", license: "MIT" });
    write(root, "node_modules/zod/package.json", { name: "zod", version: "3.25.0", license: "MIT" });
    write(root, "node_modules/vite/package.json", { name: "vite", version: "8.0.0", license: "GPL-3.0" }); // a devDependency: not shipped
    write(root, "node_modules/gpl-only-dep/package.json", { name: "gpl-only-dep", version: "1.0.0", license: "GPL-3.0" });
    write(root, "apps/web/public/wam/kick/descriptor.json", { id: "kick", licence: "MIT" });
    write(root, "apps/web/public/wam/psybass/descriptor.json", { id: "psybass" }); // Worker A adds the field later: unknown until then
    write(root, "apps/web/public/wam/zita/descriptor.json", { id: "zita", licence: "GPL-3.0-or-later" });
    write(root, "apps/web/public/wam/_runtime/descriptor.json", { licence: "GPL-3.0" }); // not a module
    return root;
  }

  it("collects modules, packs and production dependencies with their licences", () => {
    const items = collectItems(fakeRepo());
    const byName = Object.fromEntries(items.map((i) => [`${i.kind}:${i.name}`, i.licence]));
    expect(byName["module:kick"]).toBe("MIT");
    expect(byName["module:psybass"]).toBe("unknown");
    expect(byName["module:zita"]).toBe("GPL-3.0-or-later");
    expect(byName["module:_runtime"]).toBeUndefined();
    expect(byName["pack:packages/faust-gpl"]).toBe("GPL-3.0-only");
    expect(byName["dependency:react"]).toBe("MIT");
    expect(byName["dependency:loose-envify"]).toBe("MIT"); // transitive, old `licenses` spelling
    expect(byName["dependency:hono"]).toBe("MIT");
    expect(byName["dependency:zod"]).toBe("MIT");
    expect(byName["dependency:gpl-only-dep"]).toBe("GPL-3.0");
    expect(byName["dependency:vite"]).toBeUndefined();
    expect(byName["dependency:@creation-studio/synth"]).toBeUndefined();
  });

  it("personal passes with warnings; sellable drops the pack but fails on the GPL module", () => {
    const root = fakeRepo();
    const personal = runAudit(root, "personal");
    expect(personal.ok).toBe(true);
    expect(personal.warnings.map((w) => w.name)).toEqual(["psybass"]);

    const sellable = runAudit(root, "sellable");
    expect(sellable.excluded.map((e) => e.name).sort()).toEqual(["gpl-only-dep", "packages/faust-gpl"]);
    expect(sellable.ok).toBe(false);
    expect(sellable.failures.map((f) => f.name)).toEqual(["zita"]);

    // Once the GPL module is gone the sellable profile passes.
    write(root, "apps/web/public/wam/zita/descriptor.json", { id: "zita", licence: "MIT" });
    expect(runAudit(root, "sellable").ok).toBe(true);
  });
});
