// Song format 1 → 2 (DK1c, `docs/reviews/how-it-works-2026-10-11.md` §7.2): runs inside `Song.parse`, so every
// path that reads a stored song (server load, version restore, `.csp` import, tests' fixtures) gets format 2.
// It keeps the OLD EXECUTABLE MEANING exactly: the old compiler ran a patch's non-modulator nodes one after
// another in execution order (audio edges only ordered them), so the upgrade writes that chain as explicit
// edges, `in → n1 → … → out` (an instrument patch: `root → … → out`), drops the legacy audio edges and keeps
// event and modulation edges. Bypassed nodes stay in the chain. Edge ids are deterministic, so upgrading twice
// gives the same song. A v1 channel's `sidechainFrom` becomes the key of its inserts.
import { executionOrder, PATCH_IN, PATCH_OUT, type Patch } from "./patch.ts";
import type { Song } from "./song.ts";

/** Native modulators make no audio and stay out of the chain. */
const MODULATORS = new Set(["lfo", "envfollow", "random"]);

export const chainEdgeId = (from: string, to: string) => `e-${from}-${to}`;

/** A v1 patch as a v2 chain (also used for Sounds, which still carry v1-shaped inserts). */
export function chainPatch(patch: Patch, instrument: boolean): Patch {
  let order: string[];
  try { order = executionOrder(patch); } catch { order = patch.nodes.map((n) => n.id); }
  const byId = new Map(patch.nodes.map((n) => [n.id, n]));
  const audio = order.filter((id) => !MODULATORS.has(byId.get(id)!.module.id));
  const kept = patch.edges.filter((e) => e.kind !== "audio");
  if (instrument && audio.length === 0) return { ...patch, edges: kept };
  const path = instrument ? [...audio, PATCH_OUT] : [PATCH_IN, ...audio, PATCH_OUT];
  const edges = path.slice(1).map((to, i) => ({ id: chainEdgeId(path[i]!, to), kind: "audio" as const, from: { node: path[i]!, port: "out" }, to: { node: to, port: "in" }, delaySamples: 0 }));
  return { ...patch, edges: [...edges, ...kept] };
}

/** Upgrade a parsed song to format 2. A format-2 song is returned as it is. */
export function upgradeSong(song: Song): Song {
  if (song.schemaVersion === 2) return rootFirst(song);
  return rootFirst({
    ...song,
    schemaVersion: 2,
    channels: song.channels.map((c) => {
      const { sidechainFrom, ...rest } = c;
      let inserts = chainPatch(c.inserts, false);
      // v1 fed the key to every insert with more than two inputs; the compiler still uses a key only on such a module, so
      // giving it to every non-modulator insert keeps that meaning exactly.
      if (sidechainFrom !== undefined) {
        const key = { from: { kind: "channel" as const, id: sidechainFrom }, tap: "pre" as const };
        inserts = { ...inserts, nodes: inserts.nodes.map((n) => (MODULATORS.has(n.module.id) ? n : { ...n, key })) };
      }
      return { ...rest, ...(c.instrument ? { instrument: chainPatch(c.instrument, true) } : {}), inserts };
    }),
    buses: song.buses.map((b) => ({ ...b, inserts: chainPatch(b.inserts, false) })),
    master: { ...song.master, inserts: chainPatch(song.master.inserts, false) },
  });
}

/**
 * The invariant every reader relies on: a channel's instrument (its first non-modulator node) is `nodes[0]` of its patch.
 * Edges carry the graph, so the order of `nodes` has no meaning for the sound; a song where a modulator came first (an
 * imported or hand-edited one) is reordered on parse, and every other song is returned unchanged (the same object).
 */
function rootFirst(song: Song): Song {
  const fix = song.channels.findIndex((c) => { const n = c.instrument?.nodes; return n !== undefined && n.length > 1 && MODULATORS.has(n[0]!.module.id) && n.some((x) => !MODULATORS.has(x.module.id)); });
  if (fix < 0) return song;
  return {
    ...song,
    channels: song.channels.map((c) => {
      const nodes = c.instrument?.nodes;
      if (!c.instrument || !nodes || !MODULATORS.has(nodes[0]?.module.id ?? "")) return c;
      const root = nodes.findIndex((x) => !MODULATORS.has(x.module.id));
      if (root < 0) return c;
      return { ...c, instrument: { ...c.instrument, nodes: [nodes[root]!, ...nodes.slice(0, root), ...nodes.slice(root + 1)] } };
    }),
  };
}
