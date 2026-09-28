// One take in a list: play button, tape label, facts, waveform, rating and actions.
import { useState } from 'react'
import { api, secs, type Asset } from '../api'
import { usePlayer } from './player'
import { Waveform } from './controls'

const modelShort = (m: string) => m.replace('lyria-', 'Lyria ').replace('-clip-preview', ' Clip').replace('-pro-preview', ' Pro').replace('-realtime-exp', ' RealTime')

function sectionsOf(a: Asset): string[] | undefined {
  // lyria-3.5 returns its form as "[[A0]]\n[[B1]]…"; show the letters as regions.
  const text = typeof a.lyrics === 'string' ? a.lyrics : ''
  const letters = [...text.matchAll(/\[\[([A-Z])\d+\]\]/g)].map((m) => m[1])
  return letters.length > 1 ? letters : undefined
}

export function TakeRow({ asset, onChange, onExport }: { asset: Asset; onChange?: (a: Asset | null) => void; onExport?: (a: Asset) => void }) {
  const player = usePlayer()
  const [a, setA] = useState(asset)
  const isCurrent = player.current?.id === a.id
  const progress = isCurrent && player.duration ? player.time / player.duration : 0
  const save = async (patch: Partial<Asset>) => {
    const next = await api.update(a.id, patch)
    setA(next)
    onChange?.(next)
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
        <span className="meta">
          {modelShort(a.model)}, {secs(a.duration)}
          {a.loudness != null && `, ${a.loudness.toFixed(0)} LUFS`}
          {a.project && `, ${a.project}${a.cue ? ` / ${a.cue}` : ''}`}
        </span>
      </div>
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
        <button className="btn ghost small" onClick={async () => { if (confirm(`Delete "${a.title}"? The file is removed from the library.`)) { await api.remove(a.id); onChange?.(null) } }}>Delete</button>
      </div>
    </article>
  )
}
