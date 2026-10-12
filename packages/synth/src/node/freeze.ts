import fs from "node:fs";
import path from "node:path";
import { addAsset, type Asset } from "@creation-studio/core";
import { channelFreezeDependencies, channelFreezeHash, freezeProblem, type FreezeChannel, type FrozenState } from "../freeze.ts";
import type { Song } from "../schema/song.ts";
import { Patch } from "../schema/patch.ts";
import { sampleAssets } from "../engine/compile.ts";
import { unroll } from "../unroll.ts";
import { builtinKitSample, type SampleResolver } from "./faust.ts";
import { ENGINE_VERSION, renderSongToFile } from "./render.ts";

export type FreezeOptions = { channel: string; resolveSample?: SampleResolver; onProgress?: (progress: number) => void };

/** Capture live sources, even for Refreeze. Upstream key inputs run but never enter the file;
 * master inserts are removed, and the renderer takes only the target's pre-strip buffer. */
export function freezeRenderSong(song: Song, id: string): Song {
  const problem = freezeProblem(song, id);
  if (problem) throw new Error(problem);
  const deps = channelFreezeDependencies(song, id);
  const soloed = song.channels.some((c) => c.solo);
  const busKeys = song.channels.filter((c) => deps.has(c.id)).some((c) => [...(c.instrument?.nodes ?? []), ...c.inserts.nodes].some((n) => n.key?.from.kind === "bus"));
  return { ...song, loop: { ...song.loop, enabled: false },
    channels: song.channels.filter((c) => deps.has(c.id)).map((c): FreezeChannel => ({ ...c, frozen: null,
      mute: c.mute || soloed && !c.solo, solo: false, ...(busKeys ? {} : { output: undefined, sends: [] }),
    })),
    buses: busKeys ? song.buses : [],
    patterns: song.patterns.map((p) => p.kind === "midi" ? { ...p, notes: Object.fromEntries(Object.entries(p.notes).filter(([ch]) => deps.has(ch))) }
      : p.kind === "audio" && !deps.has(p.channel) ? { id: p.id, kind: "midi", name: p.name, lengthBeats: p.lengthBeats, notes: {} } : p),
    master: { ...song.master, inserts: Patch.parse({}), volDb: 0, pan: 0, mute: false },
  };
}

/** Library ingestion stays injectable for tests; production uses the normal provenance path. */
export async function freezeChannelToAsset(song: Song, outDir: string, options: FreezeOptions, ingest: typeof addAsset = addAsset): Promise<FrozenState> {
  const live = freezeRenderSong(song, options.channel), endBeat = unroll(live).endBeat;
  if (!(endBeat > 0)) throw new Error("Place a pattern on the playlist before freezing.");
  const c = song.channels.find((c) => c.id === options.channel)!;
  const hash = channelFreezeHash(song, c.id), progress = options.onProgress ?? (() => {});
  fs.mkdirSync(outDir, { recursive: true });
  progress(0);
  const file = path.join(outDir, "freeze.wav");
  const result = renderSongToFile(live, file, { channel: c.id, to: endBeat, sampleRate: 48000, format: "f32", tailSeconds: 2,
    resolveSample: options.resolveSample, onProgress: (n) => progress(n * 0.9),
  });
  const parents = sampleAssets(live).filter((id) => !builtinKitSample(id));
  const asset: Asset = await ingest({ source: "render", model: "local-synth", kind: "derived", title: `${song.title} · ${c.name} freeze`,
    prompt: "Track freeze: instrument and inserts before the live strip, without return wet or master processing.",
    audio: fs.readFileSync(file), ext: "wav", mime: "audio/wav", cost: 0, parentIds: parents,
    ...(parents.length ? {} : { licence: "user-created" }),
    meta: { kind: "freeze", song: song.id, channel: c.id, songRevision: song.revision, hash, engine: ENGINE_VERSION, endBeat, seconds: result.seconds },
  });
  const frozen: FrozenState = { asset: { id: asset.id, hash: String(asset.meta.contentHash), provider: "local-synth", model: "local-synth",
    ...(typeof asset.meta.licence === "string" ? { licence: asset.meta.licence } : {}), sensitive: false, retention: "keep" }, hash, endBeat, seconds: result.seconds };
  fs.writeFileSync(path.join(outDir, "freeze.json"), JSON.stringify(frozen, null, 2) + "\n");
  progress(1);
  return frozen;
}
