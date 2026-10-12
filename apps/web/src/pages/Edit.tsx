// Edit: a small multitrack arranger over library takes. The edit list (JSON) is the source of
// truth: the browser previews clip placement, gain and fades with Web Audio; Render runs the
// full ffmpeg graph (effects, stretch, loudness) on the server. Sampler: beat slices on 16
// pads with a 16-step sequencer that prints onto the timeline. SFX: Freesound search.
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { api, secs, type Asset } from '../api'

type Effect = { type: 'trancegate' | 'gate' | 'sweep' | 'delay' | 'compressor' | 'bitcrush' | 'reverb'; [k: string]: unknown }
type Clip = { id: string; sourceId: string; label?: string; srcIn: number; srcOut: number; start: number; gainDb: number; fadeIn: number; fadeOut: number; stretch?: { tempo: number; semitones: number }; effects: Effect[] }
type Track = { id: string; name: string; gainDb: number; mute: boolean; clips: Clip[]; effects: Effect[] }
type Project = { id: string; title: string; bpm: number; sampleRate: number; tracks: Track[]; master: { gainDb: number; effects: Effect[]; lufs: number | null } }
type Slice = { index: number; start: number; end: number }

const FX: Record<Effect['type'], { label: string; make: (bpm: number) => Effect }> = {
  trancegate: { label: 'Trance-gate', make: () => ({ type: 'trancegate', division: 8, duty: 0.5, depth: 1 }) },
  gate: { label: 'Gate', make: () => ({ type: 'gate', thresholdDb: -40 }) },
  sweep: { label: 'Filter sweep', make: () => ({ type: 'sweep', mode: 'lowpass', from: 300, to: 8000 }) },
  delay: { label: 'Delay', make: () => ({ type: 'delay', beats: 0.75, feedback: 0.35, mix: 0.3 }) },
  compressor: { label: 'Compressor', make: () => ({ type: 'compressor', thresholdDb: -18, ratio: 3 }) },
  bitcrush: { label: 'Bitcrush', make: () => ({ type: 'bitcrush', bits: 8, mix: 0.6 }) },
  reverb: { label: 'Reverb', make: () => ({ type: 'reverb', size: 'room', mix: 0.25 }) },
}
const PX = 24 // pixels per second
const clipLen = (c: Clip) => (c.srcOut - c.srcIn) / (c.stretch?.tempo ?? 1)

async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const d = await r.json()
  if (!r.ok) throw new Error(d.error ?? r.statusText)
  return d
}

/** Decoded audio for previews, cached per take. */
const buffers = new Map<string, Promise<AudioBuffer>>()
function decode(ctx: AudioContext, id: string) {
  if (!buffers.has(id)) buffers.set(id, fetch(api.audioUrl(id)).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)))
  return buffers.get(id)!
}

