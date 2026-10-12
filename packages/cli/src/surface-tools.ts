import type { Command } from "commander";
import { edgesOf } from "@creation-studio/glassbox";
import { SqliteIndex } from "@creation-studio/glassbox/sqlite";
import { checkSurfaceGraph, loadSurfaceGraph } from "@creation-studio/synth/surface";

export function registerSurfaceTools(program: Command, out: (human: string, data: unknown) => void) {
  const surface = program.command("surface").description("Inspect declared DAW facts. Local; no model or spending.");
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
