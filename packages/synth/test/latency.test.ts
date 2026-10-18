import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compileSong } from "../src/engine/compile.ts";
import { createShared, decodeWav, encodeWav, RenderAhead, views } from "../src/index.ts";
import { renderSongToFile } from "../src/node/render.ts";
import { installedModules, loadModules } from "../src/node/faust.ts";
import { Song } from "../src/schema/song.ts";
import { bus, channel, fixtures, infos, measure, node, patch, song } from "./latency-fixtures.ts";
import zeroPrograms from "./latency-zero-programs.json";

/** Each distinct output/send route from each channel to the master. */
function paths(s: Song): string[][] {
  const follow = (id: string, output: string | undefined, sends: Song["channels"][number]["sends"], prefix: string[]): string[][] => {
    const targets = [{ key: `${id}/strip`, bus: output }, ...sends.map((x) => ({ key: `${id}/send/${x.bus}`, bus: x.bus }))];
    return targets.flatMap((x) => {
      const keys = [...prefix, x.key];
      if (!x.bus) return [keys];
      const b = s.buses.find((b) => b.id === x.bus)!;
      return follow(b.id, b.output, b.sends, keys);
    });
  };
  return s.channels.flatMap((c) => follow(c.id, c.output, c.sends, []));
}

describe("INV-015: measured impulses", () => {
  for (const f of fixtures) it(f.name, () => {
    const m = measure(f.song);
    expect(m.master).toEqual([16 + m.c.latency]);
    expect(m.keyError).toBe(0);
    // Measure paths separately: a missing wet contribution cannot pass just because dry arrives.
    for (const keys of paths(f.song)) expect(measure(f.song, 128, keys).master).toEqual(m.master);
    for (const [key, at] of Object.entries(m.taps).filter(([key]) => key.endsWith("/strip"))) {
      const skip = m.c.stripLatencies?.[key] ?? 0;
      expect(at.map((x) => x - skip)).toEqual([16]);
    }
    expect(measure(f.song, 17).master).toEqual(m.master);
    expect(measure(f.song, 17).taps).toEqual(m.taps);
  });

  it("aligns multiple returns with different latency, including their dry route", () => {
    const s = song({ channels: [channel("dry", { sends: [{ bus: "r", levelDb: 0, pre: true }, { bus: "s", levelDb: 0, pre: false }] })], buses: [bus("r", { inserts: patch(node("one")) }), bus("s", { inserts: patch(node("one"), node("two")) })] });
    for (const keys of paths(s)) expect(measure(s, 128, keys).master).toEqual([90]);
  });

  it("copies each key delay separately when readers need different arrivals", () => {
    const key = { from: { kind: "channel", id: "dry" }, tap: "pre" };
    const s = song({ channels: [channel("dry"), channel("wet", { inserts: patch(node("one"), node("sc", "keyed", key)) }), channel("later", { inserts: patch(node("one"), node("two"), node("sc", "keyed", key)) })] });
    const m = measure(s);
    expect(m.keyError).toBe(0);
    expect(m.taps["wet/sc/probe1"]).toEqual([53]);
    expect(m.taps["later/sc/probe1"]).toEqual([90]);
    expect(m.master).toEqual([90]);
  });

  it("aligns keys into return and group inserts after a latent main input", () => {
    for (const kind of ["return", "group"]) {
      const s = song({ channels: [channel("dry"), channel("wet", { output: "r", inserts: patch(node("one")) })], buses: [bus("r", { kind, inserts: patch(node("sc", "keyed", { from: { kind: "channel", id: "dry" }, tap: "post" })) })] });
      const m = measure(s);
      expect(m.keyError).toBe(0);
      expect(m.master).toEqual([53]);
    }
  });

  it("refuses a return-to-return send loop, even with one send off", () => {
    // Literal bypasses Song.parse's validator to exercise the compiler's independent refusal.
    const s = song({ buses: [bus("a", { sends: [{ bus: "b" }] }), bus("b")] });
    s.buses[1]!.sends.push({ bus: "a", levelDb: 0, pre: false, on: false });
    expect(() => compileSong(s, infos)).toThrow(/Routing loops/);
  });

  it("leaves bypassed latent inserts at zero latency", () => {
    const s = song({ channels: [channel("dry"), channel("wet", { inserts: patch({ ...node("la"), bypass: true }) })] });
    expect(measure(s).master).toEqual([16]);
    expect(compileSong(s, infos).latency).toBe(0);
  });

  it("preserves the complete pre-change programs when all module latencies are zero", () => {
    const zero = new Map([...infos].map(([id, m]) => [id, { ...m, latencySamples: 0 }]));
    for (const f of fixtures) {
      const hash = createHash("sha256").update(JSON.stringify(compileSong(f.song, zero))).digest("hex");
      expect(hash, f.name).toBe(zeroPrograms[f.name as keyof typeof zeroPrograms]);
    }
  });
});

