// Voice: narration for a project's script (Gemini / OpenAI TTS), line by line. The same API
// as the story app's 🎙 panel (/api/voice/:scene/*): takes, lock, tone, cost preview.
import { useEffect, useMemo, useRef, useState } from 'react'

type Take = { id: string; file: string; studioUrl: string; take: string; label: string; provider?: string; voice: string; mood: string; seconds: number }
type Line = { id: string; knot: string; text: string; tags: Record<string, string | boolean> }
type State = {
  lines: Line[]
  config: { narrator: { voice: string; rate: number }; openai: { voice: string }; moods: Record<string, string>; beats: Record<string, string>; heard: string; lines: Record<string, { mood?: string; style?: string }> }
  takes: Record<string, Take[]>
  locks: Record<string, string>
}

const CHIPS: Record<string, string> = { sadder: 'a little sadder', warmer: 'warmer', calmer: 'calmer', happier: 'lighter, a little happier', hesitant: 'more hesitant', slower: 'a little slower', faster: 'a little brisker' }

async function voiceApi<T>(scene: string, route: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/voice/${scene}/${route}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const d = await r.json()
  if (!r.ok) throw new Error(d.error ?? r.statusText)
  return d
}

export default function Voice() {
  const [scene] = useState('scene-01')
  const [state, setState] = useState<State | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [provider, setProvider] = useState<'gemini' | 'openai'>('gemini')
  const [style, setStyle] = useState('')
  const [cost, setCost] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const audio = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    audio.current = new Audio()
    voiceApi<State>(scene, 'state').then(setState).catch((e) => setError(e.message))
    return () => audio.current?.pause()
  }, [scene])

  const line = useMemo(() => state?.lines.find((l) => l.id === openId), [state, openId])
  useEffect(() => {
    if (!line || !state) return
    const o = state.config.lines[line.id] ?? {}
    const mood = o.mood ?? (line.tags.heard ? 'heard' : state.config.beats[line.knot])
    setStyle(o.style ?? state.config.moods[mood] ?? '')
    setCost('')
  }, [line, state])

  const play = (t: Take) => {
    if (!audio.current) return
    audio.current.src = t.studioUrl
    audio.current.playbackRate = state?.config.narrator.rate ?? 1
    audio.current.play().catch(() => {})
  }
  const request = () => ({ provider, only: line ? [line.id] : [], heard: 'narrator', patch: line ? { lines: { [line.id]: { style } } } : undefined })
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setError('')
    try { await fn() } catch (e) { setError((e as Error).message) } finally { setBusy('') }
  }

  const locked = state ? Object.keys(state.locks).length : 0
  return (
    <main className="studio">
      <h2 className="page-title">Voice</h2>
      <p className="lede">Narration for a script, line by line: listen to every take, lock the one the app plays, or record a new one in a different tone.</p>
      {state && <p className="meta" style={{ color: 'var(--text-dim)', fontSize: 12 }}>Arrivals, {scene}: {state.lines.length} lines, {locked} locked. Narrator {state.config.narrator.voice.startsWith('voice_') ? 'designed voice' : state.config.narrator.voice}, played at {state.config.narrator.rate}×.</p>}
      {error && <p className="notice error" role="alert">{error} Check your connection, then try again.</p>}
      {!state && !error && <p className="empty" role="status">Loading script…</p>}
      {state?.lines.length === 0 && <p className="empty">No script lines yet. Add lines to the project script, then reload this page.</p>}
      {busy && <p className="notice">{busy}</p>}

      <div className="takes" style={{ marginTop: 12 }}>
        {state?.lines.map((l) => {
          const takes = state.takes[l.id] ?? []
          const lockedFile = state.locks[l.id]
          const open = openId === l.id
          return (
            <section key={l.id} className="well" style={{ padding: 12 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <span className="tape small">{l.id}</span>
                <span className="meta" style={{ color: 'var(--text-dim)', fontSize: 13 }}>{takes.length} take{takes.length === 1 ? '' : 's'}{lockedFile ? ', locked' : ''}</span>
              </div>
              <p style={{ margin: '8px 0', fontSize: 13 }}>{l.tags.heard ? <em>{l.text}</em> : l.text}</p>
              <div className="toggle-row">
                {takes.filter((t) => t.file === lockedFile).map((t) => <button key={t.file} className="btn small" onClick={() => play(t)}>▶ Locked take</button>)}
                <button className="btn ghost small" aria-expanded={open} onClick={() => setOpenId(open ? null : l.id)}>{open ? 'Close' : 'Takes and tone'}</button>
              </div>
              {open && (
                <div style={{ marginTop: 10 }}>
                  {takes.length === 0 && <p className="empty">No takes for this line yet. Choose a tone, check the cost, then record.</p>}
                  <ul className="rows">
                    {takes.map((t) => (
                      <li key={t.file} className={t.file === lockedFile ? 'on' : ''}>
                        <button className="btn ghost small" onClick={() => play(t)}>▶ {t.take}</button>
                        <span className="meta" style={{ flex: 1, color: 'var(--text-dim)', fontSize: 13 }}>{t.label}, {t.mood}, {t.seconds}s</span>
                        {t.file === lockedFile ? <span className="meta" style={{ color: 'var(--amber)', fontSize: 13 }}>locked</span> : (
                          <button className="btn small" disabled={!!busy} onClick={() => run('Locking and rebuilding the app audio…', async () => { const r = await voiceApi<{ state: State }>(scene, 'lock', { id: t.id, file: t.file }); setState(r.state) })}>Lock</button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <h3 className="engraved">New take</h3>
                  <div className="toggle-row">
                    {(['gemini', 'openai'] as const).map((p) => <button key={p} className="chip" aria-pressed={provider === p} onClick={() => setProvider(p)}>{p === 'gemini' ? 'Gemini' : 'OpenAI'}</button>)}
                  </div>
                  <textarea className="textarea" rows={2} value={style} onChange={(e) => setStyle(e.target.value)} aria-label="Tone" style={{ marginTop: 8 }} />
                  <div className="toggle-row" style={{ margin: '6px 0' }}>
                    {Object.entries(CHIPS).map(([k, w]) => <button key={k} className="chip" style={{ minHeight: 32 }} onClick={() => setStyle((s) => (s ? `${s}, ${w}` : w))}>{k.charAt(0).toUpperCase() + k.slice(1)}</button>)}
                  </div>
                  <div className="toggle-row">
                    <button className="btn ghost small" disabled={!!busy} onClick={() => run('Checking…', async () => { const r = await voiceApi<{ requests: number }>(scene, 'plan', request()); setCost(r.requests ? `${r.requests} new take (a cent or two)` : 'Already recorded with this tone') })}>Cost?</button>
                    <button className="btn spend small" disabled={!!busy || !style.trim()} onClick={() => run('Recording…', async () => { const r = await voiceApi<{ state: State }>(scene, 'generate', request()); setState(r.state); const newest = r.state.takes[l.id]?.at(-1); if (newest) play(newest) })}>Record</button>
                    {cost && <span className="meta" style={{ color: 'var(--text-dim)', fontSize: 13 }}>{cost}</span>}
                  </div>
                </div>
              )}
            </section>
          )
        })}
      </div>
    </main>
  )
}
