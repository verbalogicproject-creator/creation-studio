// The docs state numbers (Sounds, window types, LABS sections); this keeps them honest (T37, Wave 3 lane B).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkDocs, computeFacts } from "../scripts/docs-facts.ts";

const committed = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "..", "docs-facts.json"), "utf8"));

describe("docs facts", () => {
  it("docs-facts.json is current (regenerate with npm run docs:facts)", () => {
    expect(committed).toEqual(computeFacts());
  });

  it("every number a doc writes next to a fact agrees with it", () => {
    const hits = checkDocs(computeFacts());
    expect(hits.length).toBeGreaterThan(0); // a matcher that finds nothing has gone stale
    const bad = hits.filter((h) => h.written !== h.actual).map((h) => `${h.file}:${h.line} "${h.says}" says ${h.written}, the source has ${h.actual}`);
    expect(bad).toEqual([]);
  });
});
