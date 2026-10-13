// DK1b spikes (docs/reviews/how-it-works-2026-10-11.md §7.4): the graph planner, the song's routing
// dependency graph, the feedback ring, and both module loaders building their facts from the spec.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { chainEdges, GRAPH_IN, GRAPH_OUT, planGraph, type GraphEdge, type GraphNode } from "../src/engine/graph.ts";
import { busNode, chNode, MASTER, routeOrder, songRouteOrder } from "../src/engine/deps.ts";
import { guard, RingDelay } from "../src/engine/ringdelay.ts";
import { installedModules } from "../src/node/faust.ts";
import { Song, type PortSpec } from "../src/index.ts";

const stereo = (name: string, direction: "in" | "out", role: "main" | "key" = "main"): PortSpec => ({ name, kind: "audio", direction, channels: 2, role, optional: role === "key" });
const fx = (id: string, latency = 0, extra: PortSpec[] = []): GraphNode => ({ id, latency, ports: [stereo("in", "in"), stereo("out", "out"), ...extra] });
const edge = (id: string, from: string, to: string, more: Partial<GraphEdge> = {}, fromPort = "out", toPort = "in"): GraphEdge => ({ id, from: { node: from, port: fromPort }, to: { node: to, port: toPort }, ...more });

describe("the graph planner", () => {
  it("plans a v1 chain exactly as the old compiler ran it: one after another, latencies added", () => {
    const nodes = [fx("eq"), fx("comp", 10), fx("lim", 96)];
    const plan = planGraph(nodes, chainEdges(["eq", "comp", "lim"]));
    expect(plan.problems).toEqual([]);
    expect(plan.order).toEqual(["eq", "comp", "lim"]);
    expect(plan.latency).toBe(106);
    expect(plan.inputs.comp!.in!.map((i) => [i.from.node, i.align])).toEqual([["eq", 0]]);
    expect(chainEdges([]).map((e) => e.id)).toEqual(["e-in-out"]);
  });

  it("sums only edges into the same port, and never mixes a key into the main input", () => {
    const comp = fx("comp", 0, [stereo("key", "in", "key")]);
    const plan = planGraph([fx("a"), fx("b"), comp], [
      edge("e1", GRAPH_IN, "a"), edge("e2", GRAPH_IN, "b"),
      edge("e3", "a", "comp"), edge("e4", "b", "comp", {}, "out", "key"), edge("e5", "comp", GRAPH_OUT),
    ]);
    expect(plan.problems).toEqual([]);
    expect(plan.inputs.comp!.in!.map((i) => i.edge)).toEqual(["e3"]);
    expect(plan.inputs.comp!.key!.map((i) => i.edge)).toEqual(["e4"]);
  });

  it("lines up parallel branches at the merge by delaying the earlier one", () => {
    // in → dry → mix; in → lim (96) → mix: the dry branch waits 96 samples.
    const mix: GraphNode = { id: "mix", latency: 0, ports: [stereo("a", "in"), stereo("b", "in"), stereo("out", "out")] };
    const plan = planGraph([fx("dry"), fx("lim", 96), mix], [
      edge("e1", GRAPH_IN, "dry"), edge("e2", GRAPH_IN, "lim"), edge("e3", "dry", "mix", {}, "out", "a"), edge("e4", "lim", "mix", {}, "out", "b"), edge("e5", "mix", GRAPH_OUT),
    ]);
    expect(plan.inputs.mix!.a![0]!.align).toBe(96);
    expect(plan.inputs.mix!.b![0]!.align).toBe(0);
    expect(plan.latency).toBe(96);
  });

  it("sums several edges into one port in edge-id order, whatever the array order", () => {
    const edges = [edge("z", "b", "c"), edge("a", GRAPH_IN, "a1"), edge("m", "a1", "c"), edge("q", GRAPH_IN, "b"), edge("o", "c", GRAPH_OUT)];
    const plan = planGraph([fx("a1"), fx("b"), fx("c")], edges);
    expect(plan.inputs.c!.in!.map((i) => i.edge)).toEqual(["m", "z"]);
    expect(planGraph([fx("a1"), fx("b"), fx("c")], [...edges].reverse()).inputs).toEqual(plan.inputs);
  });

  it("refuses a loop without delay, and a feedback delay shorter than a block", () => {
    expect(planGraph([fx("a"), fx("b")], [edge("e1", "a", "b"), edge("e2", "b", "a")]).problems[0]).toMatch(/loop without a delay/);
    const short = planGraph([fx("a"), fx("b")], [edge("e1", GRAPH_IN, "a"), edge("e2", "a", "b"), edge("e3", "b", "a", { delaySamples: 64 }), edge("e4", "b", GRAPH_OUT)]);
    expect(short.problems[0]).toMatch(/at least 128/);
  });

  it("accepts a block-long feedback edge, reads it from a ring and leaves it out of latency alignment", () => {
    const plan = planGraph([fx("a", 10), fx("b")], [edge("e1", GRAPH_IN, "a"), edge("e2", "a", "b"), edge("e3", "b", "a", { delaySamples: 480, gain: 0.5 }), edge("e4", "b", GRAPH_OUT)]);
    expect(plan.problems).toEqual([]);
    const fb = plan.inputs.a!.in!.find((i) => i.edge === "e3")!;
    expect(fb).toMatchObject({ feedback: true, delay: 480, align: 0, gain: 0.5 });
    expect(plan.latency).toBe(10);
  });

  it("does not compensate an intentional forward delay", () => {
    const plan = planGraph([fx("a")], [edge("e1", GRAPH_IN, "a", { delaySamples: 1000 }), edge("e2", GRAPH_IN, GRAPH_OUT), edge("e3", "a", GRAPH_OUT)]);
    expect(plan.problems).toEqual([]);
    expect(plan.latency).toBe(0);
    expect(plan.inputs.a!.in![0]!).toMatchObject({ delay: 1000, feedback: false });
  });

  it("reports unknown ports, wrong directions, reserved ids and disconnected nodes", () => {
    const plan = planGraph([fx("a"), fx("lonely"), fx("in")], [edge("e1", GRAPH_IN, "a", {}, "out", "nope"), edge("e2", "a", GRAPH_OUT, {}, "in", "in"), edge("e3", GRAPH_IN, GRAPH_OUT)]);
    expect(plan.problems.join(" ")).toMatch(/reserved or repeated/);
    expect(plan.problems.join(" ")).toMatch(/no audio input "nope"/);
    expect(plan.problems.join(" ")).toMatch(/no audio output "in"/);
    expect(plan.disconnected).toEqual(["a", "lonely"]);
  });

  it("marks channel conversions between mono and stereo ports", () => {
    const mono: GraphNode = { id: "m", latency: 0, ports: [{ ...stereo("in", "in"), channels: 1 }, { ...stereo("out", "out"), channels: 1 }] };
    const plan = planGraph([mono], [edge("e1", GRAPH_IN, "m"), edge("e2", "m", GRAPH_OUT)]);
    expect(plan.inputs.m!.in![0]!.convert).toBe("stereo-to-mono");
    expect(plan.inputs[GRAPH_OUT]!.in![0]!.convert).toBe("mono-to-stereo");
  });
});

