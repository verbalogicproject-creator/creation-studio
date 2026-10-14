// The page schedules work and launch requests; the transport owns the audible boundary.
import type { OraclePlayView } from "@creation-studio/plugin-ui/instruments/oracle";
import { synthStore, type SynthStore } from "./store.ts";
import { oracleApi, type OracleApi, type OracleSubmission } from "./oracleApi.ts";
import { DEFAULT_REFILL_QUEUE, planCommands, planRefill } from "./oracleplan.ts";

export type RefillTick = { open: boolean; running: boolean; play: OraclePlayView; /** Changes once per launch interval, including loop passes. */ boundary: string | number; chance: number };
export function createOracleRefill(channel: string, opts: {
  store?: SynthStore; api?: OracleApi; random?: () => number; maxQueued?: number;
  launch(cell: string): boolean;
  beforeSubmit?: () => Promise<void>;
  onError?: (error: unknown) => void;
}) {
  const store = opts.store ?? synthStore, api = opts.api ?? oracleApi, random = opts.random ?? Math.random;
  const limit = Math.max(0, opts.maxQueued ?? DEFAULT_REFILL_QUEUE);
  let active = false, epoch = 0;
  const owned = new Map<string, { source: string; boundary?: string | number }>();
  const submissions = new Set<OracleSubmission>();
  const stop = () => { active = false; epoch++; for (const job of submissions) job.cancel(); submissions.clear(); owned.clear(); };
  return {
    start() { active = true; },
    stop,
    tick(input: RefillTick) {
      if (!input.open || !input.running) { if (active) stop(); return; }
      if (!active || input.play.warming) return;
      const song = store.getState().song, grid = song.oracle.find((o) => o.id === channel);
      if (!grid) { stop(); return; }
      const sources = new Set(input.play.playing.flatMap((p) => grid.cells.find((c) => c.id === p.cell)?.asset?.id ?? []));
      for (const [id, item] of owned) {
        const cell = grid.cells.find((c) => c.id === id);
        if (!cell || cell.status === "failed" || !sources.has(item.source)) { owned.delete(id); continue; }
        if (cell.status !== "ready" || item.boundary === input.boundary) continue;
        item.boundary = input.boundary;
        const chance = Math.max(0, Math.min(1, input.chance));
        // Retry on a later interval until audible state confirms the new source. A ready
        // asset may still be decoding when its first launch request reaches the Worker.
        if (chance > 0 && (chance === 1 || random() < chance)) opts.launch(id);
      }
      // Ready variations also reserve room: chance=0 must not silently fill the entire grid.
      const held = [...owned].filter(([id]) => grid.cells.find((c) => c.id === id)?.status === "ready").length;
      const play = { ...input.play, playing: input.play.playing.filter((p) => {
        const source = grid.cells.find((c) => c.id === p.cell)?.asset?.id;
        return ![...owned.values()].some((item) => item.source === source);
      }) };
      const plan = planRefill(song, channel, play, { maxQueued: Math.max(0, limit - held) });
      if (!plan.cells.length) return;
      if (!store.getState().commitQuiet("Oracle refill queued", planCommands(channel, plan))) { opts.onError?.(new Error(store.getState().error ?? "The Oracle refill could not be queued.")); return; }
      for (const cell of plan.cells) owned.set(cell.id, { source: cell.recipe.source!.id });
      const mine = epoch;
      const submit = async () => {
        await opts.beforeSubmit?.();
        if (!active || mine !== epoch || store.getState().song.id !== song.id) return;
        const batch = api.submit(song.id, channel, plan.cells, "refill");
        submissions.add(batch);
        try { await batch.done; } finally { submissions.delete(batch); }
      };
      void submit().catch((e: unknown) => {
        if (!active || mine !== epoch || store.getState().song.id !== song.id) return;
        const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
        const commands = plan.cells.filter((c) => store.getState().song.oracle.find((o) => o.id === channel)?.cells.find((x) => x.id === c.id)?.status === "queued")
          .map((c) => ({ op: "update" as const, coll: `oracle/${channel}/cells`, id: c.id, patch: { status: "failed", error } }));
        if (commands.length) store.getState().commitQuiet("Oracle refill failed", commands);
        opts.onError?.(e);
      });
    },
  };
}
