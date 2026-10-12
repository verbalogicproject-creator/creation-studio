// SAG declarations are data only: the Node graph must never load the web registry or React.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contentHash, stableJson, type Edge, type Node } from "@creation-studio/glassbox";

export const sagSurfaceFile = "apps/web/public/sag-surface.json";
export type SagDeclaration = {
  windows: { id: string; idPattern: string; type: string; name: string; multi: boolean; command: string; words?: string[] }[];
  commands: { id: string; name: string; words: string[] }[];
  modules: { id: string; name: string; words?: string[]; parameters: { name: string; words: string[]; idPattern: string; plates: { id: string; name: string }[] }[] }[];
  auxiliary: { window: { actions: string[] }; face: { actions: string[] }; ears?: { controls: { id: string; name: string; userClick?: boolean }[] } };
  families: { browserSections: string[]; sourceKinds: string[] };
};

/** Mutates the extraction's working lists once, before declare() validates the join. */
export function addSagSurface(root: string, nodes: Node[], edges: Edge[]): void {
  const bytes = readFileSync(join(root, sagSurfaceFile), "utf8"), surface = JSON.parse(bytes) as SagDeclaration;
  const lines: [number, number] = [1, bytes.split("\n").length], sagSourceHash = contentHash(bytes);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const add = (type: string, qualname: string, name: string, tags: string[], extra: Record<string, unknown>) => {
    const node: Node = { id: `${type}::${qualname}`, type, qualname, name, file_path: sagSurfaceFile, lines, summary: name, tags, extra: { ...extra, sagSourceHash }, source_hash: contentHash(stableJson({ name, tags, extra, sagSourceHash })), admission: "admitted" };
    nodes.push(node); byId.set(node.id, node); return node.id;
  };
  const edge = (type: string, src: string, tgt: string) => edges.push({ type, src, tgt, confidence: 1, origin: "declared", admission: "admitted", extra: {} });
  const augment = (id: string, tags: string[], sagId: string) => {
    const node = byId.get(id);
    if (!node) throw new Error(`SAG declaration does not join a graph node: ${id}`);
    node.tags = [...new Set([...node.tags, ...tags])];
    node.extra = { ...node.extra, sagId, sagSourceHash };
    node.source_hash = contentHash(stableJson({ previous: node.source_hash, tags: node.tags, extra: node.extra }));
  };
  for (const w of surface.windows) add("window", w.type, w.name, w.words ?? [], {
    sagId: w.idPattern, sagBaseId: w.id, multi: w.multi,
    sagWindowActions: surface.auxiliary.window.actions,
    ...(w.type === "plugin" ? { sagFaceActions: surface.auxiliary.face.actions } : {}),
    ...(w.type === "samples" ? { sagFamilies: surface.families } : {}),
  });
  for (const c of surface.commands) add("command", c.id.slice(2), c.name, c.words, { sagId: c.id });
  for (const control of surface.auxiliary.ears?.controls ?? []) {
    const id = add("command", control.id.slice(2), control.name, ["Ears", control.name], { sagId: control.id, userClick: control.userClick ?? false });
    edge("opens", id, "window::ears");
  }
  for (const w of surface.windows) if (byId.has(`command::${w.command.slice(2)}`)) edge("opens", `command::${w.command.slice(2)}`, `window::${w.type}`);
  for (const m of surface.modules) {
    augment(`module::${m.id}`, m.words ?? [], `b:modules:${m.id}`);
    const plates = new Map(m.parameters.flatMap((p) => p.plates).map((p) => [p.id, p]));
    for (const p of plates.values()) {
      const id = add("plate", `${m.id}/${p.id}`, p.name, [p.name], { module: m.id, sagId: `plate:${m.id}/${p.id}` });
      edge("has_plate", `module::${m.id}`, id);
    }
    for (const p of m.parameters) {
      const id = `param::${m.id}#${p.name}`;
      augment(id, p.words, p.idPattern);
      for (const plate of p.plates) edge("on_plate", id, `plate::${m.id}/${plate.id}`);
    }
  }
}
