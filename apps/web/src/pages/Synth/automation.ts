// Shared command builder for Automate and a recorded knob ride. All edits remain one envelope on the song bus.
import { instrumentRoot, modulationNode, recordedRide, toUnit, fromUnit, specOf, resolve, curveAt, nodeAt, type Song, type NodeAddress, type ModuleSpec, type Command, type ConnectionTarget, type RideSample, type ShapePoint } from "@creation-studio/synth";
import { addCable, sameTarget, targetCatalog, reachCap, capRow, conv } from "./bay.ts";
import { newShape, addShapeCommand } from "./shapes.ts";
import { placeShapeCommands, placedOf } from "./playlist.ts";

/** Only the channel's root instrument and insert parameters are patch-bay targets. */
export function parameterTarget(song: Song, address: NodeAddress, spec: ModuleSpec, param: string): ConnectionTarget | undefined {
  if (!nodeAt(song, address) || !spec.params.find((p) => p.name === param)?.caps.cablable) return undefined;
  if (address.patch === "inserts") return { kind: "insert", owner: address.owner.kind === "master" ? "master" : address.owner.id, node: address.node, param };
  const ownerId = address.owner.kind === "channel" ? address.owner.id : undefined;
  if (ownerId !== undefined && modulationNode(song, ownerId, address.node)) return { kind: "insert", owner: ownerId, node: address.node, param };
  if (ownerId === undefined || instrumentRoot(song.channels.find((c) => c.id === ownerId)?.instrument)?.id !== address.node) return undefined;
  return { kind: "instrument", channel: ownerId, param };
}

export type Take = { samples: RideSample[]; wrapped: boolean };
export function automationActive(song: Song, target: ConnectionTarget | undefined, beat: number): boolean {
  const cable = automationOn(song, target), source = cable?.source;
  if (source?.kind !== "shape") return false;
  const shape = song.shapes.find((s) => s.id === source.ref);
  if (!shape || shape.layers.find((l) => l.id === source.layer)?.muted) return false;
  if (shape.clock.kind !== "blocks") return shape.clock.kind === "song";
  return song.lanes.some((lane) => !lane.muted && lane.blocks.some((block) => !block.muted && beat >= block.start && beat < block.start + block.length && song.patterns.some((p) => p.id === block.pattern && p.kind === "automation" && p.shape === shape.id)));
}

export function automationOn(song: Song, target: ConnectionTarget | undefined) {
  return song.connections.findLast((c) => c.on && c.source.kind === "shape" && song.shapes.some((s) => c.source.kind === "shape" && s.id === c.source.ref && s.clock.kind !== "note") && target && sameTarget(c.target, target));
}

/** Keep the old points outside the punch. Nonlinear segments crossing its edges are sampled to preserve their audible tails. */
export function replaceSpan(old: readonly ShapePoint[], points: readonly ShapePoint[], start: number, end: number, length: number): ShapePoint[] {
  const segmentAt = (beat: number) => old.findLast((p) => p.beat <= beat);
  const boundary = (beat: number): ShapePoint => {
    const segment = segmentAt(beat);
    return { beat, value: curveAt(old, beat, length, false), curve: segment?.curve ?? "linear", tension: segment?.tension ?? 0 };
  };
  const nonlinear = (p: ShapePoint | undefined) => p && (p.curve !== "hold" && (p.curve !== "linear" || p.tension !== 0));
  const sampled = (a: number, b: number, depth = 0): ShapePoint[] => {
    const first = { ...boundary(a), curve: "linear" as const, tension: 0 };
    const last = { ...boundary(b), curve: "linear" as const, tension: 0 };
    const error = Math.max(...[0.25, 0.5, 0.75].map((t) => Math.abs(curveAt(old, a + (b - a) * t, length, false) - (first.value + (last.value - first.value) * t))));
    if (error <= 1e-5 || depth >= 12) return [first, last];
    const mid = (a + b) / 2;
    return [...sampled(a, mid, depth + 1).slice(0, -1), ...sampled(mid, b, depth + 1)];
  };
  const left = old.filter((p) => p.beat < start), right = old.filter((p) => p.beat > end);
  const previous = left.at(-1), following = right[0];
  const leftEdge = start <= 0 ? [] : previous && nonlinear(previous) ? sampled(previous.beat, start) : [boundary(start)];
  const rightEdge = end >= length ? [] : following && nonlinear(segmentAt(end)) ? sampled(end, following.beat).slice(0, -1) : [boundary(end)];
  return [...left, ...leftEdge, ...points, ...rightEdge, ...right];
}

