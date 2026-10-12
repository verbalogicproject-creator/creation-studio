// Admission and sourced claims follow the glassbox contracts (credits: glassbox/NOTICE).
import { verifiedExcerpt } from "./evidence.ts";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { contentHash, type Edge, type IntegrityCheck, type Node } from "@creation-studio/glassbox";

const Finding = z.object({
  id: z.string().min(1), section: z.union([z.string().min(1), z.number().int().positive()]),
  claim: z.string().min(1), status: z.enum(["ESTABLISHED", "DIRECTIONAL", "NOT_ESTABLISHED", "REFUTED", "CONVENTION"]),
  verified_here: z.boolean(),
  evidence: z.object({ source: z.string().min(1), lines: z.tuple([z.number().int().positive(), z.number().int().positive()]), quote: z.string().min(1) }).strict(),
  about: z.array(z.string().min(1)).min(1), admission: z.enum(["admitted", "candidate", "rejected", "quarantined"]),
}).strict();
export type Finding = z.infer<typeof Finding>;
const rangeText = (root: string, file: string, lines: [number, number]) => fs.readFileSync(path.join(root, file), "utf8").split("\n").slice(lines[0] - 1, lines[1]).join("\n");

/** All admissions remain inspectable; dangling about/source ids fail strict declaration. */
export function findingFacts(root: string, input?: readonly Finding[]): { nodes: Node[]; edges: Edge[] } {
  const findings = z.array(Finding).parse(input ?? JSON.parse(fs.readFileSync(path.join(root, "packages/synth/src/node/surface/findings.json"), "utf8")));
  const nodes: Node[] = [], edges: Edge[] = [];
  const files = new Set<string>();
  for (const f of findings) {
    const file = f.evidence.source.split("#")[0], id = `finding::${f.id}`;
    let source: string;
    if (file === "LABS.md" && f.evidence.source === `LABS.md#${f.section}`) source = `labs::${f.section}`;
    else if (file === "packages/synth/src/node/copilot.ts" && f.evidence.source === file) {
      source = `file::${file}`;
      if (!files.has(file)) {
        const text = fs.readFileSync(path.join(root, file), "utf8");
        nodes.push({ id: source, type: "file", qualname: file, name: file, file_path: file, lines: [1, text.split("\n").length], summary: "Copilot host contracts.", tags: [], extra: {}, source_hash: contentHash(text), admission: "admitted" });
        files.add(file);
      }
    } else throw new Error(`Unsupported finding source: ${f.evidence.source}`);
    nodes.push({ id, type: "finding", qualname: f.id, name: f.id, file_path: file, lines: f.evidence.lines,
      summary: f.claim, tags: [f.status], extra: { status: f.status, verified_here: f.verified_here, admission: f.admission, evidence: f.evidence, section: f.section },
      source_hash: contentHash(rangeText(root, file, f.evidence.lines)), admission: f.admission });
    for (const [type, tgt] of [...f.about.map((id) => ["about", id]), ["sourced_from", source]]) {
      edges.push({ type, src: id, tgt, confidence: 1, origin: "declared", admission: f.admission, extra: {} });
    }
  }
  return { nodes, edges };
}

export const findingEvidenceCheck = (root: string): IntegrityCheck => (graph) => graph.nodes.filter((n) => n.type === "finding").flatMap((n) => {
  const evidence = n.extra.evidence as Finding["evidence"] | undefined;
  let valid = false;
  try {
    const text = verifiedExcerpt(n, root);
    valid = !!evidence && n.lines[1] >= n.lines[0] && text.includes(evidence.quote) && contentHash(text) === n.source_hash;
  } catch { /* Missing source is stale evidence too. */ }
  return valid ? [] : [{ check: "stale_evidence", severity: "error" as const, subject: n.id, message: "Finding quote or source hash no longer matches its lines.", detail: {} }];
});

/** Findings must still match their cited range and their enclosing source section/file. */
export function findingExcerpt(node: Node, nodes: ReadonlyMap<string, Node>, root?: string): string {
  const evidence = node.extra.evidence as Finding["evidence"] | undefined;
  const sourceId = node.file_path === "LABS.md" ? `labs::${node.extra.section}` : `file::${node.file_path}`;
  const source = nodes.get(sourceId);
  if (!source) throw new Error(`stale_evidence: ${node.id}: source node is missing.`);
  verifiedExcerpt(source, root);
  const text = verifiedExcerpt(node, root);
  if (!evidence || !text.includes(evidence.quote)) throw new Error(`stale_evidence: ${node.id}: quote no longer matches.`);
  return text;
}