export default function Edit() {
  const [list, setList] = useState<{ id: string; title: string; tracks: number }[]>([])
  const [p, setP] = useState<Project | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [tab, setTab] = useState<'timeline' | 'sampler' | 'sfx'>('timeline')
  const [msg, setMsg] = useState('')
  const [playing, setPlaying] = useState(false)
  const [head, setHead] = useState(0)
  const [renderUrl, setRenderUrl] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [library, setLibrary] = useState<Asset[]>([])
  const ctx = useRef<AudioContext | null>(null)
  const nodes = useRef<AudioScheduledSourceNode[]>([])
  const t0 = useRef(0)

  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [msgError, setMsgError] = useState(false)
  const refreshList = () => {
    setListLoading(true)
    setListError('')
    return call<typeof list>('/api/edits').then(setList).catch((e) => setListError(e.message)).finally(() => setListLoading(false))
  }
  useEffect(() => { refreshList() }, [])
  const audio = () => (ctx.current ??= new AudioContext())

  const save = useCallback(async (next: Project) => {
    setP(next)
    try { setP(await call<Project>(`/api/edits/${next.id}`, 'PUT', next)) } catch (e) { setMsg((e as Error).message); setMsgError(true) }
  }, [])
  const edit = (fn: (draft: Project) => void) => {
    if (!p) return
    const d = structuredClone(p)
    fn(d)
    save(d)
  }
  const clipOf = (id: string | null) => p?.tracks.flatMap((t) => t.clips).find((c) => c.id === id) ?? null
  const selected = clipOf(sel)
  const length = p ? Math.max(8, ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + clipLen(c)))) : 0

  // ---- Preview (placement, gain, fades; effects and stretch are heard after Render) ----
  const stop = () => { nodes.current.forEach((n) => { try { n.stop() } catch { /* stopped */ } }); nodes.current = []; setPlaying(false) }
  const play = async () => {
    if (!p) return
    stop()
    const c = audio()
    await c.resume()
    const start = c.currentTime + 0.15
    t0.current = start - head
    for (const t of p.tracks) {
      if (t.mute) continue
      for (const cl of t.clips) {
        const buf = await decode(c, cl.sourceId)
        const src = c.createBufferSource()
        src.buffer = buf
        src.playbackRate.value = cl.stretch?.tempo ?? 1
        const g = c.createGain()
        const at = start + cl.start - head
        const len = clipLen(cl)
        const vol = 10 ** ((cl.gainDb + t.gainDb) / 20)
        if (at + len < start) continue
        const skip = Math.max(0, start - at)
        g.gain.setValueAtTime(cl.fadeIn ? 0 : vol, Math.max(at, start))
        if (cl.fadeIn) g.gain.linearRampToValueAtTime(vol, at + cl.fadeIn)
        if (cl.fadeOut) { g.gain.setValueAtTime(vol, at + len - cl.fadeOut); g.gain.linearRampToValueAtTime(0, at + len) }
        src.connect(g).connect(c.destination)
        src.start(Math.max(at, start), cl.srcIn + skip * (cl.stretch?.tempo ?? 1), len - skip)
        nodes.current.push(src)
      }
    }
    setPlaying(true)
  }
  useEffect(() => {
    if (!playing) return
    let raf = 0
    const tick = () => { const t = (ctx.current?.currentTime ?? 0) - t0.current; setHead(t); if (t > length + 0.5) stop(); else raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing])

  // ---- Dragging clips: move by the body, trim by the edges ----
  const drag = useRef<{ id: string; mode: 'move' | 'in' | 'out'; x: number; orig: Clip } | null>(null)
  const down = (e: RPointerEvent, c: Clip, mode: 'move' | 'in' | 'out') => {
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture(e.pointerId)
    drag.current = { id: c.id, mode, x: e.clientX, orig: structuredClone(c) }
    setSel(c.id)
  }
  const move = (e: RPointerEvent) => {
    const d = drag.current
    if (!d || !p) return
    const dt = (e.clientX - d.x) / PX
    const beat = 60 / p.bpm
    const snap = (t: number) => Math.round(t / (beat / 2)) * (beat / 2)
    setP((cur) => {
      if (!cur) return cur
      const n = structuredClone(cur)
      const c = n.tracks.flatMap((t) => t.clips).find((x) => x.id === d.id)!
      if (d.mode === 'move') c.start = Math.max(0, snap(d.orig.start + dt))
      if (d.mode === 'in') { const s = Math.min(d.orig.srcOut - 0.1, Math.max(0, d.orig.srcIn + dt)); c.start = Math.max(0, d.orig.start + (s - d.orig.srcIn)); c.srcIn = s }
      if (d.mode === 'out') c.srcOut = Math.max(c.srcIn + 0.1, d.orig.srcOut + dt)
      return n
    })
  }
  const up = () => { if (drag.current && p) save(p); drag.current = null }

  const split = () => edit((d) => {
    for (const t of d.tracks) {
      const i = t.clips.findIndex((c) => c.id === sel)
      if (i < 0) continue
      const c = t.clips[i]
      const at = head - c.start
      if (at <= 0.05 || at >= clipLen(c) - 0.05) return
      const cut = c.srcIn + at * (c.stretch?.tempo ?? 1)
      t.clips.splice(i + 1, 0, { ...structuredClone(c), id: `c${Date.now()}`, srcIn: cut, start: head, fadeIn: 0 })
      c.srcOut = cut
      c.fadeOut = 0
    }
  })

  const addTake = (a: Asset, trackIndex = a.kind === 'voice' ? 1 : a.kind === 'sfx' ? 2 : 0) => edit((d) => {
    const t = d.tracks[trackIndex] ?? d.tracks[0]
    const start = Math.max(0, ...t.clips.map((c) => c.start + clipLen(c)))
    t.clips.push({ id: `c${Date.now()}`, sourceId: a.id, label: a.title, srcIn: 0, srcOut: a.duration ?? 10, start, gainDb: 0, fadeIn: 0, fadeOut: 0, effects: [] })
  })

  const doRender = async (toLibrary: boolean) => {
    if (!p) return
    setMsgError(false)
    setMsg('Rendering…')
    try {
      const r = await call<{ url: string; length: number; cached: boolean; credits: string[] }>(`/api/edits/${p.id}/render`, 'POST', { toLibrary })
      setRenderUrl(`${r.url}?t=${Date.now()}`)
      setMsg(`Rendered ${r.length.toFixed(1)} s${r.cached ? ' (unchanged, from cache)' : ''}${toLibrary ? ', saved to the library' : ''}.${r.credits.length ? ` Credits needed: ${r.credits.join(', ')}` : ''}`)
    } catch (e) { setMsg((e as Error).message); setMsgError(true) }
  }

  if (!p) {
    return (
      <main className="studio">
        <h2 className="page-title">Edit</h2>
        <p className="lede">Arrange takes on tracks: cut, move, fade, stretch, add effects like a trance-gate or a filter sweep, slice a take onto pads, drop in sound effects, and render.</p>
        <button className="btn" onClick={async () => { const n = await call<Project>('/api/edits', 'POST', { title: 'Untitled arrangement', bpm: 90 }); setP(n); refreshList() }}>New arrangement</button>
        {listLoading && <p className="empty" role="status">Loading arrangements…</p>}
        {listError && <p className="notice error" role="alert">{listError} Check your connection. <button className="btn ghost small" onClick={refreshList}>Reload arrangements</button></p>}
        {list.length === 0 && !listLoading && !listError && <p className="empty">No arrangements yet. Start with New arrangement.</p>}
        <div className="takes" style={{ marginTop: 16 }}>
          {list.map((x) => <button key={x.id} className="well" style={{ padding: 12, textAlign: 'left', color: 'inherit', cursor: 'pointer' }} onClick={() => call<Project>(`/api/edits/${x.id}`).then(setP)}><span className="tape small">{x.title}</span></button>)}
        </div>
      </main>
    )
  }

  return (
    <main className="studio">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input className="brief" style={{ fontSize: 18, flex: '1 1 200px' }} value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} onBlur={() => save(p)} aria-label="Title" />
        <label className="meta" style={{ color: 'var(--text-dim)' }}>Tempo <input className="input" style={{ width: 70 }} type="number" value={p.bpm} onChange={(e) => save({ ...p, bpm: Number(e.target.value) || 90 })} /></label>
      </div>
      <div className="toggle-row" style={{ margin: '12px 0' }} role="tablist">
        {(['timeline', 'sampler', 'sfx'] as const).map((t) => <button key={t} className="chip" role="tab" aria-selected={tab === t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t === 'timeline' ? 'Timeline' : t === 'sampler' ? 'Sampler' : 'Sound effects'}</button>)}
      </div>

      {tab === 'timeline' && (
        <>
          <div className="rt-bar">
            <button className="btn" onClick={() => (playing ? stop() : play())}>{playing ? 'Stop' : 'Play'}</button>
            <button className="btn ghost small" onClick={() => { stop(); setHead(0) }}>To start</button>
            <button className="btn ghost small" onClick={async () => setP(await call<Project>(`/api/edits/${p.id}/undo`, 'POST'))}>Undo</button>
            <button className="btn ghost small" onClick={async () => setP(await call<Project>(`/api/edits/${p.id}/redo`, 'POST'))}>Redo</button>
            <button className="btn ghost small" onClick={() => setAdding(!adding)} aria-expanded={adding}>Add take</button>
            <span className="time" style={{ color: 'var(--amber)' }}>{secs(head)}</span>
          </div>
          <p className="meta" style={{ color: 'var(--text-dim)', fontSize: 13, margin: '0 0 8px' }}>Play previews placement, gain and fades. Effects and stretch are heard after Render.</p>

          {adding && (
            <div className="well" style={{ padding: 10, marginBottom: 10 }}>
              <input className="input" placeholder="Search the library" onChange={(e) => api.assets({ q: e.target.value, limit: '20' }).then((xs) => setLibrary(xs.filter((x) => x.mime.startsWith('audio/'))))} onFocus={() => api.assets({ limit: '20' }).then((xs) => setLibrary(xs.filter((x) => x.mime.startsWith('audio/'))))} />
              <ul className="rows" style={{ marginTop: 6, maxHeight: 220, overflowY: 'auto' }}>
                {library.map((a) => <li key={a.id}><span className="meta" style={{ flex: 1, fontSize: 12 }}>{a.title} <span style={{ color: 'var(--text-dim)' }}>({a.kind}, {secs(a.duration)})</span></span><button className="btn small" onClick={() => addTake(a)}>Add</button></li>)}
              </ul>
            </div>
          )}

          {p.tracks.every((t) => t.clips.length === 0) && <p className="empty">No clips yet. Use Add take to start arranging.</p>}
          <div className="timeline well" onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setHead(Math.max(0, (e.clientX - r.left + (e.currentTarget as HTMLElement).scrollLeft - 72) / PX)) }}>
            <div className="lanes" style={{ width: 72 + length * PX + 80 }}>
              <div className="ruler">{Array.from({ length: Math.ceil(length) + 2 }, (_, s) => <span key={s} style={{ left: 72 + s * PX }}>{s % 4 === 0 ? `${s}s` : ''}</span>)}</div>
              {p.tracks.map((t, ti) => (
                <div key={t.id} className="lane">
                  <button className={`lane-name${t.mute ? ' muted' : ''}`} onClick={(e) => { e.stopPropagation(); edit((d) => { d.tracks[ti].mute = !d.tracks[ti].mute }) }} title="Mute">{t.name}</button>
                  {t.clips.map((c) => (
                    <div key={c.id} className={`clip${sel === c.id ? ' sel' : ''}`} style={{ left: 72 + c.start * PX, width: Math.max(12, clipLen(c) * PX) }}
                      onPointerDown={(e) => down(e, c, 'move')} onClick={(e) => e.stopPropagation()}>
                      <span className="edge in" onPointerDown={(e) => down(e, c, 'in')} />
                      <span className="clip-label">{c.label ?? c.sourceId}{c.effects.length ? `, ${c.effects.map((f) => FX[f.type].label).join(', ')}` : ''}</span>
                      <span className="edge out" onPointerDown={(e) => down(e, c, 'out')} />
                    </div>
                  ))}
                </div>
              ))}
              <div className="playhead" style={{ left: 72 + head * PX }} />
            </div>
          </div>

          {selected && (
            <section className="well" style={{ padding: 12, marginTop: 12 }}>
              <span className="tape small">{selected.label ?? selected.sourceId}</span>
              <div className="inspector">
                <label>Gain dB<input type="range" min={-24} max={12} step={0.5} value={selected.gainDb} onChange={(e) => edit((d) => { clipIn(d, selected.id).gainDb = Number(e.target.value) })} /><b>{selected.gainDb}</b></label>
                <label>Fade in s<input type="range" min={0} max={Math.min(8, clipLen(selected) / 2)} step={0.1} value={selected.fadeIn} onChange={(e) => edit((d) => { clipIn(d, selected.id).fadeIn = Number(e.target.value) })} /><b>{selected.fadeIn}</b></label>
                <label>Fade out s<input type="range" min={0} max={Math.min(8, clipLen(selected) / 2)} step={0.1} value={selected.fadeOut} onChange={(e) => edit((d) => { clipIn(d, selected.id).fadeOut = Number(e.target.value) })} /><b>{selected.fadeOut}</b></label>
                <label>Tempo ×<input type="range" min={0.5} max={2} step={0.05} value={selected.stretch?.tempo ?? 1} onChange={(e) => edit((d) => { const c = clipIn(d, selected.id); c.stretch = { tempo: Number(e.target.value), semitones: c.stretch?.semitones ?? 0 } })} /><b>{(selected.stretch?.tempo ?? 1).toFixed(2)}</b></label>
                <label>Pitch st<input type="range" min={-12} max={12} step={1} value={selected.stretch?.semitones ?? 0} onChange={(e) => edit((d) => { const c = clipIn(d, selected.id); c.stretch = { tempo: c.stretch?.tempo ?? 1, semitones: Number(e.target.value) } })} /><b>{selected.stretch?.semitones ?? 0}</b></label>
              </div>
              <div className="toggle-row" style={{ marginTop: 6 }}>
                {Object.entries(FX).map(([k, f]) => {
                  const on = selected.effects.some((x) => x.type === k)
                  return <button key={k} className="chip" aria-pressed={on} onClick={() => edit((d) => { const c = clipIn(d, selected.id); c.effects = on ? c.effects.filter((x) => x.type !== k) : [...c.effects, f.make(d.bpm)] })}>{f.label}</button>
                })}
              </div>
              {selected.effects.some((x) => x.type === 'trancegate') && (
                <div className="toggle-row" style={{ marginTop: 6 }}>
                  <span className="meta" style={{ color: 'var(--text-dim)', fontSize: 13 }}>Gate rate</span>
                  {[4, 8, 16].map((div) => <button key={div} className="chip" aria-pressed={selected.effects.find((x) => x.type === 'trancegate')?.division === div} onClick={() => edit((d) => { const g = clipIn(d, selected.id).effects.find((x) => x.type === 'trancegate')!; g.division = div })}>1/{div}</button>)}
                </div>
              )}
              <div className="toggle-row" style={{ marginTop: 8 }}>
                <button className="btn small" onClick={split}>Split at playhead</button>
                <button className="btn ghost small" onClick={() => edit((d) => { for (const t of d.tracks) t.clips = t.clips.filter((c) => c.id !== selected.id) })}>Remove clip</button>
              </div>
            </section>
          )}

          <div className="rt-bar" style={{ marginTop: 14 }}>
            <button className="btn" onClick={() => doRender(false)}>Render</button>
            <button className="btn ghost" onClick={() => doRender(true)}>Render to library</button>
            <button className="btn ghost small" onClick={() => { setP(null); refreshList() }}>All arrangements</button>
          </div>
          {msg && <p className={`notice${msgError ? ' error' : ''}`} role={msgError ? 'alert' : 'status'}>{msg}{msgError && ' Check your connection, then try again.'}</p>}
          {renderUrl && <audio controls src={renderUrl} style={{ width: '100%' }} />}
        </>
      )}

      {tab === 'sampler' && <Sampler bpm={p.bpm} audio={audio} onPrint={(clips) => edit((d) => {
        // Printed patterns get their own lane, so they don't stack on the music.
        let t = d.tracks.find((x) => x.name === 'Pads')
        if (!t) { t = { id: `t${Date.now()}`, name: 'Pads', gainDb: 0, mute: false, clips: [], effects: [] }; d.tracks.push(t) }
        t.clips.push(...clips)
      })} />}
      {tab === 'sfx' && <Sfx onAdd={(a) => { addTake(a, 2); setTab('timeline') }} />}
    </main>
  )
}

