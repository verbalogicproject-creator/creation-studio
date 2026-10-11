// Sound effects from Freesound (freesound.org, APIv2). Every sound keeps its licence and author,
// and credits() lists what a project must credit (CC-BY requires attribution).
// Needs a free API key: FREESOUND_API_KEY (or STUDIO_FREESOUND_KEY) in .env (https://freesound.org/apiv2/apply).
// Previews (high-quality MP3) need only the key; original downloads would need OAuth2.
import { addAsset, listAssets, type Asset } from "@creation-studio/core";

const API = "https://freesound.org/apiv2";
const key = () => {
  const k = process.env.STUDIO_FREESOUND_KEY ?? process.env.FREESOUND_API_KEY;
  if (!k) throw new Error("Sound-effect search needs a free Freesound API key: create one at https://freesound.org/apiv2/apply and put FREESOUND_API_KEY=… in the studio's .env.");
  return k;
};

export type SfxHit = { id: number; name: string; duration: number; license: string; username: string; url: string; preview: string; tags: string[] };

// Freesound's text search returns nothing when a filler word matches no tags ("wind in trees" → 0,
// "wind trees" → 3857), so plain-language queries drop them first.
const FILLER = new Set(["a", "an", "the", "in", "on", "of", "at", "with", "and", "for", "to", "from", "by", "some", "into", "through"]);
export const sfxQuery = (q: string) => q.split(/\s+/).filter((w) => w && !FILLER.has(w.toLowerCase())).join(" ") || q;

export async function searchSfx(query: string, opts: { max?: number; maxSeconds?: number } = {}): Promise<SfxHit[]> {
  const params = new URLSearchParams({
    query: sfxQuery(query), token: key(), page_size: String(opts.max ?? 12),
    fields: "id,name,duration,license,username,url,previews,tags",
    filter: `duration:[0 TO ${opts.maxSeconds ?? 60}]`,
  });
  const r = await fetch(`${API}/search/text/?${params}`);
  if (!r.ok) throw new Error(`Freesound search failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as { results: { id: number; name: string; duration: number; license: string; username: string; url: string; previews: Record<string, string>; tags: string[] }[] };
  return j.results.map((s) => ({ id: s.id, name: s.name, duration: s.duration, license: licenseName(s.license), username: s.username, url: s.url, preview: s.previews["preview-hq-mp3"], tags: s.tags.slice(0, 8) }));
}

const licenseName = (url: string) =>
  /zero|publicdomain/i.test(url) ? "CC0" : /by-nc/i.test(url) ? "CC BY-NC" : /sampling\+/i.test(url) ? "Sampling+" : /\/by\//i.test(url) ? "CC BY" : url;

/** Download a sound's preview into the library (kind "sfx") with its licence and author. */
export async function importSfx(hit: SfxHit, project?: string): Promise<Asset> {
  const r = await fetch(`${hit.preview}?token=${key()}`);
  if (!r.ok) throw new Error(`Download failed (${r.status})`);
  return addAsset({
    source: "sfx", licence: hit.license,
    model: "freesound", kind: "sfx", title: hit.name, prompt: `Freesound #${hit.id}: ${hit.name}`, audio: Buffer.from(await r.arrayBuffer()), ext: "mp3", mime: "audio/mpeg",
    project, tags: hit.tags, meta: { freesoundId: hit.id, license: hit.license, author: hit.username, source: hit.url },
  });
}

/** The credits a project needs for the sound effects it uses (all non-CC0 sounds). */
export function credits(assetIds: string[]): string[] {
  const set = new Set(assetIds);
  return listAssets({ kind: "sfx", limit: 5000 })
    .filter((a) => set.has(a.id) && a.meta.license !== "CC0")
    .map((a) => `"${a.title}" by ${a.meta.author} (freesound.org), ${a.meta.license}: ${a.meta.source}`);
}
