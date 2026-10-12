// Run: node --import tsx apps/web/scripts/audition-presets.ts <output-folder>
// Four bars at 145 BPM; one bypass reference per module. No cloud calls.
import fs from "node:fs";
import path from "node:path";
import { applyEnvelope, chainOf, Song, type NodeAddress, type PatchEdge } from "@creation-studio/synth";
import { factoryPresets, renderSongToFile } from "@creation-studio/synth/node";
import { psyTemplate } from "../src/pages/Synth/template.ts";
const dir = process.argv[2];
if (!dir) throw new Error("Give an output folder as the first argument.");
fs.mkdirSync(dir, { recursive: true });
const modulators = new Set(["lfo", "random"]);
const returns = new Set(["room", "zita", "space", "delay"]);
const files: string[] = [], failures: { file: string; error: string }[] = [];
const presets = factoryPresets().filter((p) => p.module.id !== "envfollow");
const modules = [...new Set(presets.map((p) => p.module.id))];
/** The part a preset is heard on, from its tags: drums, the kick, the whole mix (bus and master presets) or, by default, the bass. */
type Source = "bass" | "drums" | "kick" | "mix";
function sourceOf(tags: readonly string[], module: string): Source {
  // Returns are heard on the drums' send; Utility needs a stereo source (the drums' hats are panned apart).
  if (returns.has(module) || module === "utility") return "drums";
  if (module === "limiter" || tags.includes("master") || tags.includes("bus")) return "mix";
  if (tags.includes("drums")) return "drums";
  if (tags.includes("kick")) return "kick";
  return "bass";
}
function setup(module: { id: string; version: string }, bypass: boolean, source: Source = "bass"): { song: Song; address: NodeAddress } {
  const song = psyTemplate(() => "2026-10-11");
  song.seed = 731;
  song.loop.end = 16;
  song.lanes[0]!.blocks[0]!.length = 16;
  // Each audition isolates this module from the template's existing processing and sends.
  song.buses = [];
  song.master.inserts = chainOf([]);
  for (const c of song.channels) { c.inserts = chainOf([]); c.sends = []; }
  const bass = song.channels.find((c) => c.id === "bass")!;
  const node = { id: "audition", module, state: { params: {}, data: {} }, bypass };
  if (modulators.has(module.id)) {
    song.channels.find((c) => c.id === "bass")!.solo = true;
    bass.instrument!.nodes.push(node);
    song.connections.push({ id: "audition-cutoff", source: { kind: "modulator", channel: "bass", ref: node.id }, target: { kind: "instrument", channel: "bass", param: "cutoff" }, min: 180, max: 2200, curve: "linear", mode: "set", depth: 1, invert: false, smoothMs: 0, on: !bypass });
    return { song: Song.parse(song), address: { owner: { kind: "channel", id: "bass" }, patch: "instrument", node: node.id } };
  }
  if (returns.has(module.id)) {
    song.buses.push({ id: "audition-return", name: "Audition return", kind: "return", inserts: chainOf([node]), volDb: 0, pan: 0, mute: false, sends: [] });
    // Hats, clap and zap give echoes and reverb a fitting rhythmic source.
    song.channels.find((c) => c.id === "drums")!.sends.push({ bus: "audition-return", levelDb: -3, pre: false, on: true });
    // Only the drums and their echoes or space: the effect is the point of the audition.
    song.channels.find((c) => c.id === "drums")!.solo = true;
    // A bypassed return is silent, preserving the dry reference.
    if (bypass) song.buses[0]!.mute = true;
    return { song: Song.parse(song), address: { owner: { kind: "bus", id: "audition-return" }, patch: "inserts", node: node.id } };
  }
  const drums = song.channels.find((c) => c.id === "drums")!;
  if (module.id === "utility") {
    drums.instrument!.nodes[0]!.state.params["pad3/pan"] = -0.5;
    drums.instrument!.nodes[0]!.state.params["pad4/pan"] = 0.5;
  }
  const src: Source = module.id === "utility" ? "drums" : source;
  const owner = src === "mix" ? song.master : song.channels.find((c) => c.id === src)!;
  // Solo the part the module processes, so the preset is the whole difference you hear (the whole mix needs no solo).
  if (src !== "mix") (owner as (typeof song.channels)[number]).solo = true;
  // Feed dynamics a hot signal, then compensate after the chain, so every threshold is exercised.
  if (module.id === "comp" || module.id === "limiter") {
    const gain = module.id === "comp" ? 18 : 6;
    owner.inserts = chainOf([{ id: "input-trim", module: { id: "utility", version: "0.1.0" }, state: { params: { gain }, data: {} }, bypass: false }, node]);
    owner.volDb -= gain;
  } else owner.inserts = chainOf([node]);
  const edge = (id: string, from: string, port: string, to: string, input: string): PatchEdge => ({ id, kind: "audio", from: { node: from, port }, to: { node: to, port: input }, delaySamples: 0 });
  // Parallel utilities need all inputs connected for their mix settings to be heard.
  if (module.id === "mix") {
    owner.inserts.edges = ["in", "in2", "in3", "in4"].map((port, i) => edge(`input${i}`, "in", "out", node.id, port));
    owner.inserts.edges.push(edge("output", node.id, "out", "out", "in"));
  }
  if (module.id === "blend") {
    owner.inserts.nodes.push({ id: "quiet-branch", module: { id: "utility", version: "0.1.0" }, state: { params: { gain: -6 }, data: {} }, bypass: false });
    owner.inserts.edges = [edge("dry", "in", "out", node.id, "in"), edge("branch", "in", "out", "quiet-branch", "in"), edge("wet", "quiet-branch", "out", node.id, "b"), edge("output", node.id, "out", "out", "in")];
  }
  // Crossover's first output is the low band: audition the isolated body, not a neutral recombination.
  return { song: Song.parse(song), address: { owner: src === "mix" ? { kind: "master" } : { kind: "channel", id: src }, patch: "inserts", node: node.id } };
}
function render(song: Song, file: string) {
  try {
    renderSongToFile(song, path.join(dir, file), { from: 0, to: 16, tailSeconds: 2, format: "s24", resolveSample: (id) => id.startsWith("kitwav-") ? fs.readFileSync(new URL(`../public/kits/psy-starter/${id.slice(7)}.wav`, import.meta.url)) : undefined });
    files.push(file); console.log(file);
  } catch (error) { failures.push({ file, error: String(error) }); console.error(`${file}: ${error}`); }
}
for (const id of modules) {
  const set = presets.filter((p) => p.module.id === id);
  // One bypassed reference per source the module's presets use, named for it.
  for (const src of new Set(set.map((p) => sourceOf(p.tags, id)))) render(setup(set[0]!.module, true, src).song, `${id}-bypassed-${src}.wav`);
  for (const preset of set) {
    const { song, address } = setup(preset.module, false, sourceOf(preset.tags, id));
    try {
      const applied = applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `audition-${id}-${preset.id}`, commands: [{ op: "apply_preset", address, preset }] });
      render(applied.song, `${id}-${preset.id}-on-${sourceOf(preset.tags, id)}.wav`);
    } catch (error) { failures.push({ file: `${id}-${preset.id}.wav`, error: String(error) }); }
  }
}
fs.writeFileSync(path.join(dir, "manifest.json"), `${JSON.stringify({ bars: 4, bpm: 145, files, failures }, null, 2)}\n`);
console.log(`${files.length} WAVs; ${failures.length} failures.`);
if (failures.length) process.exitCode = 1;
