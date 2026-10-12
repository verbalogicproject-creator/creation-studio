import type { Command } from "commander";
import fs from "node:fs";
import path from "node:path";
import { edgesOf } from "@creation-studio/glassbox";
import { SqliteIndex } from "@creation-studio/glassbox/sqlite";
import { checkSurfaceGraph, loadSurfaceGraph, surfaceRoot } from "@creation-studio/synth/surface";

/** Repair provenance by exact quote only. Ambiguous/missing evidence is never guessed. */
export function relocateFindings(root: string, file = "packages/synth/src/node/surface/findings.json") {
  const target = path.resolve(root, file);
  const findings = JSON.parse(fs.readFileSync(target, "utf8")) as Array<{ id: string; evidence: { source: string; lines: [number, number]; quote: string } }>;
  const relocated: Array<{ id: string; from: [number, number]; to: [number, number] }> = [];
  const problems: Array<{ id: string; source: string; matches: number; problem: string }> = [];
  for (const finding of findings) {
    const { source, lines, quote } = finding.evidence;
    let text: string;
    try { text = fs.readFileSync(path.resolve(root, source.split("#")[0]), "utf8"); }
    catch { problems.push({ id: finding.id, source, matches: 0, problem: "Source could not be read." }); continue; }
    if (text.split("\n").slice(lines[0] - 1, lines[1]).join("\n").includes(quote)) continue;
    const matches: number[] = [];
    if (quote) for (let at = text.indexOf(quote); at !== -1; at = text.indexOf(quote, at + 1)) matches.push(at);
    if (matches.length !== 1) {
      problems.push({ id: finding.id, source, matches: matches.length, problem: "Quote must occur exactly once; lines unchanged." });
      continue;
    }
    const start = text.slice(0, matches[0]).split("\n").length;
    const to: [number, number] = [start, start + quote.split("\n").length - 1];
    relocated.push({ id: finding.id, from: lines, to });
    finding.evidence.lines = to;
  }
  if (relocated.length) fs.writeFileSync(target, JSON.stringify(findings, null, 2) + "\n");
  return { ok: problems.length === 0, relocated, problems };
}

export function registerSurfaceTools(program: Command, out: (human: string, data: unknown) => void) {
  const surface = program.command("surface").description("Inspect declared DAW facts. Local; no model or spending.");
  surface.command("relocate").description("Relocate finding source lines by unique exact quotes.").action(() => {
    const result = relocateFindings(surfaceRoot);
    out([`Relocated ${result.relocated.length} findings.`, ...result.problems.map((p) => `${p.id}: ${p.source}: ${p.matches} matches; ${p.problem}`)].join("\n"), result);
    if (!result.ok) process.exitCode = 1;
  });
  surface.command("check").description("Check integrity, determinism and committed graph drift.").action(() => {
    const result = checkSurfaceGraph();
    out([result.ok ? "Surface graph is current; integrity passed." : "Surface graph check failed.", ...result.issues.map((i) => `${i.severity}: ${i.check}: ${i.subject}: ${i.message}`)].join("\n"), result);
    if (!result.ok) process.exitCode = 1;
  });
  surface.command("show").argument("<id>").description("Show a node and its admitted edges.").action((id: string) => {
    const graph = loadSurfaceGraph(), node = graph.nodes.find((n) => n.id === id && n.admission === "admitted");
    if (!node) throw new Error(`Unknown admitted surface node: ${id}`);
    const edges = edgesOf(graph, id);
    out(`${node.id}\n${node.summary}\n${node.file_path}:${node.lines[0]}-${node.lines[1]}\n${node.source_hash}\n${edges.map((e) => `${e.type}\t${e.src}\t${e.tgt}`).join("\n")}`, { node, edges });
  });
  surface.command("find").argument("<words...>").description("Search admitted nodes with weighted FTS5.").action((words: string[]) => {
    const graph = loadSurfaceGraph(), byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const index = new SqliteIndex(graph.nodes.map((n) => ({ ...n, content: typeof n.extra.content === "string" ? n.extra.content : "" })));
    try {
      const results = index.search(words.join(" ")).map((hit) => ({ ...hit, node: byId.get(hit.id)! }));
      out(results.length ? results.map((r) => `${r.id}\t${r.node.name}\t${r.node.file_path}:${r.node.lines[0]}`).join("\n") : "No declared surface facts matched.", { results });
    } finally { index.close(); }
  });
}