const song = (patch: Record<string, unknown>) => Song.parse({ schemaVersion: 1, id: "s", title: "S", created: "x", updated: "x", ...patch });

describe("the routing dependency graph", () => {
  it("orders sources before what they feed, the master last", () => {
    const s = song({
      channels: [{ id: "kick", name: "K", kind: "instrument" }, { id: "pad", name: "P", kind: "instrument", sends: [{ bus: "verb" }], output: "grp", sidechainFrom: "kick" }],
      buses: [{ id: "grp", name: "G", kind: "group" }, { id: "verb", name: "V", kind: "return" }],
    });
    const { order, problems } = songRouteOrder(s);
    expect(problems).toEqual([]);
    expect(order.indexOf(chNode("kick"))).toBeLessThan(order.indexOf(chNode("pad")));
    expect(order.indexOf(chNode("pad"))).toBeLessThan(order.indexOf(busNode("grp")));
    expect(order.at(-1)).toBe(MASTER);
  });

  it("finds mixed loops: a bus sending to a bus that outputs back to it", () => {
    const s = song({ buses: [{ id: "a", name: "A", kind: "return", output: "b" }, { id: "b", name: "B", kind: "return" }] });
    const r = songRouteOrder(s, [{ kind: "send", from: busNode("b"), to: busNode("a") }]);
    expect(r.problems[0]).toMatch(/loop.*output and send/);
  });

  it("finds a track keyed from its own group", () => {
    const s = song({ channels: [{ id: "pad", name: "P", kind: "instrument", output: "grp" }], buses: [{ id: "grp", name: "G", kind: "group" }] });
    expect(songRouteOrder(s, [{ kind: "key", from: busNode("grp"), to: chNode("pad") }]).problems[0]).toMatch(/key and output/);
  });

  it("counts a send that is off: switching it on must never make a loop", () => {
    const s = song({ channels: [{ id: "a", name: "A", kind: "instrument", output: "g", sends: [{ bus: "r", on: false }] }], buses: [{ id: "g", name: "G", kind: "group" }, { id: "r", name: "R", kind: "return", output: "g" }] });
    expect(songRouteOrder(s).problems).toEqual([]);
    expect(songRouteOrder(s, [{ kind: "send", from: busNode("g"), to: busNode("r") }]).problems).toHaveLength(1);
  });

  it("refuses self-feeding and unknown owners", () => {
    expect(routeOrder([chNode("a")], [{ kind: "key", from: chNode("a"), to: chNode("a") }]).problems[0]).toMatch(/keys from itself/);
    expect(routeOrder([chNode("a")], [{ kind: "output", from: chNode("a"), to: busNode("x") }]).problems[0]).toMatch(/isn't in the song/);
  });
});

describe("the feedback ring", () => {
  const signal = (n: number) => Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.37) + i * 1e-4);
  const run = (delay: number, chunk: number, x: Float32Array) => {
    const ring = new RingDelay(delay, 1), out = new Float32Array(x.length), tmp = [new Float32Array(chunk)];
    for (let at = 0; at < x.length; at += chunk) {
      const n = Math.min(chunk, x.length - at);
      ring.read(tmp, n);
      out.set(tmp[0]!.subarray(0, n), at);
      ring.write([x.subarray(at, at + n)], n);
    }
    return out;
  };

  it("delays by exactly N samples, the same at any chunk size", () => {
    const x = signal(5000);
    for (const [delay, chunk] of [[128, 128], [480, 128], [480, 37], [1000, 128]] as const) {
      const y = run(delay, chunk, x);
      for (let i = 0; i < x.length; i++) expect(y[i]).toBe(i < delay ? 0 : x[i - delay]);
    }
  });

  it("refuses to read more than its length in one block (a feedback delay shorter than a block)", () => {
    expect(() => new RingDelay(64, 1).read([new Float32Array(128)], 128)).toThrow(/at least a block/);
  });

  it("keeps a loop with too much gain bounded", () => {
    // A 128-sample loop whose edge asks for gain 4: the guard caps it below 1 and soft-clips, so it stays in [-1, 1] and decays.
    const ring = new RingDelay(128, 1), a = [new Float32Array(128)];
    let peak = 0, last = 0;
    a[0]![0] = 1;
    for (let b = 0; b < 400; b++) {
      const fb = [new Float32Array(128)];
      ring.read(fb, 128);
      guard(fb[0]!, 128, 4);
      const x = b === 0 ? a[0]! : fb[0]!;
      for (const v of x) peak = Math.max(peak, Math.abs(v));
      last = Math.max(...x.map(Math.abs));
      ring.write([x], 128);
    }
    expect(peak).toBeLessThanOrEqual(1);
    expect(last).toBeLessThan(0.05);
  });

  it("clears on seek", () => {
    const r = new RingDelay(128, 1), o = [new Float32Array(128)];
    r.write([new Float32Array(128).fill(1)], 128);
    r.clear();
    r.read(o, 128);
    expect(o[0]!.every((v) => v === 0)).toBe(true);
  });
});

