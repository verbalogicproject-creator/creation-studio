// Thin client for the studio server. Types mirror packages/core.

export type Asset = {
  id: string; created: string; model: string; kind: 'clip' | 'pro' | 'realtime' | 'derived' | 'voice' | 'image' | 'sfx' | 'render';
  project: string | null; preset: string | null; cue: string | null; title: string; brief: string | null; prompt: string;
  lyrics: string | null; structure: unknown; mime: string; duration: number | null; sampleRate: number | null;
  loudness: number | null; bpm: number | null; key: string | null; tags: string[]; rating: number; favorite: boolean; cost: number;
  meta: Record<string, unknown>;
}
export type Model = { id: string; name: string; kind: 'clip' | 'pro' | 'realtime'; legacy?: boolean; seconds: number | null; usdPerCall: number | null; bestFor: string; images: number; timestamps: boolean }
export type ModelsResponse = { models: Model[]; discovery: { usable: string[]; missing: string[]; unknown: string[] } | null; scales: string[]; profiles: { id: string; label: string }[]; budget: { dailyUsd: number; confirmAboveUsd: number } }
export type Cue = { id: string; title: string; model: 'clip' | 'pro'; prompt: string; brief?: string; profile?: string; loop?: number }
export type Pack = { pack: string; label: string; description?: string; rules?: { instrumental?: boolean; guidance?: string }; cues: Cue[] }
export type Spec = { title: string; genre: string; instruments: string[]; bpm: number; key: string; mood: string[]; instrumental: boolean; lengthSeconds: number; sections: { from: string; to: string; label: string; description: string }[]; avoid: string[]; notes: string }
export type Lint = { level: 'error' | 'warn' | 'tip'; message: string }
export type Variant = { spec: Spec; prompt: string; realtime: { weightedPrompts: { text: string; weight: number }[]; config: Record<string, number> }; lint: Lint[] }
export type Estimate = { calls: number; usd: number; needsConfirm: boolean; leftToday: number }
export type Ledger = { today: number; total: number; dailyCap: number; byDay: { day: string; usd: number; calls: number }[]; byModel: { model: string; usd: number; calls: number }[] }
export type Match = { verdict: 'match' | 'close' | 'off'; note: string }
export type Verdict = {
  id: string; score: number; geminiScore: number; fitsBrief: string; defects: string[]; vocalsHeard: boolean;
  measured: { key: string | null; bpm: number | null; lufs: number | null; truePeakDb: number | null; tailSilence: number | null };
  tempo: Match | null; key: Match | null; issues: string[]
}
export type JudgeResult = { cards: Verdict[]; revised: { prompt: string; why: string } | null; retry: { usd: number } | null }
export type Description = { summary: string; genre: string; instruments: string[]; bpm: number; key: string; structure: string; texture: string; prompt: string }
export type JobEvent = { type: 'start' | 'take' | 'error' | 'note' | 'done'; take?: number; asset?: Asset; message?: string }

export type AssetRef = { kind: 'song' | 'version' | 'sound' | 'kit' | 'edit' | 'parents'; id: string; label: string }
export class AssetInUseError extends Error {
  constructor(public refs: AssetRef[]) {
    super(`Used by: ${refs.map((ref) => `${ref.kind} "${ref.label}"`).join(', ')}. Remove these uses before deleting the asset.`)
    this.name = 'AssetInUseError'
  }
}

async function call<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const r = await fetch(`/api${path}`, {
    ...init,
    headers: init?.json !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  })
  const data = await r.json().catch(() => ({ error: `The studio server answered ${r.status}.` }))
  if (!r.ok) {
    if (r.status === 409 && data.error === 'in_use' && Array.isArray(data.refs)) throw new AssetInUseError(data.refs)
    throw new Error(data.error ?? r.statusText)
  }
  return data as T
}

export const api = {
  models: () => call<ModelsResponse>('/models'),
  presets: () => call<Pack[]>('/presets'),
  craft: (b: { brief: string; variants?: number; model: string; pack?: string; loop?: boolean }) => call<Variant[]>('/prompt/craft', { method: 'POST', json: b }),
  lint: (prompt: string, model: string) => call<Lint[]>('/prompt/lint', { method: 'POST', json: { prompt, model } }),
  estimate: (model: string, takes: number) => call<Estimate>('/estimate', { method: 'POST', json: { model, takes } }),
  estimateAction: (operation: 'prompt' | 'search', text: string, pack?: string) => call<Estimate>('/estimate', { method: 'POST', json: { operation, text, ...(pack ? { pack } : {}) } }),
  generate: (b: Record<string, unknown>) => call<{ job: string }>('/generate', { method: 'POST', json: b }),
  assets: (q: Record<string, string> = {}) => call<Asset[]>(`/assets?${new URLSearchParams(q)}`),
  update: (id: string, patch: Partial<Asset>) => call<Asset>(`/assets/${id}`, { method: 'PATCH', json: patch }),
  remove: (id: string) => call<{ ok: boolean }>(`/assets/${id}`, { method: 'DELETE' }),
  exportTo: (id: string, b: { to: string; profile: string; loop?: number }) => call<{ file: string; lufs: number; duration: number }>(`/assets/${id}/export`, { method: 'POST', json: b }),
  peaks: (id: string) => call<number[]>(`/assets/${id}/peaks`),
  cost: () => call<Ledger>('/cost'),
  judge: (b: { ids: string[]; brief: string; prompt?: string; model?: string; takes?: number }) => call<JudgeResult>('/labs/judge', { method: 'POST', json: b }),
  describe: (id: string) => call<Description>('/labs/describe', { method: 'POST', json: { id } }),
  find: (q: { q?: string; like?: string; index?: boolean }) => call<{ results: { id: string; score: number; asset: Asset }[]; pending: { takes: number; usd: number } }>('/labs/find', { method: 'POST', json: q }),
  smartLoop: (id: string, pick = 0) => call<{ method: 'section' | 'crossfade'; chosen?: { start: number; end: number; score: number }; seconds?: number; candidates: { start: number; end: number; score: number }[]; url: string; file: string }>('/labs/loop', { method: 'POST', json: { id, pick } }),
  midi: (id: string) => call<{ notes: number; midiKey: string; dspKey: string | null; agree: boolean | null; url: string }>('/labs/midi', { method: 'POST', json: { id } }),
  exportFile: (id: string, b: { file: string; to: string; profile: string }) => call<{ file: string; lufs: number; duration: number }>(`/assets/${id}/export-file`, { method: 'POST', json: b }),
  audioUrl: (id: string) => `/api/assets/${id}/audio`,
  /** Follow a generation job; returns a function that stops listening. */
  follow(job: string, on: (e: JobEvent) => void) {
    const es = new EventSource(`/api/jobs/${job}/events`)
    es.onmessage = (m) => {
      const e = JSON.parse(m.data) as JobEvent
      on(e)
      if (e.type === 'done') es.close()
    }
    es.onerror = () => es.close()
    return () => es.close()
  },
}

export const money = (usd: number) => `$${usd.toFixed(2)}`
/** Keep small billed amounts visible instead of rounding them to $0.00. */
export const estimatedMoney = (usd: number) => usd > 0 && usd < 0.0001 ? '<$0.0001' : `$${usd.toFixed(usd < 0.01 ? 4 : 2)}`
export const secs = (s: number | null) => (s == null ? '' : s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${Math.round(s)} s`)
