// One take in a list: play button, tape label, facts, waveform, rating and actions.
import { useRef, useState } from 'react'
import { api, secs, type Asset, type Description, type Match, type Verdict } from '../api'
import { usePlayer } from './player'
import { Waveform } from './controls'

const modelShort = (m: string) => m.replace('lyria-', 'Lyria ').replace('-clip-preview', ' Clip').replace('-pro-preview', ' Pro').replace('-realtime-exp', ' RealTime')

function sectionsOf(a: Asset): string[] | undefined {
  // lyria-3.5 returns its form as "[[A0]]\n[[B1]]…"; show the letters as regions.
  const text = typeof a.lyrics === 'string' ? a.lyrics : ''
  const letters = [...text.matchAll(/\[\[([A-Z])\d+\]\]/g)].map((m) => m[1])
  return letters.length > 1 ? letters : undefined
}

/** Measured facts (DSP) against what the prompt asked, from the stored scorecard. */
function Measured({ a }: { a: Asset }) {
  const card = a.meta?.scorecard as { tempo: Match | null; key: Match | null; issues: string[] } | undefined
  if (!a.bpm && !a.key) return null
  const mark = (m: Match | null) => (!m ? '' : m.verdict === 'match' ? ' ✓' : m.verdict === 'close' ? ' ≈' : ' ✗')
  return (
    <p className="measured" title={[card?.tempo?.note, card?.key?.note, ...(card?.issues ?? [])].filter(Boolean).join('\n')}>
      <span className={`m-${card?.key?.verdict ?? 'none'}`}>{a.key}{mark(card?.key ?? null)}</span>
      <span className={`m-${card?.tempo?.verdict ?? 'none'}`}>{a.bpm} BPM{mark(card?.tempo ?? null)}</span>
      {card?.issues.map((i) => <span key={i} className="m-off">{i}</span>)}
    </p>
  )
}