function clipIn(d: Project, id: string): Clip {
  return d.tracks.flatMap((t) => t.clips).find((c) => c.id === id)!
}

// ---------------- Sampler ----------------

function Sampler({ bpm, audio, onPrint }: { bpm: number; audio: () => AudioContext; onPrint: (clips: Clip[]) => void }) {
  const [takes, setTakes] = useState<Asset[]>([])
  const [take, setTake] = useState<Asset | null>(null)
  const [pads, setPads] = useState<Slice[]>([])
  const [armed, setArmed] = useState(0)
  const [steps, setSteps] = useState<(number | null)[]>(Array(16).fill(null))
  const [running, setRunning] = useState(false)
  const [step, setStep] = useState(-1)
  const timer = useRef<number | undefined>(undefined)

  const [err, setErr] = useState('')
  const [loadingTakes, setLoadingTakes] = useState(true)
  // Music first: voice lines and images aren't useful on pads.
  useEffect(() => { api.assets({ limit: '400' }).then((xs) => setTakes(xs.filter((x) => x.mime.startsWith('audio/') && x.kind !== 'voice'))).catch((e) => setErr(e.message)).finally(() => setLoadingTakes(false)) }, [])
  const load = async (a: Asset) => {
    setTake(a)
    setPads([])
    setErr('')
    try {
      const r = await call<{ slices: Slice[] }>(`/api/assets/${a.id}/slices`, 'POST', { everyBeats: 1 })
      setPads(r.slices.slice(0, 16))
      decode(audio(), a.id)
    } catch (e) { setErr((e as Error).message) }
  }
  const hit = async (i: number) => {
    if (!take || !pads[i]) return
    const c = audio()
    await c.resume()
    const buf = await decode(c, take.id)
    const s = pads[i]
    const src = c.createBufferSource()
    const g = c.createGain()
    const len = s.end - s.start
    src.buffer = buf
    g.gain.setValueAtTime(0, c.currentTime)
    g.gain.linearRampToValueAtTime(1, c.currentTime + 0.005) // 5 ms edges: no clicks
    g.gain.setValueAtTime(1, c.currentTime + len - 0.005)
    g.gain.linearRampToValueAtTime(0, c.currentTime + len)
    src.connect(g).connect(c.destination)
    src.start(c.currentTime, s.start, len)
  }
  const stepDur = 60 / bpm / 4 // sixteenth notes
  useEffect(() => {
    if (!running) return
    let i = 0
    timer.current = window.setInterval(() => { setStep(i); const p = steps[i]; if (p != null) hit(p); i = (i + 1) % 16 }, stepDur * 1000)
    return () => window.clearInterval(timer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, steps, stepDur])

  const print = () => {
    if (!take) return
    const clips: Clip[] = []
    steps.forEach((p, i) => {
      if (p == null || !pads[p]) return
      const s = pads[p]
      clips.push({ id: `c${Date.now()}${i}`, sourceId: take.id, label: `pad ${p + 1}`, srcIn: s.start, srcOut: Math.min(s.end, s.start + stepDur), start: i * stepDur, gainDb: 0, fadeIn: 0.005, fadeOut: 0.005, effects: [] })
    })
    onPrint(clips)
  }

  return (
    <section>
      <p className="lede">Choose a take: it's cut into beat-long slices on its measured beat grid. Tap a pad to hear it; pick a pad, then tap steps to sequence it.</p>
      <select className="select" value={take?.id ?? ''} onChange={(e) => { const a = takes.find((x) => x.id === e.target.value); if (a) load(a) }} aria-label="Take to slice">
        <option value="">Choose a take…</option>
        {takes.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
      </select>
      {loadingTakes && <p className="empty" role="status">Loading takes…</p>}
      {!loadingTakes && !err && takes.length === 0 && <p className="empty">No takes to slice. Make a take on the Create page.</p>}
      {take && !pads.length && !err && <p className="notice">Finding the beats…</p>}
      {err && <p className="notice error" role="alert">{err} Check your connection, then try again.</p>}
      {pads.length > 0 && (
        <>
          <div className="pads">
            {pads.map((s, i) => (
              <button key={i} className={`pad${armed === i ? ' armed' : ''}`} style={{ ['--cap' as string]: ['var(--cap-red)', 'var(--cap-yellow)', 'var(--cap-blue)', 'var(--cap-green)'][i % 4] }}
                onPointerDown={() => { hit(i); setArmed(i) }}>{i + 1}</button>
            ))}
          </div>
          <div className="steps" aria-label="16 steps">
            {steps.map((p, i) => (
              <button key={i} className={`step${p != null ? ' on' : ''}${step === i ? ' now' : ''}${i % 4 === 0 ? ' beat' : ''}`} onClick={() => setSteps((xs) => xs.map((x, j) => (j === i ? (x === armed ? null : armed) : x)))}>{p != null ? p + 1 : ''}</button>
            ))}
          </div>
          <div className="toggle-row" style={{ marginTop: 10 }}>
            <button className="btn" onClick={() => { audio().resume(); setRunning(!running) }}>{running ? 'Stop' : 'Play pattern'}</button>
            <button className="btn ghost" onClick={() => setSteps(Array(16).fill(null))}>Clear</button>
            <button className="btn ghost" onClick={print}>Print to timeline</button>
          </div>
        </>
      )}
    </section>
  )
}

// ---------------- Sound effects ----------------

type Hit = { id: number; name: string; duration: number; license: string; username: string; url: string; preview: string; tags: string[] }

function Sfx({ onAdd }: { onAdd: (a: Asset) => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [err, setErr] = useState('')
  const preview = useRef<HTMLAudioElement | null>(null)
  const [searched, setSearched] = useState(false)
  const search = async () => {
    setErr('')
    try { setHits(await call<Hit[]>(`/api/sfx/search?q=${encodeURIComponent(q)}`)); setSearched(true) } catch (e) { setErr((e as Error).message) }
  }
  return (
    <section>
      <p className="lede">Sound effects from Freesound. Each keeps its licence and author; renders list the credits you need.</p>
      <div style={{ display: 'flex', gap: 8 }}>
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} placeholder="wind, ticking clock, paper rustle…" aria-label="Search sound effects" />
        <button className="btn" onClick={search}>Search</button>
      </div>
      {err && <p className="notice error" role="alert">{err} Check your connection, then try again.</p>}
      {searched && hits.length === 0 && !err && <p className="empty">No sound effects match. Try other words and search again.</p>}
      <ul className="rows" style={{ marginTop: 10 }}>
        {hits.map((h) => (
          <li key={h.id}>
            <button className="btn ghost small" onClick={() => { preview.current ??= new Audio(); preview.current.src = h.preview; preview.current.play() }}>▶</button>
            <span className="meta" style={{ flex: 1, fontSize: 12 }}>{h.name} <span style={{ color: 'var(--text-dim)' }}>{h.duration.toFixed(1)} s, {h.license}, by {h.username}</span></span>
            <button className="btn small" onClick={async () => onAdd(await call<Asset>('/api/sfx/import', 'POST', { hit: h }))}>Add</button>
          </li>
        ))}
      </ul>
    </section>
  )
}