export function automationCommands(song: Song, address: NodeAddress, spec: ModuleSpec, param: string, span: { start: number; lengthBeats: number; points?: ShapePoint[] }): Command[] | { problem: string } | undefined {
  const target = parameterTarget(song, address, spec, param);
  const p = spec.params.find((p) => p.name === param);
  if (!target || !p) return undefined;
  const entry = targetCatalog(song).find((e) => sameTarget(e.target, target)) ?? { target, param: { name: param, address: param, type: "slider" as const, min: p.min, max: p.max, default: p.default, step: p.step, unit: p.unit, curve: p.curve === "log" ? "log" as const : "lin" as const } };
  const shape = newShape(song, { lengthBeats: span.lengthBeats, name: `${spec.name} ${p.label ?? param}`.slice(0, 60) });
  const base = nodeAt(song, address)?.state.params[param] ?? p.default;
  const converter = specOf(entry.param), cap = reachCap(song, target);
  const unitBase = toUnit(converter, base);
  const low = cap === undefined ? 0 : Math.max(0, Math.min(1 - cap, unitBase - cap / 2));
  const high = cap === undefined ? 1 : low + cap;
  const min = fromUnit(converter, low), max = fromUnit(converter, high);
  const value = Math.max(0, Math.min(1, (unitBase - low) / (high - low)));
  shape.layers[0]!.points = span.points ? span.points.map((point) => ({ ...point, value: Math.max(0, Math.min(1, (point.value - low) / (high - low))) })) : shape.layers[0]!.points.map((point) => ({ ...point, value }));
  const next = { ...song, shapes: [...song.shapes, shape] };
  const place = placeShapeCommands(next, shape.id);
  const cable = addCable(next, { kind: "shape", ref: shape.id, layer: shape.layers[0]!.id, axis: "y" }, entry, { mode: "set", min, max });
  if (!cable.commands) return { problem: cable.problem! };
  if (!place) return undefined;
  return [addShapeCommand(shape), ...place.commands.map((c) => c.op === "add" && c.coll === `lanes/${place.lane}/blocks` ? { ...c, item: { ...c.item, start: span.start, length: span.lengthBeats } } : c), ...cable.commands];
}

function takeRuns(samples: readonly RideSample[], loop: Song["loop"]): RideSample[][] {
  const runs: RideSample[][] = [];
  for (const s of samples) {
    if (!runs.length) runs.push([]);
    const previous = runs.at(-1)!.at(-1);
    if (previous && s.beat < previous.beat) {
      runs.at(-1)!.push({ beat: loop.end, value: previous.value });
      runs.push([{ beat: loop.start, value: s.value }]);
    }
    runs.at(-1)!.push(s);
  }
  return runs;
}

export function rideCommands(song: Song, address: NodeAddress, spec: ModuleSpec, param: string, take: Take): Command[] | undefined {
  const p = spec.params.find((p) => p.name === param);
  if (!p || !take.samples.length) return undefined;
  return rideCore(song, { target: parameterTarget(song, address, spec, param), converter: specOf(p), base: nodeAt(song, address)?.state.params[param] ?? p.default, build: (span) => automationCommands(song, address, spec, param, span) }, take);
}

/** What a ride is recorded onto: the target (a parameter, a macro or a surface control), its converter and base value, and how to build a NEW shape, block and cable for a span. */
export type RideTarget = { target: ConnectionTarget | undefined; converter: ReturnType<typeof specOf>; base: number; build: (span: { start: number; lengthBeats: number; points?: ShapePoint[] }) => Command[] | { problem: string } | undefined };

