// Song-level checks that a schema can't express: references between parts of the document.
import { PATCH_IN, PATCH_OUT, validatePatch, type Patch } from "./schema/patch.ts";
import { instrumentRoot, RESERVED_OWNER_IDS } from "./schema/address.ts";
import { planGraph, type GraphNode } from "./engine/graph.ts";
import { songRouteOrder } from "./engine/deps.ts";
import { cableNode, modulationNode, modulationOrder, modulationTargetKey } from "./engine/modulation.ts";
import { isModType, MOD_PARAMS } from "./engine/modulators.ts";
import { sourceKey as cableSourceKey } from "./engine/nodes.ts";
import { allNodes, nodeAt } from "./schema/address.ts";
import { Song } from "./schema/song.ts";
import { CANVAS_FEEDBACK_MAX_GAIN, CANVAS_SEP, CHAIN_CANVAS, ChainCanvasData } from "./schema/chaincanvas.ts";

export type Problem = { severity: "error" | "warning"; path: string; message: string };

/**
 * A patch's audio graph through the planner (engine/graph.ts): loops without a delay, feedback shorter than a block, and
 * delays out of range. Ports are taken from the edges themselves, so this runs without module descriptors; a port a module
 * lacks is caught where descriptors are known (the compiler and the faces).
 */
function graphProblems(patch: Patch): string[] {
  const audio = patch.edges.filter((e) => e.kind === "audio" && "port" in e.to);
  if (audio.length === 0) return [];
  const ports = new Map<string, Map<string, "in" | "out">>();
  const add = (node: string, port: string, dir: "in" | "out") => { if (node === PATCH_IN || node === PATCH_OUT) return; (ports.get(node) ?? ports.set(node, new Map()).get(node)!).set(`${dir}:${port}`, dir); };
  for (const e of audio) { add(e.from.node, e.from.port, "out"); add(e.to.node, (e.to as { port: string }).port, "in"); }
  const nodes: GraphNode[] = patch.nodes.map((n) => ({ id: n.id, latency: 0, ports: [...(ports.get(n.id) ?? new Map()).entries()].map(([k, dir]) => ({ name: k.slice(dir.length + 1), kind: "audio" as const, direction: dir, channels: 2, role: "main" as const, optional: false })) }));
  const edges = audio.map((e) => ({ id: e.id, from: e.from, to: e.to as { node: string; port: string }, delaySamples: e.delaySamples, ...(e.gain === undefined ? {} : { gain: e.gain }) }));
  return planGraph(nodes, edges).problems.filter((m) => !/reserved or repeated/.test(m));
}

