// SG1: the candidate findings drafted from LABS.md and the Copilot's rules. Every finding is sourced, its lines hold
// its quote, and every `about` id names something real. Nothing here is admitted yet.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { commandCatalog, listModules, moduleInfo } from "../src/node/agent.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const Finding = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  section: z.string().min(1),
  claim: z.string().min(10),
  status: z.enum(["ESTABLISHED", "DIRECTIONAL", "NOT_ESTABLISHED", "REFUTED", "CONVENTION"]),
  verified_here: z.boolean(),
  evidence: z.object({ source: z.string().min(1), lines: z.tuple([z.number().int().min(1), z.number().int().min(1)]), quote: z.string().min(8) }).strict(),
  about: z.array(z.string()).min(1),
  admission: z.literal("candidate"),
}).strict();
const findings = z.array(Finding).parse(JSON.parse(readFileSync(resolve(root, "packages/synth/src/node/surface/findings.json"), "utf8")));
const files = new Map<string, string[]>();
const linesOf = (path: string) => files.get(path) ?? (files.set(path, readFileSync(resolve(root, path), "utf8").split("\n")), files.get(path)!);

const ids = new Set(listModules().map((m) => m.id));
const ops = new Set(commandCatalog().map((c) => c.op));
function resolves(id: string): boolean {
  const [type, rest = ""] = id.split("::");
  if (type === "module") return ids.has(rest);
  if (type === "op") return ops.has(rest);
  if (type === "param") {
    const [m, name] = rest.split("#");
    return !!m && !!name && ids.has(m) && moduleInfo(m).params.some((p) => p.name === name);
  }
  if (type === "port") {
    const [m, name] = rest.split("/");
    return !!m && !!name && ids.has(m) && moduleInfo(m).ports.some((p) => p.name === name);
  }
  return false;
}

describe("SG1 candidate findings", () => {
  it("has about 20 or more entries with unique ids", () => {
    expect(findings.length).toBeGreaterThanOrEqual(20);
    expect(new Set(findings.map((f) => f.id)).size).toBe(findings.length);
  });
  it("starts with the section 71 sidechain finding", () => {
    expect(findings[0]!.evidence.source).toBe("LABS.md#71");
  });
  it("every evidence range exists in its source and holds the quote", () => {
    for (const f of findings) {
      const path = f.evidence.source.split("#")[0]!;
      const lines = linesOf(path);
      const [a, b] = f.evidence.lines;
      expect(b, f.id).toBeGreaterThanOrEqual(a);
      expect(b, f.id).toBeLessThanOrEqual(lines.length);
      expect(lines.slice(a - 1, b).join("\n"), f.id).toContain(f.evidence.quote);
    }
  });
  it("a LABS source names the section its lines sit in", () => {
    const labs = linesOf("LABS.md");
    for (const f of findings.filter((x) => x.evidence.source.startsWith("LABS.md#"))) {
      const n = f.evidence.source.split("#")[1]!;
      let head = "";
      for (let i = f.evidence.lines[0] - 1; i >= 0; i--) if (/^## \d+\./.test(labs[i]!)) { head = labs[i]!; break; }
      expect(head.startsWith(`## ${n}.`), f.id).toBe(true);
      expect(f.section, f.id).toBe(n);
    }
  });
  it("every about id names a real module, op, param or port", () => {
    for (const f of findings) for (const id of f.about) expect(resolves(id), `${f.id}: ${id}`).toBe(true);
  });
  it("all are candidates and the Copilot rules are conventions", () => {
    expect(findings.every((f) => f.admission === "candidate")).toBe(true);
    for (const f of findings.filter((x) => x.evidence.source.endsWith("copilot.ts"))) expect(f.status, f.id).toBe("CONVENTION");
  });
});
