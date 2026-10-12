// Create: describe the music → Gemini writes interpretations → pick one (or write your own)
// → see the cost → generate takes → compare them A/B at the same position.
import { useEffect, useState } from 'react'
import { api, estimatedMoney, money, type Asset, type JobEvent, type Lint, type ModelsResponse, type Pack, type Variant, type Verdict } from '../api'
import { CAPS } from '../components/controls'
import { usePlayer } from '../components/player'
import { TakeRow } from '../components/TakeRow'

type Draft = { prompt: string; title: string; brief?: string; project?: string; cue?: string; preset?: string }

function readPresetFromHash(): string | null {
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '')
  return q.get('preset')
}

export default function Create({ onSpent }: { onSpent: () => void }) {
  const player = usePlayer()
  const [models, setModels] = useState<ModelsResponse | null>(null)
  const [packs, setPacks] = useState<Pack[]>([])
  const [brief, setBrief] = useState('')
  const [model, setModel] = useState('lyria-3-clip-preview')
  const [pack, setPack] = useState('')
  const [loop, setLoop] = useState(false)
  const [variants, setVariants] = useState<Variant[] | null>(null)
  const [thinking, setThinking] = useState(false)
  const [promptCost, setPromptCost] = useState<{ brief: string; pack: string; usd: number } | null>(null)
  const [costFailed, setCostFailed] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [lints, setLints] = useState<Lint[]>([])
  const [takes, setTakes] = useState(2)
  const [cost, setCost] = useState<{ usd: number; needsConfirm: boolean; leftToday: number } | null>(null)
  const [running, setRunning] = useState(false)
  const [events, setEvents] = useState<JobEvent[]>([])
  const [results, setResults] = useState<Asset[]>([])
  const [error, setError] = useState('')
  const [verdicts, setVerdicts] = useState<Verdict[]>([])
  const [revised, setRevised] = useState<{ prompt: string; why: string } | null>(null)
  const [judging, setJudging] = useState(false)

  useEffect(() => {
    api.models().then(setModels).catch((e) => setError(e.message))
    api.presets().then((ps) => {
      setPacks(ps)
      const ref = readPresetFromHash()
      if (!ref) return
      const [p, c] = ref.split('/')
      const cue = ps.find((x) => x.pack === p)?.cues.find((x) => x.id === c)
      if (!cue) return
      setPack(p)
      setBrief(cue.brief ?? '')
      setModel(cue.model === 'pro' ? 'lyria-3.5' : 'lyria-3-clip-preview')
      setDraft({ prompt: cue.prompt, title: cue.title, brief: cue.brief, project: p, cue: cue.id, preset: ref })
    }).catch(() => {})
  }, [])

  useEffect(() => {
    let active = true
    setCostFailed(false)
    if (!brief.trim()) return
    const t = setTimeout(() => {
      api.estimateAction('prompt', brief, pack || undefined)
        .then((r) => { if (active) setPromptCost({ brief, pack, usd: r.usd }) })
        .catch(() => { if (active) setCostFailed(true) })
    }, 200)
    return () => { active = false; clearTimeout(t) }
  }, [brief, pack])

  useEffect(() => {
    if (!draft) return
    const t = setTimeout(() => {
      api.lint(draft.prompt, model).then(setLints).catch(() => {})
      api.estimate(model, takes).then(setCost).catch(() => {})
    }, 300)
    return () => clearTimeout(t)
  }, [draft, model, takes])

  const usable = (id: string) => !models?.discovery || models.discovery.usable.includes(id)
  const choices = (models?.models ?? []).filter((m) => m.kind !== 'realtime' && usable(m.id))
  const promptUsd = promptCost?.brief === brief && promptCost.pack === pack ? promptCost.usd : null

  const write = async () => {
    setError('')
    setThinking(true)
    try {
      setVariants(await api.craft({ brief, variants: 3, model, pack: pack || undefined, loop }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setThinking(false)
    }
  }

  const generate = async () => {
    if (!draft) return
    setError('')
    setEvents([])
    setRunning(true)
    try {
      const { job } = await api.generate({ model, takes, prompt: draft.prompt, title: draft.title, brief: draft.brief ?? brief, project: draft.project ?? (pack || undefined), cue: draft.cue, preset: draft.preset, confirmed: true })
      api.follow(job, (e) => {
        setEvents((xs) => [...xs, e])
        if (e.type === 'take' && e.asset) setResults((rs) => [e.asset!, ...rs])
        if (e.type === 'done') {
          setRunning(false)
          onSpent()
        }
      })
    } catch (e) {
      setError((e as Error).message)
      setRunning(false)
    }
  }

  const fresh = results.slice(0, 8)
  const blocking = lints.some((l) => l.level === 'error')

  return (
    <main className="studio">
      <h2 className="page-title">Describe the music</h2>
      <p className="lede">Say what it's for and how it should feel. Write prompts uses Gemini and costs money. Generating music costs extra. You can write your own prompt for free.</p>

      <textarea className="brief" rows={2} value={brief} onChange={(e) => setBrief(e.target.value)}
        placeholder="A warm morning bed under a voice, acoustic, never busy…" aria-label="Describe the music" />

      <h3 className="engraved">Model</h3>
      <div className="toggle-row" role="radiogroup" aria-label="Model">
        {choices.map((m) => (
          <button key={m.id} className="chip" role="radio" aria-checked={model === m.id} aria-pressed={model === m.id} onClick={() => setModel(m.id)} title={m.bestFor}>
            {m.name}{m.seconds ? `, ${m.seconds} s` : ', full piece'}, {money(m.usdPerCall ?? 0)}
          </button>
        ))}
      </div>

      <h3 className="engraved">Rules</h3>
      <div className="toggle-row">
        <select className="select" style={{ width: 'auto' }} value={pack} onChange={(e) => setPack(e.target.value)} aria-label="Project rules">
          <option value="">No project rules</option>
          {packs.map((p) => <option key={p.pack} value={p.pack}>{p.label}</option>)}
        </select>
        <button className="chip" aria-pressed={loop} onClick={() => setLoop(!loop)}>Must loop</button>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18 }}>
        <button className="btn" disabled={!brief.trim() || thinking || promptUsd === null} onClick={write}>{thinking ? 'Writing prompts…' : `Write prompts${promptUsd !== null ? ` (about ${estimatedMoney(promptUsd)})` : brief.trim() ? costFailed ? ' (cost unavailable)' : ' (checking cost…)' : ''}`}</button>
        <button className="btn ghost" onClick={() => setDraft({ prompt: brief || '', title: 'Untitled', brief })}>Write my own prompt</button>
      </div>

      {error && <p className="notice error" role="alert">{error} Check your connection, then try again.</p>}

      {variants?.length === 0 && <p className="empty">No interpretations yet. Adjust your brief or write your own prompt.</p>}
      {variants && (
        <>
          <h3 className="engraved">Interpretations</h3>
          <div className="variants">
            {variants.map((v, i) => {
              const total = v.spec.sections.length || 1
              return (
                <section key={i} className="variant" style={{ ['--cap' as string]: CAPS[i % CAPS.length] }}>
                  <span className="tape">{v.spec.title}</span>
                  <div className="facts">
                    <span><b>{v.spec.bpm}</b> BPM</span><span><b>{v.spec.key}</b></span><span>{v.spec.genre}</span>
                  </div>
                  <div className="facts">{v.spec.instruments.join(', ')}</div>
                  <div className="sections" aria-label="Structure">
                    {v.spec.sections.map((s, j) => <span key={j} style={{ ['--w' as string]: 1 / total }} title={s.description}>{s.label}</span>)}
                  </div>
                  <p className="meta" style={{ color: 'var(--text-dim)', fontSize: 12 }}>{v.spec.notes}</p>
                  <button className="btn small" onClick={() => setDraft({ prompt: v.prompt, title: v.spec.title, brief, project: pack || undefined })}>Use this</button>
                </section>
              )
            })}
          </div>
        </>
      )}

      {draft && (
        <section style={{ marginTop: 26 }}>
          <h3 className="engraved">Prompt</h3>
          <input className="input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} aria-label="Title" style={{ marginBottom: 8 }} />
          <textarea className="textarea" value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} aria-label="Prompt" rows={6} />
          {lints.map((l, i) => <p key={i} className={`lint ${l.level}`}>{l.message}</p>)}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
            <div className="meta" style={{ color: 'var(--text-dim)' }}>Takes{' '}
              <div className="segmented" role="group" aria-label="Takes">
                {[1, 2, 3, 4].map((n) => <button key={n} type="button" className="chip" aria-pressed={takes === n} onClick={() => setTakes(n)}>{n}</button>)}
              </div>
            </div>
            <button className="btn spend" disabled={running || blocking || !draft.prompt.trim()} onClick={generate}>
              {running ? 'Generating…' : 'Generate'} {cost && <span className="price">{money(cost.usd)}</span>}
            </button>
            {cost && <span className="meta" style={{ color: 'var(--text-dim)', fontSize: 12 }}>{money(cost.leftToday)} left today</span>}
          </div>
        </section>
      )}

      {events.filter((e) => e.type === 'error' || e.type === 'note').map((e, i) => (
        <p key={i} className={`notice${e.type === 'error' ? ' error' : ''}`}>{e.message}{e.type === 'error' && ' Check your connection, then try again.'}</p>
      ))}

      {fresh.length > 0 && (
        <section>
          <h3 className="engraved">New takes</h3>
          {fresh.length > 1 && (
            <div className="toggle-row" style={{ marginBottom: 10 }} aria-label="Compare takes at the same position">
              {fresh.map((a, i) => (
                <button key={a.id} className="chip" aria-pressed={player.current?.id === a.id} onClick={() => (player.current ? player.switchTo(a) : player.play(a))}>
                  {String.fromCharCode(65 + i)}
                </button>
              ))}
              <span className="meta" style={{ alignSelf: 'center', color: 'var(--text-dim)', fontSize: 12 }}>Switch takes without losing your place</span>
              <button className="btn small" disabled={judging} onClick={async () => {
                setJudging(true)
                try {
                  const r = await api.judge({ ids: fresh.map((a) => a.id), brief: draft?.brief || brief || draft?.prompt || '', prompt: draft?.prompt, model, takes })
                  setVerdicts(r.cards)
                  setRevised(r.revised)
                } catch (e) { setError((e as Error).message) } finally { setJudging(false) }
              }}>{judging ? 'Listening to each take…' : 'Pick the best'}</button>
            </div>
          )}
          {revised && draft && (
            <div className="revised">
              <p><strong>Suggested prompt.</strong> {revised.why}</p>
              <p className="dim" style={{ color: 'var(--text-dim)', fontSize: 12 }}>{revised.prompt}</p>
              <button className="btn small" onClick={() => { setDraft({ ...draft, prompt: revised.prompt }); setRevised(null); window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }) }}>Use this prompt</button>
              <span className="meta" style={{ marginLeft: 8, color: 'var(--text-dim)', fontSize: 13 }}>Nothing is spent until you press Generate.</span>
            </div>
          )}
          <div className="takes">
            {fresh.map((a) => <TakeRow key={a.id} asset={a} verdict={verdicts.find((v) => v.id === a.id)} best={verdicts[0]?.id === a.id} onChange={(n) => setResults((rs) => (n ? rs.map((r) => (r.id === n.id ? n : r)) : rs.filter((r) => r.id !== a.id)))} />)}
          </div>
        </section>
      )}
    </main>
  )
}
