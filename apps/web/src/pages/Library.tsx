// Library: every take, searchable, with export into any project folder.
import { useEffect, useState } from 'react'
import { api, type Asset } from '../api'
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
  const [indexing, setIndexing] = useState(0)

  useEffect(() => {
    const t = setTimeout(() => {
      const bySoundRun = (query: { q?: string; like?: string }) =>
        api.find({ ...query, ...(indexing ? { index: '1' as const } : {}) }).then((r) => {
          setPending(r.pending)
          return r.results.map((x) => x.asset).filter(Boolean)
        })
      const run = like
        ? bySoundRun({ like: like.id })
        : bySound && q.trim()
          ? bySoundRun({ q })
          : api.assets({ q, ...(kept ? { favorite: '1' } : {}) })
      run.then(setAssets).catch((e) => setMsg(e.message))
    }, bySound ? 600 : 200)
    return () => clearTimeout(t)
  }, [q, kept, bySound, like, indexing])

  const doExport = async () => {
    if (!exporting) return
    setMsg('Exporting…')
    try {
      const r = await api.exportTo(exporting.id, { to, profile, loop: loop ? 2 : undefined })
      setMsg(`Exported to ${r.file} (${r.duration.toFixed(1)} s, ${r.lufs} LUFS), with a provenance file beside it.`)
      setExporting(null)
    } catch (e) {
      setMsg((e as Error).message)
    }
  }

  return (
    <main>
      <h2 className="page-title">Library</h2>
      <p className="lede">Every take you've made, with its prompt. Keep the good ones and export them into a project.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input className="input" style={{ flex: '1 1 220px' }} placeholder="Search titles, prompts, briefs" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the library" />
        <button className="chip" aria-pressed={kept} onClick={() => setKept(!kept)}>Kept only</button>
        <button className="chip" aria-pressed={bySound} onClick={() => setBySound(!bySound)} title="Search by what the music sounds like">By sound</button>
      </div>
      {like && <p className="notice">Takes that sound like "{like.title}". <button className="btn ghost small" onClick={() => setLike(null)}>Show everything</button></p>}
      {(bySound || like) && pending && pending.takes > 0 && (
        <p className="notice">
          {pending.takes} newer {pending.takes === 1 ? 'take isn’t' : 'takes aren’t'} in the sound search yet.{' '}
          <button className="btn ghost small" onClick={() => setIndexing(indexing + 1)}>Add them (about ${pending.usd.toFixed(2)})</button>
        </p>
      )}

      {msg && <p className="notice">{msg}</p>}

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
          <TakeRow key={a.id} asset={a} onExport={setExporting} onMoreLike={setLike} onChange={(n) => setAssets((xs) => (n ? xs!.map((x) => (x.id === n.id ? n : x)) : xs!.filter((x) => x.id !== a.id)))} />
        ))}
      </div>
      {assets?.length === 0 && <p className="empty">{q || kept ? 'Nothing matches. Try other words, or turn off "Kept only".' : 'Nothing here yet. Describe some music on the Create page.'}</p>}
    </main>
  )
}
