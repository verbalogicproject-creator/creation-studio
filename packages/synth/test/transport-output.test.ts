import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTransport } from "../src/host/browser/transport.ts";
import { attachOutputTap, releaseOutputTap } from "../../../apps/web/src/debug/output.ts";
import { Song } from "../src/index.ts";
import { loadModuleCode, installedModules, wamDir } from "../src/node/faust.ts";

class Node {
  connections = new Set<Node>();
  channelCount = 2;
  channelCountMode = "max";
  channelInterpretation = "speakers";
  port = { postMessage: vi.fn(), onmessage: null, onmessageerror: null };
  onprocessorerror: (() => void) | null = null;
  constructor(readonly context: Context, readonly name: string) { context.nodes.push(this); }
  connect(to: Node) { this.connections.add(to); return to; }
  disconnect(to?: Node) { if (to) this.connections.delete(to); else this.connections.clear(); }
}
class Context {
  nodes: Node[] = [];
  destination = new Node(this, "destination");
  sampleRate = 48000;
  baseLatency = 0;
  audioWorklet = { addModule: vi.fn(async () => undefined) };
  createGain() { return new Node(this, "mono"); }
  createChannelSplitter() { return new Node(this, "tap"); }
  createAnalyser() { return Object.assign(new Node(this, "analyser"), { fftSize: 2048 }); }
  inputs(to: Node) { return this.nodes.filter((n) => n.connections.has(to)); }
}
afterEach(() => { releaseOutputTap(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("browser final output graph", () => {
  it("feeds destination only from the output limiter, and taps it in stereo and mono", async () => {
    const ctx = new Context();
    const terminate = vi.fn();
    vi.stubGlobal("self", { crossOriginIsolated: true });
    vi.stubGlobal("Worker", class {
      onmessage: ((e: { data: unknown }) => void) | undefined;
      terminate = terminate;
      postMessage(msg: { type: string }) {
        if (msg.type === "init") queueMicrotask(() => {
          this.onmessage?.({ data: { type: "ready", keys: { channels: {}, buses: {}, master: "master/strip", latency: 37 } } });
          this.onmessage?.({ data: { type: "cpu", cpu: { load: 0.25, loadPeak: 0.6, ringMs: 400, underruns: 0 } } });
        });
      }
    });
    vi.stubGlobal("AudioWorkletNode", Node);
    // Fetch is fixture-backed: no network. compileStreaming returns the committed limiter module.
    vi.stubGlobal("fetch", async (url: URL) => ({ json: async () => ({ ...JSON.parse(fs.readFileSync(path.join(wamDir, "limiter", path.basename(url.pathname)), "utf8")), cpu: { percentOfCore: 12, per: "instance" } }) }));
    vi.spyOn(WebAssembly, "compileStreaming").mockResolvedValue(loadModuleCode("limiter").module);
    const song = Song.parse({ schemaVersion: 1, id: "t", title: "T", created: "x", updated: "x" });
    song.master.inserts.nodes.push({ id: "fx", module: { id: "limiter", version: "1" }, state: { params: {} } });
    const t = await createTransport(ctx as unknown as AudioContext, song, { runtimeUrl: "http://fixture/wam/_runtime/" });
    try {
      expect(t.stats().cpu).toEqual({ load: 0.25, loadPeak: 0.6, ringMs: 0, underruns: 0 });
      expect(t.stats().stretchFallbacks).toEqual({ count: 0, latest: [] }); // the stretch guard (LABS §119): beside the CPU stats, not inside them
      expect(t.stats().budget).toBe(12);
      const externalLatency = installedModules().get("limiter")!.latencySamples;
      expect(t.audibleFrame()).toBe(-37 - externalLatency);
      expect(t.position()).toBeCloseTo((-37 - externalLatency) / 48000 * 2);
      expect(Object.keys(t.stats().cpu).sort()).toEqual(["load", "loadPeak", "ringMs", "underruns"]);
      const output = t.output as unknown as Node;
      const player = t.node as unknown as Node;
      expect(output.name).toBe("studio-output-limiter");
      expect(ctx.inputs(ctx.destination)).toEqual([output]);
      expect(ctx.inputs(output)).toEqual([player]);
      for (const mono of [false, true, true, false]) {
        t.setMono(mono);
        attachOutputTap(t.output);
        expect(ctx.inputs(ctx.destination)).toEqual([output]);
        const tap = ctx.nodes.filter((n) => n.name === "tap").at(-1)!;
        expect(ctx.inputs(tap)).toEqual([output]);
        const input = ctx.inputs(output);
        expect(input).toHaveLength(1);
        expect(input[0]!.name).toBe(mono ? "mono" : "studio-player");
        if (mono) expect(ctx.inputs(input[0]!)).toEqual([player]);
      }
      releaseOutputTap();
    } finally { t.destroy(); }
    expect(ctx.inputs(ctx.destination)).toEqual([]);
    expect(ctx.nodes.every((n) => n.connections.size === 0)).toBe(true);
    expect(terminate).toHaveBeenCalledOnce();
  });
});
