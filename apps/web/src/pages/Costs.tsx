// Costs: today against the cap, recent days, and spend per model.
import { useEffect, useState } from 'react'
import { api, money, type Ledger } from '../api'

export default function Costs() {
  const [l, setL] = useState<Ledger | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api.cost().then(setL).catch(() => setError('Could not load costs.')) }, [])
  if (!l) return <main className="studio"><h2 className="page-title">Costs</h2>{error ? <p className="notice error" role="alert">{error} Check your connection. <button className="btn ghost small" onClick={() => location.reload()}>Reload costs</button></p> : <p className="empty" role="status">Loading costs…</p>}</main>
  const maxDay = Math.max(0.01, ...l.byDay.map((d) => d.usd))
  const maxModel = Math.max(0.01, ...l.byModel.map((m) => m.usd))
  return (
    <main className="studio">
      <h2 className="page-title">Costs</h2>
      <div className="big-number">{money(l.today)}</div>
      <p className="lede">Spent today, of your {money(l.dailyCap)} daily limit. {money(l.total)} in total. Generation stops at the limit.</p>
      <div className="well" style={{ height: 14, overflow: 'hidden' }}>
        <div style={{ width: `${Math.min(100, (l.today / l.dailyCap) * 100)}%`, height: '100%', background: 'var(--amber)' }} />
      </div>
      <h3 className="engraved">By day</h3>
      {l.byDay.map((d) => (
        <div key={d.day} className="ledger-bar"><span>{d.day}</span><div className="fill" style={{ width: `${(d.usd / maxDay) * 100}%` }} /><span>{money(d.usd)}</span></div>
      ))}
      <h3 className="engraved">By model</h3>
      {l.byModel.map((m) => (
        <div key={m.model} className="ledger-bar"><span title={m.model}>{m.model.replace('lyria-', '')}</span><div className="fill" style={{ width: `${(m.usd / maxModel) * 100}%` }} /><span>{money(m.usd)}</span></div>
      ))}
      {l.byModel.length === 0 && <p className="empty">Nothing spent yet. <button className="btn ghost small" onClick={() => (location.hash = 'create')}>Create a take</button></p>}
    </main>
  )
}