it("exports channel, return and master stems and freezes at their own latency (real limiter)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "inv015-stems-"));
  try {
    const s = Song.parse({ ...song({ channels: [channel("dry", { sends: [{ bus: "r", levelDb: 0, pre: true }] }), channel("wet", { inserts: patch(node("la", "limiter")) })], buses: [bus("r", { inserts: patch(node("la", "limiter")), sends: [{ bus: "s", levelDb: 0 }] }), bus("s", { inserts: patch(node("la", "limiter")) })], master: { inserts: patch(node("la", "limiter")) } }),
      patterns: ["dry", "wet"].map((id) => ({ id: `p-${id}`, kind: "audio", name: "Impulse", channel: id, lengthBeats: 0.1, asset: { id: "impulse" }, srcIn: 0, srcOut: 0.05 })),
      lanes: ["dry", "wet"].map((id) => ({ id, channel: id, blocks: [{ id: `b-${id}`, pattern: `p-${id}`, start: 0, length: 0.1 }] })),
    });
    const wav = encodeWav([Float32Array.from({ length: 2400 }, (_, i) => i === 512 ? 0.1 : 0)], 48000, { format: "f32" });
    const resolveSample = () => wav;
    const options = { to: 0.1, tailSeconds: 0, resolveSample };
    const r = renderSongToFile(s, path.join(dir, "mix.wav"), { ...options, stems: { dir: path.join(dir, "stems") } });
    // An export carries the one output guard (playback's is the browser's, after the engine): compare with an export-style compile.
    expect(r.latencySamples).toBe(compileSong(s, installedModules(), { outputGuard: true }).latency);
    const onset = (file: string) => decodeWav(new Uint8Array(fs.readFileSync(file))).channels[0]!.findIndex((x) => Math.abs(x) > 1e-6);
    expect(onset(r.file)).toBe(512);
    for (const stem of r.stems) expect(onset(stem.file), stem.name).toBe(512);
    for (const id of ["dry", "wet"]) {
      const f = renderSongToFile(s, path.join(dir, `${id}-freeze.wav`), { ...options, channel: id });
      expect(onset(f.file)).toBe(512);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});


it("reports total routing latency to the transport, including after graph edits", () => {
  const s = song({ channels: [channel("dry", { sends: [{ bus: "r", levelDb: 0, pre: true }] })], buses: [bus("r", { inserts: patch(node("la", "limiter")) })] });
  const modules = installedModules(), c = compileSong(s, modules);
  const ra = new RenderAhead(views(createShared(8192)), { song: s, infos: modules, modules: loadModules(c.types), sampleRate: 48000 });
  expect(ra.keys.latency).toBe(c.latency);
  expect(ra.keys.latency).toBeGreaterThan(0);
  s.buses[0]!.inserts = Song.parse({ ...s, buses: [bus("r")] }).buses[0]!.inserts;
  ra.setSong(s);
  expect(ra.keys.latency).toBe(0);
});
