// Samples in the page: where a pad's asset id is fetched from, its waveform peaks (computed here from the
// decoded file, the same file the engine's transport fetches), and which ids could not be had.
import { decodeWav } from "@creation-studio/synth";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { engineMissing, useAudio } from "./audio.ts";
import { peaksOf } from "./drumkit.ts";

/** `kit:<kit>/<sound>` names a built-in kit sound; anything else is a library asset. */
export const KIT_ASSET = /^kit:([\w.-]+)\/([\w.-]+)$/;

/** `wt:<pack>/<name>` names a shipped wavetable (a WAV of N frames of 2048 samples under /wavetables/). */
export const WT_ASSET = /^wt:([\w.-]+)\/([\w.-]+)$/;

/** The URL a sample's audio comes from: the kit's file under /kits/, a shipped wavetable under /wavetables/, or the library asset's audio. */
export function sampleUrl(assetId: string): string {
  const m = KIT_ASSET.exec(assetId);
  if (m !== null) return `/kits/${m[1]}/${m[2]}.wav`;
  const w = WT_ASSET.exec(assetId);
  return w === null ? `/api/assets/${encodeURIComponent(assetId)}/audio` : `/wavetables/${w[1]}/${w[2]}.wav`;
}

export type SampleInfo = { peaks: number[]; seconds: number; rate: number };

type SamplesState = {
  info: Record<string, SampleInfo>;
  /** Asset ids that could not be fetched or decoded: their pads show "Sample missing". */
  missing: string[];
};
export const useSamples = create<SamplesState>()(() => ({ info: {}, missing: [] }));

export const markMissing = (id: string) => useSamples.setState((s) => (s.missing.includes(id) ? s : { missing: [...s.missing, id] }));

const inFlight = new Map<string, Promise<void>>();

/** Fetch, decode and measure a sample once. A failure marks the id missing (and is not retried until `forget`). */
export function ensureSample(id: string, fetcher: (url: string) => Promise<Response> = (u) => fetch(u)): Promise<void> {
  if (useSamples.getState().info[id] !== undefined) return Promise.resolve();
  const pending = inFlight.get(id);
  if (pending !== undefined) return pending;
  const p = (async () => {
    try {
      const res = await fetcher(sampleUrl(id));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = decodeWav(new Uint8Array(await res.arrayBuffer()));
      const seconds = (data.channels[0]?.length ?? 0) / data.rate;
      useSamples.setState((s) => ({ info: { ...s.info, [id]: { peaks: peaksOf(data.channels, 160), seconds, rate: data.rate } }, missing: s.missing.filter((m) => m !== id) }));
    } catch {
      markMissing(id);
    } finally {
      inFlight.delete(id);
    }
  })();
  inFlight.set(id, p);
  return p;
}

/** Forget what is known about an id (a sample that was just uploaded or replaced). */
export const forgetSample = (id: string) =>
  useSamples.setState((s) => {
    const { [id]: _gone, ...info } = s.info;
    return { info, missing: s.missing.filter((m) => m !== id) };
  });

/** For the transport: the bytes of a library sample. A failure marks the id missing. */
export async function resolveSampleBytes(id: string, fetcher: (url: string) => Promise<Response> = (u) => fetch(u)): Promise<Uint8Array | undefined> {
  try {
    const res = await fetcher(sampleUrl(id));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    markMissing(id);
    return undefined;
  }
}

/**
 * For the transport: the WAV bytes of a sample. The engine's Worker decodes WAV only, so a library asset that is not WAV (a Lyria take is mp3) is
 * converted on the server first (`POST /api/samples/:id/wav` returns a cached WAV copy, or the asset itself when it is WAV) and that copy is fetched. A
 * built-in kit sound or shipped wavetable is WAV already. A failure marks the id missing (its region or pad stays silent, and says so).
 */
export async function resolveSampleWav(id: string, fetcher: (url: string, init?: RequestInit) => Promise<Response> = (u, i) => fetch(u, i)): Promise<Uint8Array | undefined> {
  if (KIT_ASSET.test(id) || WT_ASSET.test(id)) return resolveSampleBytes(id, fetcher);
  try {
    const res = await fetcher(`/api/samples/${encodeURIComponent(id)}/wav`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { asset } = (await res.json()) as { asset: { id: string } };
    return await resolveSampleBytes(asset.id, fetcher);
  } catch {
    markMissing(id);
    return undefined;
  }
}

/**
 * The ids of samples that could not be loaded. While the audio runs this is the ENGINE's own report (`transport.missingSamples`: what the song needs and the engine
 * lacks), read once a second; before that, the page's own probe (a fetch that failed). The engine's word replaces the page's guess as soon as it has one.
 */
export const pickMissing = (engineRuns: boolean, engine: readonly string[], probed: readonly string[]): string[] => [...(engineRuns ? engine : probed)];

export function useMissingSamples(): string[] {
  const probed = useSamples((s) => s.missing);
  const ready = useAudio((s) => s.status === "ready");
  const [engine, setEngine] = useState<string[]>([]);
  useEffect(() => {
    if (!ready) return;
    const read = () => setEngine((old) => {
      const now = engineMissing();
      return old.length === now.length && old.every((id, i) => id === now[i]) ? old : now;
    });
    read();
    const id = window.setInterval(read, 1000);
    return () => window.clearInterval(id);
  }, [ready]);
  return pickMissing(ready, engine, probed);
}
