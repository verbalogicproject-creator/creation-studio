import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { contentHash, type Node } from "@creation-studio/glassbox";

export const evidenceRoot = fileURLToPath(new URL("../../../../../", import.meta.url));
/** Inclusive lines are read afresh: changed/missing sources cannot become packed evidence. */
export function verifiedExcerpt(node: Node, root = evidenceRoot): string {
  try {
    const lines = fs.readFileSync(path.join(root, node.file_path), "utf8").split("\n");
    const [start, end] = node.lines;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end > lines.length) throw new Error("Invalid source range");
    const text = lines.slice(start - 1, end).join("\n");
    if (contentHash(text) !== node.source_hash) throw new Error("Changed source hash");
    return text;
  } catch {
    throw new Error(`stale_evidence: ${node.id}: source hash or lines no longer match.`);
  }
}
