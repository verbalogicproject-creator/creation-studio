// Library: every take, searchable, with export into any project folder.
import { useEffect, useRef, useState } from 'react'
import { api, estimatedMoney, type Asset } from '../api'
import { TakeRow } from '../components/TakeRow'

const PROFILES = [
  { id: 'bed', label: 'Background bed (quiet, under a voice)' },
  { id: 'web', label: 'Web or app (MP3, −16 LUFS)' },
  { id: 'podcast', label: 'Podcast' },
  { id: 'master', label: 'Master WAV, original level' },
  { id: 'archive', label: 'Archive FLAC' },
]

export default function Library() {
  const [assets, setAssets] = useState<Asset[] | null>(null)
  const [q, setQ] = useState('')
  const [kept, setKept] = useState(false)
  const [exporting, setExporting] = useState<Asset | null>(null)
  const [to, setTo] = useState('~/projects/parents/story/music/scene-01')
  const [profile, setProfile] = useState('bed')
  const [loop, setLoop] = useState(true)
  const [msg, setMsg] = useState('')
  const [bySound, setBySound] = useState(false)
  const [like, setLike] = useState<Asset | null>(null)
  const [pending, setPending] = useState<{ takes: number; usd: number } | null>(null)
  const [searchCost, setSearchCost] = useState<number | null>(null)
  const [searching, setSearching] = useState(false)
  const searchBusy = useRef(false)
  const request = useRef(0)
  const lastSearch = useRef<{ q?: string; like?: string }>({})

  const [error, setError] = useState(false)

  useEffect(() => {
    if (bySound || like) return
    const current = ++request.current
    let active = true
    const t = setTimeout(() => {
      api.assets({ q, ...(kept ? { favorite: '1' } : {}) })
        .then((xs) => { if (active && request.current === current) { setAssets(xs); setError(false); setMsg('') } })
        .catch((e) => { if (active && request.current === current) { setMsg(e.message); setError(true) } })
    }, 200)
    return () => { active = false; clearTimeout(t) }
  }, [q, kept, bySound, like])

  useEffect(() => {
    let active = true
    setSearchCost(null)
    if (!bySound || !q.trim()) return
    const t = setTimeout(() => {
      api.estimateAction('search', q).then((r) => { if (active) setSearchCost(r.usd) }).catch(() => {})
    }, 200)
    return () => { active = false; clearTimeout(t) }
  }, [q, bySound])

  const find = async (query: { q?: string; like?: string }, index = false) => {
    if (searchBusy.current) return
    searchBusy.current = true
    setSearching(true)
    setMsg('')
    setError(false)
    const current = ++request.current
    lastSearch.current = query
    try {
      const r = await api.find({ ...query, ...(index ? { index: true } : {}) })
      if (request.current !== current) return
      setPending(r.pending)
      setAssets(r.results.map((x) => x.asset).filter(Boolean))
    } catch (e) {
      if (request.current === current) { setMsg((e as Error).message); setError(true) }
    } finally {
      searchBusy.current = false
      setSearching(false)
    }
  }

  const search = () => {
    if (!q.trim() || searchBusy.current) return
    setLike(null)
    void find({ q })
  }

  const doExport = async () => {
    if (!exporting) return
    setError(false)
    setMsg('Exporting…')
    try {
      const r = await api.exportTo(exporting.id, { to, profile, loop: loop ? 2 : undefined })
      setMsg(`Exported to ${r.file} (${r.duration.toFixed(1)} s, ${r.lufs} LUFS), with a provenance file beside it.`)
      setExporting(null)
    } catch (e) {
      setMsg((e as Error).message)
      setError(true)
    }
  }

  return (
    <main className="studio">
      <h2 className="page-title">Library</h2>
      <p className="lede">Every take you've made, with its prompt. Keep the good ones and export them into a project.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input className="input" style={{ flex: '1 1 220px' }} placeholder="Search titles, prompts, briefs" value={q} onChange={(e) => { setQ(e.target.value); setLike(null) }} onKeyDown={(e) => { if (e.key === 'Enter' && bySound && !e.nativeEvent.isComposing) { e.preventDefault(); search() } }} aria-label="Search the library" />
        <button className="chip" aria-pressed={kept} onClick={() => setKept(!kept)}>Kept only</button>
        <button className="chip" aria-pressed={bySound} onClick={() => setBySound(!bySound)} title="Search by what the music sounds like">By sound</button>
        {bySound && <button className="btn" disabled={!q.trim() || searching} onClick={search}>{searching ? 'Searching…' : `Search by sound${searchCost !== null ? ` (about ${estimatedMoney(searchCost)})` : ''}`}</button>}
      </div>
      {like && <p className="notice">Takes that sound like "{like.title}". <button className="btn ghost small" onClick={() => setLike(null)}>Show everything</button></p>}
      {(bySound || like) && pending && pending.takes > 0 && (
        <p className="notice">
          {pending.takes} newer {pending.takes === 1 ? 'take isn’t' : 'takes aren’t'} in the sound search yet.{' '}
          <button className="btn ghost small" disabled={searching} onClick={() => { setPending(null); void find(lastSearch.current, true) }}>Add them (about {estimatedMoney(pending.usd)})</button>
        </p>
      )}

      {msg && <p className={`notice${error ? ' error' : ''}`} role={error ? 'alert' : 'status'}>{msg}{error && <> Check your connection, then try again. <button className="btn ghost small" onClick={() => location.reload()}>Reload library</button></>}</p>}

      {exporting && (
        <section className="well" style={{ padding: 14, margin: '16px 0' }}>
          <span className="tape small">{exporting.title}</span>
          <div className="field"><label htmlFor="to">Folder</label><input id="to" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="field">
            <label htmlFor="profile">Profile</label>
            <select id="profile" className="select" value={profile} onChange={(e) => setProfile(e.target.value)}>
              {PROFILES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </div>
          <div className="toggle-row">
            <button className="chip" aria-pressed={loop} onClick={() => setLoop(!loop)}>Seamless loop</button>
            <button className="btn" onClick={doExport}>Export</button>
            <button className="btn ghost" onClick={() => setExporting(null)}>Cancel</button>
          </div>
        </section>
      )}

      <div className="takes" style={{ marginTop: 16 }}>
        {assets?.map((a) => (
          <TakeRow key={a.id} asset={a} onExport={setExporting} onMoreLike={(a) => { if (searchBusy.current) return; setLike(a); void find({ like: a.id }) }} onChange={(n) => setAssets((xs) => (n ? xs!.map((x) => (x.id === n.id ? n : x)) : xs!.filter((x) => x.id !== a.id)))} />
        ))}
      </div>
      {assets === null && !error && <p className="empty" role="status">Loading takes…</p>}
      {assets?.length === 0 && <p className="empty">{q || kept || like ? <>No takes match. Try other words or clear the filters. <button className="btn ghost small" onClick={() => { setQ(''); setKept(false); setLike(null); setBySound(false); setPending(null) }}>Clear search</button></> : <>No takes yet. Describe some music on the Create page. <button className="btn ghost small" onClick={() => (location.hash = 'create')}>Create a take</button></>}</p>}
    </main>
  )
}
