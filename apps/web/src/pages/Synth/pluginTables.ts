// The host's read-only table view. Reuses the browser's WAV decode path; each fetcher owns a shared cache by reference.
import { factoryFrames, WT_TABLE_INFO } from "@creation-studio/synth";
import type { TableView } from "@creation-studio/plugin-ui";
import { fetchFrames, fetchMyTables, fetchShipped } from "./wavetablesApi.ts";
import type { TableRef } from "./wavetable.ts";

const caches = new WeakMap<typeof fetch, Map<string, Promise<Float32Array[] | undefined>>>();
const generated = new Map<string, Float32Array[]>();
const refKey = (r: TableRef) => `${r.kind}:${r.id}`;

export function pluginTables(current: (osc: 1 | 2) => TableRef | undefined, fetcher: typeof fetch = fetch) {
  let cache = caches.get(fetcher);
  if (!cache) { cache = new Map(); caches.set(fetcher, cache); }
  const frames = new Map<string, Float32Array[]>();
  const pending = new Set<string>();
  const listeners = new Set<() => void>();
  let live = true;
  let entries = WT_TABLE_INFO.map((t) => ({ ref: `factory:${t.id}`, name: t.name, frames: t.id === "sine" ? 1 : 32 }));
  const emit = () => { if (live) for (const fn of listeners) fn(); };
  const load = (r: TableRef): Float32Array[] | undefined => {
    const key = refKey(r);
    if (r.kind === "factory") {
      if (!generated.has(r.id)) { try { generated.set(r.id, factoryFrames(r.id)); } catch { return undefined; } }
      return generated.get(r.id);
    }
    if (!frames.has(key) && !pending.has(key) && live) {
      pending.add(key);
      let request = cache!.get(key);
      if (!request) {
        request = fetchFrames(r.id, fetcher);
        cache!.set(key, request);
        void request.then((f) => { if (!f) cache!.delete(key); });
      }
      void request.then((f) => { if (!live) return; if (f) frames.set(key, f); emit(); });
    }
    return frames.get(key);
  };
  const refresh = async () => {
    const [shipped, mine] = await Promise.allSettled([fetchShipped(fetcher), fetchMyTables(fetcher)]);
    if (!live) return;
    entries = [
      ...entries.filter((e) => e.ref.startsWith("factory:")),
      ...(mine.status === "fulfilled" ? mine.value.tables.map(({ asset, frames }) => ({ ref: `asset:${asset.id}`, name: asset.title, frames })) : entries.filter((e) => e.ref.startsWith("asset:") && !e.ref.startsWith("asset:wt:"))),
      ...(shipped.status === "fulfilled" ? shipped.value.tables.map((t) => ({ ref: `asset:${t.id}`, name: t.name, frames: t.frames })) : entries.filter((e) => e.ref.startsWith("asset:wt:"))),
    ];
    emit();
  };
  const table: TableView = {
    frames: (osc) => { const r = current(osc); return r ? load(r) : undefined; },
    name: (osc) => { const r = current(osc); return r ? entries.find((e) => e.ref === refKey(r))?.name ?? r.id : undefined; },
    list: () => entries.map((e) => ({ ...e })),
    subscribe(fn) {
      listeners.add(fn);
      if (listeners.size === 1) { pending.clear(); void refresh(); }
      for (const osc of [1, 2] as const) table.frames(osc);
      return () => { listeners.delete(fn); };
    },
  };
  return { table, changed() { for (const osc of [1, 2] as const) table.frames(osc); emit(); }, dispose() { live = false; listeners.clear(); } };
}
