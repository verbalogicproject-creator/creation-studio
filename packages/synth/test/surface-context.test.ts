import { describe, expect, it } from "vitest";
import { psyTemplate } from "../../../apps/web/src/pages/Synth/template.ts";
import { extractSurfaceGraph } from "../src/node/surface/extract.ts";
import { retrieve } from "../src/node/surface/retrieve.ts";
import { gate } from "../src/node/surface/gate.ts";

describe("workspace context in retrieval", () => {
  const graph = extractSurfaceGraph();
  const song = psyTemplate(() => "fixture");
  it("only ranks: what is on screen never makes a request that names nothing pass the gate", () => {
    const context = { focusedWindow: "w:mixer", openWindows: ["w:mixer", "w:routing"] };
    expect("kind" in gate(graph, song, "make the wobble faster", context)).toBe(true);
    expect("kind" in gate(graph, song, "make the wobble faster")).toBe(true);
  });
  it("adds a context signal only to hits the request already reached, and is deterministic", () => {
    const context = { focusedWindow: "w:mixer", openWindows: ["w:mixer"] };
    const a = retrieve(graph, "turn the bass level down", { song, context }), b = retrieve(graph, "turn the bass level down", { song, context });
    expect(a).toEqual(b);
    const plain = new Set(retrieve(graph, "turn the bass level down", { song }).hits.map((h) => h.id));
    for (const h of a.hits) if (h.signals.context) expect(plain.has(h.id)).toBe(true);
  });
});
