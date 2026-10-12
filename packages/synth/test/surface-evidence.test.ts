import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { labsNodes } from "../src/node/surface/extract.ts";
import { verifiedExcerpt } from "../src/node/surface/evidence.ts";

it("loads selected LABS lines lazily and rejects later edits, missing files and invalid ranges", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "surface-evidence-"));
  const text = "# LABS\n## 1. First\noriginal evidence\n## 2. Next\nother evidence\n";
  const node = labsNodes(text)[0]!;
  try {
    fs.writeFileSync(path.join(root, "LABS.md"), text);
    expect(verifiedExcerpt(node, root)).toBe("## 1. First\noriginal evidence");
    fs.writeFileSync(path.join(root, "LABS.md"), text.replace("original", "edited"));
    expect(() => verifiedExcerpt(node, root)).toThrow(/stale_evidence/);
    fs.writeFileSync(path.join(root, "LABS.md"), text);
    expect(() => verifiedExcerpt({ ...node, lines: [1, 9999] }, root)).toThrow(/stale_evidence/);
    expect(() => verifiedExcerpt({ ...node, file_path: "missing.md" }, root)).toThrow(/stale_evidence/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
