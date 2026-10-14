// Hybrid canvases play their installed modules immediately. Only tight SCCs
// enter this async queue. A failed/pending loop runs in the block graph at 128
// samples; a ready reply is recorded quietly if its loop fingerprint still matches.
import { addressKey, allNodes, canvasStructureKey, CHAIN_CANVAS, type Command, type NodeAddress, type Song } from "@creation-studio/synth";

export type CompileFetch = (input: string, init: RequestInit) => Promise<Pick<Response, "ok" | "json">>;
type Store = { getState(): { song: Song; quiet(label: string, commands: Command[]): boolean; setNotice(notice: string | undefined): void }; subscribe(fn: (s: { song: Song }, prev: { song: Song }) => void): () => void };

/** The outer canvases whose recorded program doesn't match their structure, with that structure. Ordinary and empty canvases never compile. */
export function staleCanvases(song: Song): { address: NodeAddress; structure: string }[] {
  const out: { address: NodeAddress; structure: string }[] = [];
  for (const { address, node } of allNodes(song)) {
    if (node.module.id !== CHAIN_CANVAS) continue;
    const data = node.state.data as { graph?: { nodes?: unknown[] }; compiled?: { structure?: unknown; loops?: Record<string, unknown> } };
    if (!data.graph?.nodes?.length) continue;
    const structure = canvasStructureKey(node.state.data);
    if (structure === "[]") continue;
    let fingerprint: unknown;
    if (typeof data.compiled?.structure === "string" && data.compiled.structure.startsWith("{")) {
      try { fingerprint = (JSON.parse(data.compiled.structure) as { fingerprint?: unknown }).fingerprint; }
      catch (error) { if (!(error instanceof SyntaxError)) throw error; }
    }
    const keys = JSON.parse(structure) as string[];
    if (data.compiled?.loops && keys.every((key) => typeof data.compiled!.loops![key] === "string" && /^[a-f0-9]{64}$/.test(String(data.compiled!.loops![key])))) fingerprint = structure;
    if (fingerprint !== structure) out.push({ address, structure });
  }
  return out;
}

/** Watch the song and compile stale canvases, one request per (canvas, structure). Returns the unsubscribe. */
export function mountCanvasCompiler(store: Store, fetchImpl: CompileFetch = (i, init) => fetch(i, init), delayMs = 400): () => void {
  const inFlight = new Set<string>(), attempted = new Set<string>();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    for (const { address, structure } of staleCanvases(store.getState().song)) {
      const key = `${addressKey(address)}\n${structure}`;
      if (inFlight.has(key) || attempted.has(key)) continue;
      attempted.add(key);
      inFlight.add(key);
      void (async () => {
        try {
          const r = await fetchImpl("/api/canvas/compile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ song: store.getState().song, address }) });
          const body = (await r.json()) as { loops?: { hash: string; key: string }[]; warnings?: string[]; errors?: { error: string }[]; error?: string };
          if (!r.ok || !Array.isArray(body.loops)) throw new Error(body.error ?? "The studio server could not compile this Chain Canvas.");
          // Record only if the canvas still has the structure this program was built from; otherwise the newer request wins.
          if (stopped || !staleCanvases(store.getState().song).some((c) => addressKey(c.address) === addressKey(address) && c.structure === structure)) return;
          const notices = [...(body.warnings ?? []), ...(body.errors ?? []).map((e) => e.error)];
          if (notices.length) store.getState().setNotice(`Chain Canvas: ${notices.join("; ")}. Playing block feedback at 128 samples.`);
          const first = body.loops[0];
          if (first) store.getState().quiet("Chain Canvas loops compiled", [{ op: "set_canvas_compiled", address, hash: first.hash,
            structure: JSON.stringify({ fingerprint: structure, loops: Object.fromEntries(body.loops.map((l) => [l.key, l.hash])) }) }]);
        } catch (e) {
          if (!stopped) store.getState().setNotice(`Chain Canvas: ${e instanceof Error ? e.message : String(e)}. Playing feedback at 128 samples.`);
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
  return () => { stopped = true; off(); if (timer !== undefined) clearTimeout(timer); };
}