/** Parse and check a song. Errors make it invalid; warnings are shown but allowed. */
export function validateSong(input: unknown): { song: Song | null; problems: Problem[] } {
  const parsed = Song.safeParse(input);
  if (!parsed.success) {
    return { song: null, problems: parsed.error.issues.map((i) => ({ severity: "error" as const, path: i.path.join("."), message: i.message })) };
  }
  const song = parsed.data;
  const problems: Problem[] = [];
  const err = (path: string, message: string) => problems.push({ severity: "error", path, message });
  const warn = (path: string, message: string) => problems.push({ severity: "warning", path, message });

  const unique = (items: { id: string }[], what: string) => {
    const seen = new Set<string>();
    for (const x of items) {
      if (seen.has(x.id)) err(what, `Two ${what} are called ${x.id}.`);
      seen.add(x.id);
    }
    return seen;
  };
  const channels = unique(song.channels, "channels");
  const buses = unique(song.buses, "buses");
  // Format 2: a cable or a key names its owner by id alone, so a channel and a bus may not share one, and "master" is the master's.
  for (const id of channels) if (buses.has(id)) err(`buses.${id}`, `A channel and a bus are both called ${id}. Rename one.`);
  for (const id of [...channels, ...buses]) if (RESERVED_OWNER_IDS.includes(id)) err(id, `"${id}" is the master's name; a track or bus can't use it.`);
  const patchChecks = (where: string, patch: Patch | undefined) => {
    if (!patch) return;
    for (const p of validatePatch(patch)) err(where, p.message);
    for (const m of graphProblems(patch)) err(where, m);
    for (const n of patch.nodes) {
      if (n.id.includes(CANVAS_SEP)) err(`${where}.${n.id}`, `Node id ${n.id} contains "${CANVAS_SEP}", which joins a Chain Canvas and its inner nodes. Rename it.`);
      if (n.module.id === CHAIN_CANVAS) canvasChecks(`${where}.${n.id}`, n.id, n.state.data);
    }
    for (const n of patch.nodes) if (n.key) {
      const ok = n.key.from.kind === "channel" ? channels.has(n.key.from.id) : buses.has(n.key.from.id);
      if (!ok) err(`${where}.${n.id}.key`, `${n.id} takes its key from ${n.key.from.kind} ${n.key.from.id}, which isn't in the song.`);
    }
  };
  /** A Chain Canvas's own graph: parses, follows the patch rules, holds no canvas, keeps loops below unity, and its macros, mix and solo name inner nodes. */
  const canvasChecks = (where: string, id: string, data: unknown) => {
    const parsed = ChainCanvasData.safeParse(data);
    if (!parsed.success) { err(where, `Chain Canvas ${id} has data that doesn't read: ${parsed.error.issues[0]?.message ?? "invalid"}.`); return; }
    const { graph, macros, mix, solo } = parsed.data;
    const inner: Patch = { nodes: graph.nodes, edges: graph.edges, macros: [] };
    for (const p of validatePatch(inner)) err(where, p.message);
    // A canvas compiles to one Faust program (Faust first, 2026-10-13), where a loop's `~` runs per sample: one sample of
    // delay is enough, so the block engine's 128-sample feedback minimum doesn't apply inside a canvas.
    for (const m of graphProblems(inner)) if (!/closes a loop with/.test(m)) err(where, m);
    const ids = new Set(graph.nodes.map((n) => n.id));
    for (const n of graph.nodes) {
      if (n.module.id === CHAIN_CANVAS) err(`${where}.${n.id}`, `Chain Canvas ${id} holds another Chain Canvas (${n.id}); a canvas holds effects only.`);
      if (n.id.includes(CANVAS_SEP)) err(`${where}.${n.id}`, `Node id ${n.id} in Chain Canvas ${id} contains "${CANVAS_SEP}". Rename it.`);
    }
    for (const e of graph.edges) if (e.delaySamples > 0 && (e.gain ?? 0) > CANVAS_FEEDBACK_MAX_GAIN) err(`${where}.${e.id}`, `Loop wire ${e.id} in Chain Canvas ${id} has gain ${e.gain}; a loop stays at ${CANVAS_FEEDBACK_MAX_GAIN} or below.`);
    const slots = new Set<number>();
    for (const m of macros) {
      if (slots.has(m.slot)) err(`${where}.macros`, `Chain Canvas ${id} has two macros in slot ${m.slot}.`);
      slots.add(m.slot);
      for (const t of m.targets) if (!ids.has(t.node)) err(`${where}.macros`, `Macro ${m.slot} of Chain Canvas ${id} targets ${t.node}, which isn't in the canvas.`);
    }
    for (const n of Object.keys(mix)) if (!ids.has(n)) err(`${where}.mix`, `Chain Canvas ${id} sets the mix of ${n}, which isn't in the canvas.`);
    if (solo !== undefined && !ids.has(solo)) err(`${where}.solo`, `Chain Canvas ${id} solos ${solo}, which isn't in the canvas.`);
  };
  const patterns = new Map(song.patterns.map((p) => [p.id, p]));
  for (const p of song.patterns) {
    if (p.kind !== "automation") continue;
    const sh = song.shapes.find((x) => x.id === p.shape);
    if (!sh) err(`patterns.${p.id}`, `Modulation pattern ${p.id} uses shape ${p.shape}, which isn't in the song.`);
    else if (sh.clock.kind !== "blocks") err(`patterns.${p.id}`, `Modulation pattern ${p.id} uses shape ${p.shape}, whose clock is "${sh.clock.kind}": a shape placed by blocks needs the clock "blocks".`);
  }
  unique(song.patterns, "patterns");
  unique(song.lanes, "lanes");
  unique(song.sections, "sections");
  unique(song.takes, "takes");
  unique(song.lanes.flatMap((l) => l.blocks), "blocks");

  for (const p of song.patterns) {
    if (p.kind === "midi") {
      for (const [ch, notes] of Object.entries(p.notes)) {
        if (!channels.has(ch)) err(`patterns.${p.id}.notes.${ch}`, `Pattern ${p.id} has notes for channel ${ch}, which doesn't exist.`);
        unique(notes, `notes in ${p.id}/${ch}`);
        for (const n of notes) if (n.start >= p.lengthBeats) warn(`patterns.${p.id}`, `Note ${n.id} starts after the end of pattern ${p.id}, so it never plays.`);
      }
    } else if (p.kind === "audio" && !channels.has(p.channel)) err(`patterns.${p.id}.channel`, `Audio pattern ${p.id} plays on channel ${p.channel}, which doesn't exist.`);
  }
  for (const lane of song.lanes) {
    if (lane.channel !== null && !song.channels.some((c) => c.id === lane.channel)) err(`lanes.${lane.id}.channel`, `Lane ${lane.id} calls track ${lane.channel} home, which doesn't exist.`);
    for (const b of lane.blocks) if (!patterns.has(b.pattern)) err(`lanes.${lane.id}.blocks.${b.id}`, `Block ${b.id} uses pattern ${b.pattern}, which doesn't exist.`);
    for (const b of lane.blocks) {
      const p = patterns.get(b.pattern);
      if (p && !(b.offset >= 0 && b.offset < p.lengthBeats)) err(`lanes.${lane.id}.blocks.${b.id}`, `Block ${b.id} starts ${b.offset} beats into a pattern that is ${p.lengthBeats} beats long.`);
    }
  }
  for (const ch of song.channels) {
    for (const s of ch.sends) if (!buses.has(s.bus)) err(`channels.${ch.id}.sends`, `Channel ${ch.id} sends to bus ${s.bus}, which doesn't exist.`);
    if (ch.output && !buses.has(ch.output)) err(`channels.${ch.id}.output`, `Channel ${ch.id} outputs to ${ch.output}, which isn't a bus.`);
    if (ch.duckFrom && !channels.has(ch.duckFrom.channel)) err(`channels.${ch.id}.duckFrom`, `Channel ${ch.id} ducks from ${ch.duckFrom.channel}, which doesn't exist.`);
    if (ch.sidechainFrom && !channels.has(ch.sidechainFrom)) err(`channels.${ch.id}.sidechainFrom`, `Channel ${ch.id} takes a sidechain from ${ch.sidechainFrom}, which doesn't exist.`);
    if (ch.source) {
      const kit = song.channels.find((c) => c.id === ch.source!.channel);
      const root = kit?.instrument ? instrumentRoot(kit.instrument) : undefined;
      if (!kit) err(`channels.${ch.id}.source`, `Channel ${ch.id} plays a pad of ${ch.source.channel}, which doesn't exist.`);
      else if (root?.module.id !== "drumkit") err(`channels.${ch.id}.source`, `Channel ${ch.id} plays a pad of ${kit.name}, which isn't a Drum Kit.`);
      const twin = song.channels.find((c) => c.id < ch.id && c.source?.channel === ch.source!.channel && c.source.pad === ch.source!.pad);
      if (twin) err(`channels.${ch.id}.source`, `Pad ${ch.source.pad} of ${ch.source.channel} plays on both ${twin.id} and ${ch.id}; a pad has one output.`);
    }
    if (ch.kind === "instrument" && !ch.instrument && !ch.source) warn(`channels.${ch.id}`, `Instrument channel ${ch.id} has no instrument yet.`);
    patchChecks(`channels.${ch.id}.instrument`, ch.instrument);
    patchChecks(`channels.${ch.id}.inserts`, ch.inserts);
  }
  for (const bus of song.buses) {
    if (bus.output && !buses.has(bus.output)) err(`buses.${bus.id}.output`, `Bus ${bus.id} outputs to ${bus.output}, which isn't a bus.`);
    for (const s of bus.sends) if (!buses.has(s.bus)) err(`buses.${bus.id}.sends`, `Bus ${bus.id} sends to ${s.bus}, which doesn't exist.`);
    patchChecks(`buses.${bus.id}.inserts`, bus.inserts);
  }
  patchChecks("master.inserts", song.master.inserts);
  // One routing graph for outputs, sends and keys (engine/deps.ts): no loop of any mix of them.
  for (const m of songRouteOrder(song).problems) if (!/isn't in the song/.test(m)) err("routing", m);
  const nodeIds = new Set([...song.channels.flatMap((c) => [...(c.instrument?.nodes ?? []), ...c.inserts.nodes]), ...song.buses.flatMap((b) => b.inserts.nodes), ...song.master.inserts.nodes].map((n) => n.id));
  for (const m of song.macros) for (const t of m.targets) if (!nodeIds.has(t.target.node)) err(`macros.${m.id}`, `Macro ${m.name} targets node ${t.target.node}, which isn't in the song.`);
  // The patch bay (bay.ts): every cable names things that exist, never targets itself, and chains never loop.
  const channelIds = new Set(song.channels.map((c) => c.id));
  const ownerIds = new Set([...channelIds, ...song.buses.map((b) => b.id), "master"]);
  const controlIds = new Set(song.surface.controls.map((c) => c.id));
  const macroKey = (channel: string, ref: string) => `macro:${channel}/${ref}`;
  const macroIds = new Set(song.channels.flatMap((c) => (c.instrument?.macros ?? []).map((m) => macroKey(c.id, m.id))));
  const nodeOf = (owner: string) => (owner === "master" ? song.master.inserts.nodes : (song.channels.find((c) => c.id === owner)?.inserts.nodes ?? song.buses.find((b) => b.id === owner)?.inserts.nodes ?? []));
  const sourceKey = (s: Song["connections"][number]["source"]) => (s.kind === "control" ? `control:${s.ref}` : s.kind === "macro" ? macroKey(s.channel, s.ref) : `${s.kind}:${"channel" in s ? s.channel : ""}/${s.ref}`);
  const targetKey = (t: Song["connections"][number]["target"]) => (t.kind === "control" ? `control:${t.ref}` : t.kind === "macro" ? macroKey(t.channel, t.ref) : t.kind === "instrument" ? `instrument:${t.channel}/${t.param}` : t.kind === "insert" ? `insert:${t.owner}/${t.node}/${t.param}` : `strip:${t.owner}/${t.param}${t.bus ? "/" + t.bus : ""}`);
  const edges = new Map<string, string[]>();
  // MIDI controllers (2026-10-13): unique ids, links that name a control and a target that exist.
  const midiControlIds = unique(song.midi.controls, "MIDI controls");
  unique(song.midi.links, "MIDI links");
  for (const l of song.midi.links) {
    const at = `midi.links.${l.id}`, t = l.target;
    if (!midiControlIds.has(l.control)) err(at, `MIDI link ${l.id} uses control ${l.control}, which isn't in the song.`);
    if (t.kind === "control" && !controlIds.has(t.ref)) err(at, `MIDI link ${l.id} moves control ${t.ref}, which isn't on the surface.`);
    if (t.kind === "macro" && !macroIds.has(macroKey(t.channel, t.ref))) err(at, `MIDI link ${l.id} moves macro ${t.ref} of ${t.channel}, which doesn't exist.`);
    if (t.kind === "strip") {
      if (!ownerIds.has(t.owner)) err(at, `MIDI link ${l.id} moves the strip of ${t.owner}, which isn't in the song.`);
      if (t.param === "sendLevel" && !t.bus) err(at, `MIDI link ${l.id} moves a send but names no bus.`);
    }
    if (t.kind === "param") {
      const node = nodeAt(song, { owner: t.owner, patch: t.patch, ...(t.canvas === undefined ? {} : { canvas: t.canvas }), node: t.node });
      if (!node) err(at, `MIDI link ${l.id} moves ${t.param} of ${t.node}, which isn't in the song.`);
    }
    if (l.min === l.max) warn(at, `MIDI link ${l.id} has no reach (min equals max).`);
  }
  // Oracle grids (C2, 2026-10-14): one per Oracle track; a cell sits on a real row, one per (row, column); ready ⇔ audio.
  unique(song.oracle, "Oracle grids");
  for (const o of song.oracle) {
    const at = `oracle.${o.id}`;
    const ch = song.channels.find((c) => c.id === o.id);
    if (!ch) { err(at, `An Oracle grid belongs to track ${o.id}, which isn't in the song.`); continue; }
    if (ch.instrument === undefined || instrumentRoot(ch.instrument)?.module.id !== "oracle") err(at, `Track ${ch.name} has an Oracle grid but its instrument isn't Oracle.`);
    const rows = unique(o.rows, `rows of the Oracle on ${ch.name}`);
    unique(o.cells, `cells of the Oracle on ${ch.name}`);
    unique(o.scenes, `scenes of the Oracle on ${ch.name}`);
    const places = new Set<string>();
    for (const c of o.cells) {
      const cat = `${at}.cells.${c.id}`;
      if (!rows.has(c.row)) err(cat, `Cell ${c.id} sits on row ${c.row}, which the Oracle on ${ch.name} doesn't have.`);
      const place = `${c.row}/${c.col}`;
      if (places.has(place)) err(cat, `Two cells share row ${c.row}, column ${c.col + 1} of the Oracle on ${ch.name}.`);
      places.add(place);
      if ((c.status === "ready") !== (c.asset !== undefined)) err(cat, c.status === "ready" ? `Cell ${c.id} is ready but has no audio.` : `Cell ${c.id} has audio but says it is ${c.status}.`);
      if (c.view !== "full" && !c.stems) err(cat, `Cell ${c.id} plays its ${c.view} stem but has no stems.`);
      if (c.status === "ready" && !c.lengthBeats) err(cat, `Cell ${c.id} is ready but has no length.`);
    }
    if (o.keys && !o.cells.some((c) => c.id === o.keys!.cell)) err(at, `The keys of the Oracle on ${ch.name} play cell ${o.keys.cell}, which isn't in its grid.`);
  }
  for (const c of song.connections) {
    const at = `connections.${c.id}`;
    const s = c.source, t = c.target;
    if (s.kind === "control" && !controlIds.has(s.ref)) err(at, `Cable ${c.id} starts at control ${s.ref}, which isn't on the surface.`);
    if (s.kind === "shape") {
      const shape = song.shapes.find((x) => x.id === s.ref), layer = shape?.layers.find((l) => l.id === s.layer);
      if (!shape) err(at, `Cable ${c.id} starts at shape ${s.ref}, which doesn't exist.`);
      else if (!layer) err(at, `Cable ${c.id} starts at layer ${s.layer} of shape ${shape.name || shape.id}, which doesn't exist.`);
      else if (s.axis === "z" && !layer.z) err(at, `Cable ${c.id} reads the second value (z) of layer ${layer.name || layer.id}, which has none painted.`);
    }
    if (s.kind === "macro" && !macroIds.has(macroKey(s.channel, s.ref))) err(at, `Cable ${c.id} starts at macro ${s.ref} of ${s.channel}, which doesn't exist.`);
    if (s.kind === "midi" && !midiControlIds.has(s.ref)) err(at, `Cable ${c.id} starts at MIDI control ${s.ref}, which isn't in the song.`);
    if ((s.kind === "note" || s.kind === "meter") && !channelIds.has(s.channel)) err(at, `Cable ${c.id} starts at channel ${s.channel}, which isn't in the song.`);
    // INV-016: a modulator lives in any patch of a channel, a bus or the master; `channel` names its owner.
    if (s.kind === "modulator") {
      if (!ownerIds.has(s.channel)) err(at, `Cable ${c.id} starts at owner ${s.channel}, which isn't in the song.`);
      else if (!modulationNode(song, s.channel, s.ref)) err(at, `Cable ${c.id} starts at modulator ${s.ref} of ${s.channel}, which doesn't exist or is ambiguous.`);
    }
    if (t.kind === "control" && !controlIds.has(t.ref)) err(at, `Cable ${c.id} ends at control ${t.ref}, which isn't on the surface.`);
    if (t.kind === "macro" && !macroIds.has(macroKey(t.channel, t.ref))) err(at, `Cable ${c.id} ends at macro ${t.ref} of ${t.channel}, which doesn't exist.`);
    if (t.kind === "instrument" && !song.channels.find((x) => x.id === t.channel)?.instrument) err(at, `Cable ${c.id} ends at the instrument of ${t.channel}, which has none.`);
    if (t.kind === "insert") {
      // An insert target also addresses a native modulator in the instrument patch: only its cable parameters are targets.
      const node = cableNode(song, t.owner, t.node);
      if (!node) err(at, `Cable ${c.id} ends at insert ${t.node} of ${t.owner}, which doesn't exist.`);
      else if (isModType(node.module.id) && !Object.hasOwn(MOD_PARAMS[node.module.id], t.param)) err(at, `Cable ${c.id} ends at ${t.param} of modulator ${t.node} of ${t.owner}, which isn't a cable parameter.`);
    }
    if (t.kind === "strip" && !ownerIds.has(t.owner)) err(at, `Cable ${c.id} ends at strip ${t.owner}, which isn't in the song.`);
    if (t.kind === "strip" && t.param === "sendLevel" && !t.bus) err(at, `Cable ${c.id} ends at a send but names no bus.`);
    if (!(c.max !== c.min)) warn(at, `Cable ${c.id} has no reach (min equals max).`);
    const sk = sourceKey(s), tk = targetKey(t);
    // The shared keys: a modulator's own parameter is its own source (XY axes stay distinct).
    if (sk === tk || cableSourceKey(s) === modulationTargetKey(song, t)) err(at, `Cable ${c.id} targets its own source.`);
    if (t.kind === "control" || t.kind === "macro") edges.set(sk, [...(edges.get(sk) ?? []), tk]);
  }
  for (const sh of song.shapes) {
    if (sh.clock.kind === "note" && !channelIds.has(sh.clock.channel)) err(`shapes.${sh.id}`, `Shape ${sh.name || sh.id} restarts on the notes of ${sh.clock.channel}, which isn't in the song.`);
    const ids = new Set<string>();
    for (const l of sh.layers) {
      if (ids.has(l.id)) err(`shapes.${sh.id}`, `Shape ${sh.name || sh.id} has two layers called ${l.id}.`);
      ids.add(l.id);
      for (const pts of [l.points, l.z ?? []]) for (const pt of pts) if (pt.beat > sh.lengthBeats + 1e-9) err(`shapes.${sh.id}.layers.${l.id}`, `A point of layer ${l.name || l.id} lies past the shape's end.`);
    }
  }
  for (const ctl of song.surface.controls) if (ctl.type === "shape" && !(ctl.shape && song.shapes.some((x) => x.id === ctl.shape))) err(`surface.${ctl.id}`, `Surface tile ${ctl.id} shows a shape that doesn't exist.`);
  // Cycles among controls and macros (a cable from a control to a macro that feeds the control).
  const state = new Map<string, 1 | 2>();
  const visit = (n: string, path: string[]): string[] | null => {
    if (state.get(n) === 2) return null;
    if (state.get(n) === 1) return [...path, n];
    state.set(n, 1);
    for (const m of edges.get(n) ?? []) { const cyc = visit(m, [...path, n]); if (cyc) return cyc; }
    state.set(n, 2);
    return null;
  };
  // All mixed cycles (controls, macros, native modulators; every cable, on or off), from the order the engine uses.
  const mixed = modulationOrder(song).cycle;
  if (mixed) err("connections", `Cables loop: ${mixed.join(" → ")}. A source can't end up driving itself.`);
  else for (const n of edges.keys()) { const cyc = visit(n, []); if (cyc) { err("connections", `Cables loop: ${cyc.join(" → ")}. A source can't end up driving itself.`); break; } }
  // INV-016: a native modulator's node id must be unique across its owner's patches (cables address owner and node).
  for (const { address, node } of allNodes(song)) {
    const owner = address.owner.kind === "master" ? "master" : address.owner.id;
    if (!isModType(node.module.id)) continue;
    const same = [...allNodes(song)].filter((x) => (x.address.owner.kind === "master" ? "master" : x.address.owner.id) === owner && x.node.id === node.id).length;
    if (same !== 1) { err(`modulators.${owner}.${node.id}`, `Modulator ${owner}/${node.id} has an ambiguous node id across patches.`); break; }
  }
  if (song.loop.enabled && !(song.loop.end > song.loop.start)) err("loop", "The loop must end after it starts.");
  return { song: problems.some((p) => p.severity === "error") ? null : song, problems };
}