describe("module facts from the spec", () => {
  const wam = path.resolve(import.meta.dirname, "../../../apps/web/public/wam");

  it("give both loaders the same facts as before, plus the spec, for every installed module", () => {
    for (const [id, info] of installedModules()) {
      expect(info.spec?.id, id).toBe(id);
      if (info.native) expect([info.inputs, info.outputs], id).toEqual([info.spec?.ports.some((p) => p.kind === "audio" && p.direction === "in") ? 2 : 0, 2]); // a container effect (Chain Canvas) takes audio in
      else {
        const meta = JSON.parse(fs.readFileSync(path.join(wam, id, "dsp-meta.json"), "utf8"));
        expect([info.inputs, info.outputs], id).toEqual([meta.inputs, meta.outputs]);
      }
    }
  });

  it("require utility modules to declare their ports (derived ports would read a 4-input mix as a sidechain)", () => {
    for (const id of fs.readdirSync(wam).filter((d) => fs.existsSync(path.join(wam, d, "descriptor.json")))) {
      const desc = JSON.parse(fs.readFileSync(path.join(wam, id, "descriptor.json"), "utf8"));
      if (desc.category === "utility") expect(Array.isArray(desc.ports), `${id} is a utility without explicit ports`).toBe(true);
    }
  });
});
