// Chain Canvas compile orchestration (2026-10-13): a canvas plays one Faust program the server compiles from its graph. When a
// canvas's STRUCTURE (nodes, wires, delays) differs from the one its recorded program was built from, ask the server to compile
// it, and when the reply is ready and the canvas still has that structure, record the hash quietly (no undo step: undoing the
// structural edit brings back the older program with the older data). Values, positions and macros never recompile. The engine
// keeps playing the previous program until the new one is loaded (retainCanvasPrograms).
import { addressKey, allNodes, canvasStructureKey, CHAIN_CANVAS, type Command, type NodeAddress, type Song } from "@creation-studio/synth";

export type CompileFetch = (input: string, init: RequestInit) => Promise<Pick<Response, "ok" | "json">>;
type Store = { getState(): { song: Song; quiet(label: string, commands: Command[]): boolean; setNotice(notice: string | undefined): void }; subscribe(fn: (s: { song: Song }, prev: { song: Song }) => void): () => void };

/** The outer canvases whose recorded program doesn't match their structure, with that structure. Empty canvases never compile (they pass through). */
export function staleCanvases(song: Song): { address: NodeAddress; structure: string }[] {
  const out: { address: NodeAddress; structure: string }[] = [];
  for (const { address, node } of allNodes(song)) {
    if (node.module.id !== CHAIN_CANVAS) continue;
    const data = node.state.data as { graph?: { nodes?: unknown[] }; compiled?: { structure?: unknown } };
    if (!data.graph?.nodes?.length) continue;
    const structure = canvasStructureKey(node.state.data);
    if (data.compiled?.structure !== structure) out.push({ address, structure });
  }
  return out;
}

/** Watch the song and compile stale canvases, one request per (canvas, structure). Returns the unsubscribe. */
export function mountCanvasCompiler(store: Store, fetchImpl: CompileFetch = (i, init) => fetch(i, init), delayMs = 400): () => void {
  const inFlight = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    for (const { address, structure } of staleCanvases(store.getState().song)) {
      const key = `${addressKey(address)}\n${structure}`;
      if (inFlight.has(key)) continue;
      inFlight.add(key);
      void (async () => {
        try {
          const r = await fetchImpl("/api/canvas/compile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ song: store.getState().song, address }) });
          const body = (await r.json()) as { hash?: string; error?: string };
          if (!r.ok || typeof body.hash !== "string") throw new Error(body.error ?? "The studio server could not compile this Chain Canvas.");
          // Record only if the canvas still has the structure this program was built from; otherwise the newer request wins.
          if (!staleCanvases(store.getState().song).some((c) => addressKey(c.address) === addressKey(address) && c.structure === structure)) return;
          store.getState().quiet("Chain Canvas compiled", [{ op: "set_canvas_compiled", address, hash: body.hash, structure }]);
        } catch (e) {
          store.getState().setNotice(`Chain Canvas: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
          inFlight.delete(key);
        }
      })();
    }
  };
  check();
  const off = store.subscribe((s, prev) => {
    if (s.song === prev.song) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(check, delayMs);
  });
  return () => { off(); if (timer !== undefined) clearTimeout(timer); };
}
