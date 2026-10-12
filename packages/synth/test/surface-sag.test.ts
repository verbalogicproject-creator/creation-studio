import fs from "node:fs";
import { expect, it, vi } from "vitest";
import { checkSurfaceGraph, extractSurfaceGraph } from "../src/node/surface/extract.ts";
import { contextSeeds, resolveSagId } from "../src/node/surface/context.ts";
import { sagSurfaceFile, type SagDeclaration } from "../src/node/surface/sag.ts";

vi.mock("node:fs", async (actual) => {
  const real = await actual<typeof import("node:fs")>();
  const readFileSync = vi.fn(real.readFileSync);
  return { ...real, readFileSync, default: { ...real.default, readFileSync } };
});
const graph = extractSurfaceGraph();
const surface = JSON.parse(fs.readFileSync(new URL("../../../apps/web/public/sag-surface.json", import.meta.url), "utf8")) as SagDeclaration;
it("joins declared SAG windows, commands, module plates and parameter aliases", () => {
  for (const w of surface.windows) {
    expect(resolveSagId(graph, w.id)).toContain(`window::${w.type}`);
    if (surface.commands.some((c) => c.id === w.command)) expect(graph.edges).toContainEqual(expect.objectContaining({ type: "opens", src: `command::${w.command.slice(2)}`, tgt: `window::${w.type}` }));
  }
  for (const c of surface.commands) {
    expect(resolveSagId(graph, c.id)).toEqual([`command::${c.id.slice(2)}`]);
    expect(graph.nodes.find((n) => n.extra.sagId === c.id)?.tags).toEqual(c.words);
  }
  for (const m of surface.modules) for (const p of m.parameters) {
    const param = graph.nodes.find((n) => n.id === `param::${m.id}#${p.name}`)!;
    expect(param.extra.sagId).toBe(p.idPattern);
    expect(param.tags).toEqual(expect.arrayContaining(p.words));
    for (const plate of p.plates) {
      expect(graph.nodes.some((n) => n.id === `plate::${m.id}/${plate.id}`)).toBe(true);
      expect(graph.edges).toContainEqual(expect.objectContaining({ type: "has_plate", src: `module::${m.id}`, tgt: `plate::${m.id}/${plate.id}` }));
      expect(graph.edges).toContainEqual(expect.objectContaining({ type: "on_plate", src: param.id, tgt: `plate::${m.id}/${plate.id}` }));
    }
  }
});
it("detects even metadata-only SAG drift and names the regeneration order", () => {
  const original = vi.mocked(fs.readFileSync).getMockImplementation()!;
  const spy = vi.mocked(fs.readFileSync).mockImplementation(((file: fs.PathOrFileDescriptor, options: unknown) => {
    const bytes = original(file, options as BufferEncoding);
    if (!String(file).endsWith(sagSurfaceFile)) return bytes;
    const changed = JSON.parse(String(bytes)); changed.counts.windows += 1;
    return JSON.stringify(changed);
  }) as typeof fs.readFileSync);
  try {
    const drift = checkSurfaceGraph().issues.find((i) => i.check === "drift");
    expect(drift?.message).toMatch(/UPDATE_SAG_SURFACE=1.*UPDATE_SURFACE_GRAPH=1/);
  } finally { spy.mockImplementation(original); }
});
it("seeds a focused plugin's module through an admitted live instance, deterministically", () => {
  const live = structuredClone(graph), module = live.nodes.find((n) => n.id === "module::proeq")!;
  const sagId = "w:plugin:master/inserts/eq";
  live.nodes.push({ ...module, id: "module::live-eq", qualname: "live-eq", extra: { sagId } });
  live.edges.push({ type: "instance_of", src: "module::live-eq", tgt: module.id, admission: "admitted", confidence: 1, origin: "declared", extra: {} });
  const context = { focusedWindow: sagId, openWindows: [sagId, "w:mixer"], selection: ["p:master/inserts/eq#b1_freq", "c:invented"] };
  const seeds = contextSeeds(live, context);
  expect(seeds).toContain("module::proeq");
  expect(seeds).toContain("param::proeq#b1_freq");
  expect(new Set(seeds).size).toBe(seeds.length);
  expect(contextSeeds(live, context)).toEqual(seeds);
  expect(contextSeeds(graph, { focusedWindow: "w:invented" })).toEqual([]);
  expect(contextSeeds(graph)).toEqual([]);
});
