import { describe, expect, it } from "vitest";
import { psyTemplate } from "../pages/Synth/template.ts";
import { headNode } from "../pages/Synth/params.ts";
import { windowTitle } from "./titles.ts";

describe("windowTitle", () => {
  const song = psyTemplate();
  const bass = song.channels.find((c) => headNode(c)?.module.id === "psybass")!;
  it("names plugins and instruments by owner and module", () => {
    expect(windowTitle({ type: "instrument", ref: { kind: "channel", id: bass.id } }, song)).toBe(`${bass.name}, Psy Bass`);
    expect(windowTitle({ type: "plugin", ref: { kind: "node", address: { owner: { kind: "channel", id: bass.id }, patch: "instrument", node: headNode(bass)!.id } } }, song)).toBe(`${bass.name}, Psy Bass`);
  });
  it("falls back to the registry title", () => {
    expect(windowTitle({ type: "mixer", ref: { kind: "song" } }, song)).toBe("Mixer");
    expect(windowTitle({ type: "plugin", ref: { kind: "node", address: { owner: { kind: "master" }, patch: "inserts", node: "gone" } } }, song)).toBe("Plugin");
  });
  it("names a pattern window", () => {
    const p = song.patterns[0]!;
    expect(windowTitle({ type: "roll", ref: { kind: "pattern", id: p.id } }, song)).toBe(`Piano roll, ${p.name}`);
  });
});
