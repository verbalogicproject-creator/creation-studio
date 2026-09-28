// Console hardware: meter, knob, fader, waveform. Only the meters and waveforms move by
// themselves, and only in response to real audio.
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { api } from '../api'

/** LED ladder. `read` is polled every frame; the top segment is tally red. */
export function Meter({ read, segments = 14, horizontal = false }: { read: () => number; segments?: number; horizontal?: boolean }) {
  const [lit, setLit] = useState(0)
  useEffect(() => {
    let raf = 0
    let smooth = 0
    const tick = () => {
      const v = read()
      smooth = v > smooth ? v : smooth * 0.9 + v * 0.1
      setLit(Math.round(smooth * segments))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [read, segments])
  return (
    <div className={`meter${horizontal ? ' horizontal' : ''}`} aria-hidden="true">
      {Array.from({ length: segments }, (_, i) => (
        <i key={i} className={`${i < lit ? 'on' : ''}${i >= segments - 2 ? ' hot' : ''}`} />
      ))}
    </div>
  )
}

/** Rotary knob: drag up/down (or use arrow keys). 270° sweep like a real pot. */
export function Knob({ name, value, min, max, step = 0.01, format, onChange }: { name: string; value: number; min: number; max: number; step?: number; format?: (v: number) => string; onChange: (v: number) => void }) {
  const drag = useRef<{ y: number; v: number } | null>(null)
  const f = (value - min) / (max - min)
  const angle = -135 + f * 270
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step))
  const down = (e: PointerEvent) => {
    ;(e.target as Element).setPointerCapture(e.pointerId)
    drag.current = { y: e.clientY, v: value }
  }
  const move = (e: PointerEvent) => {
    if (!drag.current) return
    onChange(clamp(drag.current.v + ((drag.current.y - e.clientY) / 160) * (max - min)))
  }
  return (
    <div className="knob">
      <svg viewBox="0 0 56 56" role="slider" tabIndex={0} aria-label={name} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
        onPointerDown={down} onPointerMove={move} onPointerUp={() => (drag.current = null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(clamp(value + step * 5))
          if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(clamp(value - step * 5))
        }}>
        {Array.from({ length: 11 }, (_, i) => {
          const a = ((-135 + i * 27) * Math.PI) / 180
          return <line key={i} x1={28 + Math.sin(a) * 24} y1={28 - Math.cos(a) * 24} x2={28 + Math.sin(a) * 27} y2={28 - Math.cos(a) * 27} stroke="#8e979d" strokeWidth="1.2" />
        })}
        <circle cx="28" cy="28" r="19" fill="#1d252b" />
        <circle cx="28" cy="28" r="16" fill="url(#k)" stroke="#6d767c" />
        <defs>
          <radialGradient id="k" cx="40%" cy="35%">
            <stop offset="0" stopColor="#e6eaec" />
            <stop offset="0.6" stopColor="#c5cbcf" />
            <stop offset="1" stopColor="#8d969c" />
          </radialGradient>
        </defs>
        <line x1="28" y1="28" x2={28 + Math.sin((angle * Math.PI) / 180) * 14} y2={28 - Math.cos((angle * Math.PI) / 180) * 14} stroke="#1f2a33" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span className="val">{format ? format(value) : value.toFixed(2)}</span>
      <span className="name">{name}</span>
    </div>
  )
}

/** Vertical fader. `value` 0..max; the cap colour identifies the channel. */
export function Fader({ value, max = 2, cap, label, onChange }: { value: number; max?: number; cap: string; label: string; onChange: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const set = (clientY: number) => {
    const r = ref.current!.getBoundingClientRect()
    const f = 1 - (clientY - r.top - 6) / (r.height - 12)
    onChange(Math.round(Math.min(1, Math.max(0, f)) * max * 100) / 100)
  }
  const f = value / max
  return (
    <div className="fader" ref={ref} role="slider" tabIndex={0} aria-label={`${label} weight`} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}
      onPointerDown={(e) => { ;(e.currentTarget as Element).setPointerCapture(e.pointerId); set(e.clientY) }}
      onPointerMove={(e) => e.buttons && set(e.clientY)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp') onChange(Math.min(max, Math.round((value + 0.05) * 100) / 100))
        if (e.key === 'ArrowDown') onChange(Math.max(0, Math.round((value - 0.05) * 100) / 100))
      }}>
      <div className="ticks" />
      <div className="slot" />
      <div className="cap" style={{ bottom: `calc(6px + ${f} * (100% - 12px))`, ['--cap' as string]: cap }} />
    </div>
  )
}

/** Waveform from the server's peak envelope, with playhead and optional section regions. */
export function Waveform({ id, progress, onSeek, sections, height = 54 }: { id: string; progress: number; onSeek?: (f: number) => void; sections?: string[]; height?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [peaks, setPeaks] = useState<number[] | null>(null)
  useEffect(() => {
    let live = true
    api.peaks(id).then((p) => live && setPeaks(p)).catch(() => {})
    return () => { live = false }
  }, [id])
  useEffect(() => {
    const c = canvas.current
    if (!c || !peaks) return
    const dpr = window.devicePixelRatio || 1
    const w = c.clientWidth
    c.width = w * dpr
    c.height = height * dpr
    const g = c.getContext('2d')!
    g.scale(dpr, dpr)
    g.clearRect(0, 0, w, height)
    // Section regions (Lyria's form letters), as faint bands.
    if (sections?.length) {
      sections.forEach((s, i) => {
        const x = (i / sections.length) * w
        g.fillStyle = i % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.12)'
        g.fillRect(x, 0, w / sections.length, height)
        g.fillStyle = '#8e979d'
        g.font = '10px Archivo Variable, sans-serif'
        g.fillText(s, x + 4, 11)
      })
    }
    const bar = 2
    const gap = 1
    const n = Math.floor(w / (bar + gap))
    for (let i = 0; i < n; i++) {
      const p = peaks[Math.floor((i / n) * peaks.length)] ?? 0
      const h = Math.max(1, p * (height - 14))
      g.fillStyle = i / n < progress ? '#f2b33d' : '#6f7c86'
      g.fillRect(i * (bar + gap), (height - h) / 2 + 5, bar, h)
    }
  }, [peaks, progress, height, sections])
  return (
    <canvas ref={canvas} className="wave" style={{ height }} role={onSeek ? 'slider' : undefined} aria-label="Waveform" aria-valuenow={Math.round(progress * 100)}
      onClick={(e) => onSeek?.((e.clientX - e.currentTarget.getBoundingClientRect().left) / e.currentTarget.clientWidth)} />
  )
}

export const CAPS = ['var(--cap-red)', 'var(--cap-yellow)', 'var(--cap-blue)', 'var(--cap-white)', 'var(--cap-green)']