export function TakeRow({ asset, onChange, onExport, onMoreLike, verdict, best }: { asset: Asset; onChange?: (a: Asset | null) => void; onExport?: (a: Asset) => void; onMoreLike?: (a: Asset) => void; verdict?: Verdict; best?: boolean }) {
  const [desc, setDesc] = useState<Description | null>(null)
  const [loopInfo, setLoopInfo] = useState<Awaited<ReturnType<typeof api.smartLoop>> | null>(null)
  const [midiInfo, setMidiInfo] = useState<Awaited<ReturnType<typeof api.midi>> | null>(null)
  const [task, setTask] = useState('')
  const [loopAudio] = useState(() => (typeof Audio === 'undefined' ? null : new Audio()))
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const deleteBusy = useRef(false)
  const player = usePlayer()
  const [a, setA] = useState(asset)
  const isCurrent = player.current?.id === a.id
  const progress = isCurrent && player.duration ? player.time / player.duration : 0
  const save = async (patch: Partial<Asset>) => {
    const next = await api.update(a.id, patch)
    setA(next)
    onChange?.(next)
  }
  const remove = async () => {
    if (deleteBusy.current || !confirm(`Delete "${a.title}"? The file is removed from the library.`)) return
    deleteBusy.current = true
    setDeleting(true)
    setDeleteError('')
    try {
      await api.remove(a.id)
      onChange?.(null)
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : String(e))
    } finally {
      deleteBusy.current = false
      setDeleting(false)
    }
  }
  return (
    <article className="take">
      <button className="play" aria-pressed={isCurrent && player.playing} aria-label={isCurrent && player.playing ? `Pause ${a.title}` : `Play ${a.title}`} onClick={() => player.play(a)}>
        {isCurrent && player.playing ? (
          <svg width="18" height="18" viewBox="0 0 18 18"><rect x="3" y="2" width="4" height="14" fill="currentColor" /><rect x="11" y="2" width="4" height="14" fill="currentColor" /></svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 18 18"><path d="M4 2 L16 9 L4 16 Z" fill="currentColor" /></svg>
        )}
      </button>
      <div className="head">
        <span className="tape small" title={a.title}>{a.title}</span>
        {verdict && <span className="score" style={{ color: best ? 'var(--amber)' : 'var(--text-dim)' }}>{verdict.score.toFixed(1)}/10{best ? ', best fit' : ''}</span>}
        <span className="meta">
          {modelShort(a.model)}, {secs(a.duration)}
          {a.loudness != null && `, ${a.loudness.toFixed(0)} LUFS`}
          {a.project && `, ${a.project}${a.cue ? ` / ${a.cue}` : ''}`}
        </span>
      </div>
      <Measured a={a} />
      <div className="wave">
        <Waveform id={a.id} progress={progress} sections={sectionsOf(a)} onSeek={(f) => (isCurrent ? player.seek(f) : player.play(a))} />
      </div>
      <div className="actions">
        <span className="stars" aria-label={`Rating ${a.rating} of 5`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className={n <= a.rating ? 'on' : ''} aria-label={`Rate ${n}`} onClick={() => save({ rating: n === a.rating ? 0 : n })}>★</button>
          ))}
        </span>
        <button className="btn ghost small" aria-pressed={a.favorite} onClick={() => save({ favorite: !a.favorite })}>{a.favorite ? 'Kept' : 'Keep'}</button>
        {onExport && <button className="btn ghost small" onClick={() => onExport(a)}>Export</button>}
        <button className="btn ghost small" disabled={busy} onClick={async () => { setBusy(true); try { setDesc(desc ? null : await api.describe(a.id)) } finally { setBusy(false) } }}>{busy ? 'Listening…' : desc ? 'Hide description' : 'Describe'}</button>
        {onMoreLike && <button className="btn ghost small" onClick={() => onMoreLike(a)}>More like this</button>}
        <button className="btn ghost small" disabled={!!task} onClick={async () => { setTask('Finding where the music repeats… (1–2 min)'); try { setLoopInfo(await api.smartLoop(a.id)) } catch (e) { alert((e as Error).message) } finally { setTask('') } }}>Find loop</button>
        <button className="btn ghost small" disabled={!!task} onClick={async () => { setTask('Transcribing to MIDI…'); try { setMidiInfo(await api.midi(a.id)) } catch (e) { alert((e as Error).message) } finally { setTask('') } }}>MIDI</button>
        <button className="btn ghost small" disabled={deleting} onClick={remove}>{deleting ? 'Deleting…' : 'Delete'}</button>
      </div>
      {deleteError && <p className="notice error" role="alert">{deleteError}</p>}
      {task && <p className="lab-note dim">{task}</p>}
      {loopInfo && (
        <div className="lab-note">
          <p>{loopInfo.method === 'section' && loopInfo.chosen
            ? `Loop found where the music repeats: ${loopInfo.chosen.start.toFixed(1)}–${loopInfo.chosen.end.toFixed(1)} s (${loopInfo.seconds} s), similarity ${loopInfo.chosen.score}.`
            : 'No clean repeat found; this loop crossfades the end into the start.'}</p>
          <div className="toggle-row">
            <button className="btn small" onClick={() => { if (!loopAudio) return; if (!loopAudio.paused) { loopAudio.pause(); return } player.current && player.toggle(); loopAudio.src = loopInfo.url; loopAudio.loop = true; loopAudio.play() }}>Play loop</button>
            <button className="btn ghost small" onClick={async () => {
              const to = prompt('Export the loop into which folder?', '~/projects/parents/story/music/scene-01')
              if (!to) return
              const r = await api.exportFile(a.id, { file: loopInfo.file, to, profile: 'bed' })
              alert(`Exported: ${r.file} (${r.duration.toFixed(1)} s, ${r.lufs} LUFS)`)
            }}>Export loop</button>
          </div>
        </div>
      )}
      {midiInfo && (
        <div className="lab-note">
          <p>{midiInfo.notes} notes transcribed. Key from the notes: {midiInfo.midiKey}{midiInfo.dspKey && ` (measured: ${midiInfo.dspKey}${midiInfo.agree ? ', they agree' : ', they differ'})`}.</p>
          <a className="btn ghost small" href={midiInfo.url} download>Download MIDI</a>
        </div>
      )}
      {verdict && (
        <div className="lab-note">
          <p>{verdict.fitsBrief}</p>
          {(verdict.tempo || verdict.key) && <p className="dim">Measured: {[verdict.tempo?.note, verdict.key?.note].filter(Boolean).join('; ')}</p>}
          {verdict.defects.length > 0 && <p className="dim">Heard: {verdict.defects.join('; ')}</p>}
        </div>
      )}
      {desc && (
        <div className="lab-note">
          <p>{desc.summary}</p>
          <p className="dim">What Gemini hears: {desc.genre}, about {desc.bpm} BPM, {desc.key}; {desc.instruments.join(', ')}.</p>
          <p className="dim">What was asked: {a.prompt.slice(0, 220)}{a.prompt.length > 220 ? '…' : ''}</p>
        </div>
      )}
    </article>
  )
}