/** One recorded take as ONE list of commands: it punches over an existing automation shape of the target (only the recorded range changes), or makes a new shape, block and cable. */
export function rideCore(song: Song, t: RideTarget, take: Take): Command[] | undefined {
  const { converter } = t;
  if (!take.samples.length) return undefined;
  const cable = automationOn(song, t.target);
  const source = cable?.source;
  const shape = source?.kind === "shape" ? song.shapes.find((s) => s.id === source.ref) : undefined;
  const layer = source?.kind === "shape" ? shape?.layers.find((l) => l.id === source.layer) : undefined;
  const unit = (value: number) => {
    const v = toUnit(converter, value);
    if (!cable) return v;
    const c = conv(capRow(song, cable));
    const at = (source: number) => toUnit(converter, resolve(converter, t.base, [{ c, source }]));
    const ascending = at(1) >= at(0);
    let low = 0, high = 1;
    for (let i = 0; i < 32; i++) {
      const mid = (low + high) / 2;
      if ((at(mid) < v) === ascending) low = mid; else high = mid;
    }
    return (low + high) / 2;
  };
  let samples = take.samples.map((s) => ({ beat: s.beat, value: unit(s.value) }));
  // recordedRide sorts song beats and merges identical stamps; punch runs remain in performance order.
  let ride = recordedRide(samples);
  if (!ride) return undefined;
  if (shape && layer && source?.kind === "shape") {
    const axis = source.axis;
    let points = axis === "z" ? layer.z ?? [] : layer.points;
    const blocks = placedOf(song).filter(({ lane, block }) => !song.lanes.find((l) => l.id === lane)?.muted && !block.muted && song.patterns.some((p) => p.id === block.pattern && p.kind === "automation" && p.shape === shape.id)).sort((a, b) => a.block.start - b.block.start);
    if (shape.clock.kind === "song") {
      const start = shape.clock.start;
      const end = shape.clock.mode === "loop" ? Math.max(start + shape.lengthBeats, ...samples.map((s) => s.beat + 0.25)) : start + shape.lengthBeats;
      blocks.push({ lane: "", block: { id: "", pattern: "", start, length: end - start, offset: 0, muted: false } });
    }
    // Split at wraps; a punch through a repeated block edits the source's corresponding phase.
    const runs = takeRuns(samples, song.loop);
    let changed = false;
    for (const run of runs) {
      const recorded = recordedRide(run)!;
      for (const { block } of blocks) {
        const start = Math.max(block.start, recorded.start), end = Math.min(block.start + block.length, recorded.start + recorded.lengthBeats);
        for (let at = start; at < end - 1e-9;) {
          const local = ((at - block.start + block.offset) % shape.lengthBeats + shape.lengthBeats) % shape.lengthBeats;
          const stop = Math.min(end, at + shape.lengthBeats - local);
          const pts = [{ beat: local, value: curveAt(recorded.points, at - recorded.start, recorded.lengthBeats, false), curve: "linear" as const, tension: 0 }, ...recorded.points.filter((p) => p.beat + recorded.start > at && p.beat + recorded.start < stop).map((p) => ({ ...p, beat: local + p.beat + recorded.start - at })), { beat: local + stop - at, value: curveAt(recorded.points, stop - recorded.start, recorded.lengthBeats, false), curve: "linear" as const, tension: 0 }];
          points = replaceSpan(points, pts, local, local + stop - at, shape.lengthBeats);
          changed = true; at = stop;
        }
      }
    }
    if (changed) return [{ op: "update", coll: "shapes", id: shape.id, patch: { layers: shape.layers.map((l) => l.id !== layer.id ? l : axis === "z" ? { ...l, z: points } : { ...l, points }) } }];
    // A dormant cable has no placed span here: this take gets a new block and cable, so it still records outside the old blocks.
    samples = take.samples.map((s) => ({ beat: s.beat, value: toUnit(converter, s.value) }));
    ride = recordedRide(samples);
    if (!ride) return undefined;
  }
  let span = ride;
  if (take.wrapped) {
    const start = song.loop.start, lengthBeats = song.loop.end - start;
    if (lengthBeats <= 0 || lengthBeats > 1024) return undefined;
    let points: ShapePoint[] = [{ beat: 0, value: samples[0]!.value, curve: "linear", tension: 0 }, { beat: lengthBeats, value: samples[0]!.value, curve: "linear", tension: 0 }];
    for (const run of takeRuns(samples, song.loop)) {
      const part = recordedRide(run)!;
      const left = Math.max(0, part.start - start), right = Math.min(lengthBeats, part.start + part.lengthBeats - start);
      const clipped = part.points.map((p) => ({ ...p, beat: p.beat + part.start - start })).filter((p) => p.beat >= left && p.beat <= right);
      if (left < right) points = replaceSpan(points, clipped, left, right, lengthBeats);
    }
    span = { start, lengthBeats, points };
  }
  if (span.lengthBeats > 1024) return undefined;
  const plan = t.build(span);
  return Array.isArray(plan) ? plan : undefined;
}
