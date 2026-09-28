// The docs and the API disagree sometimes (2026-09-28: the docs list lyria-3.5-clip-preview /
// -pro-preview, the API serves "lyria-3.5"). This asks the API what it really serves and
// compares it with the registry, so the UI and CLI only offer models that exist.
import { genai } from "./generate.ts";
import { MODELS } from "./models.ts";

export type Discovery = { live: string[]; usable: string[]; missing: string[]; unknown: string[]; checked: string };

let cache: Discovery | undefined;

export async function discoverModels(force = false): Promise<Discovery> {
  if (cache && !force && Date.now() - Date.parse(cache.checked) < 6 * 3600_000) return cache;
  const live: string[] = [];
  const pager = await genai().models.list({ config: { pageSize: 200 } });
  for await (const m of pager) {
    const id = (m.name ?? "").replace(/^models\//, "");
    if (/lyria|music/i.test(id)) live.push(id);
  }
  const known = Object.keys(MODELS);
  cache = {
    live,
    usable: known.filter((k) => live.includes(k)),
    missing: known.filter((k) => !live.includes(k)),
    unknown: live.filter((k) => !known.includes(k)),
    checked: new Date().toISOString(),
  };
  return cache;
}
