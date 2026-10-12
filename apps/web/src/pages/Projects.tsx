// Projects: preset packs as cue sheets. Each cue shows how many takes exist and which are kept.
import { useEffect, useState } from 'react'
import { api, type Asset, type Pack } from '../api'
import { TakeRow } from '../components/TakeRow'

export default function Projects() {
  const [packs, setPacks] = useState<Pack[]>([])
  const [assets, setAssets] = useState<Asset[]>([])
  const [open, setOpen] = useState<string | null>(null)

  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    Promise.allSettled([
      api.presets().then(setPacks),
      api.assets({ limit: '500' }).then(setAssets),
    ]).then((results) => {
      if (results.some((r) => r.status === 'rejected')) setError('Could not load projects or their takes.')
      setLoading(false)
    })
  }, [])

  return (
    <main className="studio">
      <h2 className="page-title">Projects</h2>
      <p className="lede">Each project is a cue sheet: the pieces it needs, ready prompts, and the takes made so far.</p>
      {loading && <p className="empty" role="status">Loading projects…</p>}
      {error && <p className="notice error" role="alert">{error} Check your connection. <button className="btn ghost small" onClick={() => location.reload()}>Reload projects</button></p>}
      {!loading && !error && packs.length === 0 && <p className="empty">No projects yet. <button className="btn ghost small" onClick={() => (location.hash = 'create')}>Create a take</button></p>}
      {packs.map((p) => (
        <section key={p.pack} style={{ marginTop: 26 }}>
          <span className="tape big">{p.label}</span>
          {p.description && <p className="lede" style={{ marginTop: 10 }}>{p.description}</p>}
          {p.rules?.guidance && <p className="lint">{p.rules.guidance}</p>}
          <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
            {p.cues.map((c) => {
              const mine = assets.filter((a) => a.project === p.pack && a.cue === c.id)
              const kept = mine.filter((a) => a.favorite).length
              const key = `${p.pack}/${c.id}`
              return (
                <div key={c.id} className="well" style={{ padding: 12 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
                    <strong style={{ fontStretch: '80%', fontSize: 13 }}>{c.title}</strong>
                    <span className="meta" style={{ color: kept ? 'var(--amber)' : 'var(--text-dim)', fontSize: 12 }}>
                      {mine.length ? `${mine.length} take${mine.length > 1 ? 's' : ''}${kept ? `, ${kept} kept` : ''}` : 'No takes yet'}
                    </span>
                  </div>
                  {c.brief && <p style={{ margin: '6px 0', color: 'var(--text-dim)', fontSize: 12 }}>{c.brief}</p>}
                  <div className="toggle-row">
                    <button className="btn small" onClick={() => (location.hash = `create?preset=${key}`)}>Make takes</button>
                    {mine.length > 0 && <button className="btn ghost small" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>{open === key ? 'Hide takes' : 'Show takes'}</button>}
                  </div>
                  {open === key && <div className="takes" style={{ marginTop: 10 }}>{mine.map((a) => <TakeRow key={a.id} asset={a} />)}</div>}
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </main>
  )
}
