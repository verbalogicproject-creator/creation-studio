// RealTime Studio: a mixing console for Lyria RealTime. Each weighted prompt is a channel
// strip (tape label + fader); knobs shape density, brightness, tempo and key; the morph slider
// crossfades between two saved scenes; Record captures the live stream into the library.
import { useCallback, useEffect, useRef, useState } from 'react'
import { type Asset } from '../api'
import { CAPS, Fader, Knob, Meter } from '../components/controls'
import { TakeRow } from '../components/TakeRow'

type Channel = { text: string; weight: number }
type Scene = Channel[]

const SUGGEST = ['Felt piano', 'Warm acoustic guitar', 'Viola ensemble', 'Synth pads', 'Rhodes piano', 'Kalimba', 'Cello', 'Ambient', 'Lo-fi hip hop', 'Bossa nova', 'Chillout', 'Dreamy', 'Subdued melody', 'Sustained chords', 'Tight groove', 'Ethereal ambience']
const KEYS = [
  ['SCALE_UNSPECIFIED', 'Model decides'], ['C_MAJOR_A_MINOR', 'C major / A minor'], ['D_FLAT_MAJOR_B_FLAT_MINOR', 'D♭ / B♭m'], ['D_MAJOR_B_MINOR', 'D / Bm'],
  ['E_FLAT_MAJOR_C_MINOR', 'E♭ / Cm'], ['E_MAJOR_D_FLAT_MINOR', 'E / C♯m'], ['F_MAJOR_D_MINOR', 'F / Dm'], ['G_FLAT_MAJOR_E_FLAT_MINOR', 'G♭ / E♭m'],
  ['G_MAJOR_E_MINOR', 'G / Em'], ['A_FLAT_MAJOR_F_MINOR', 'A♭ / Fm'], ['A_MAJOR_G_FLAT_MINOR', 'A / F♯m'], ['B_FLAT_MAJOR_G_MINOR', 'B♭ / Gm'], ['B_MAJOR_A_FLAT_MINOR', 'B / G♯m'],
]

/** Plays 16-bit 48 kHz stereo PCM chunks gaplessly, with an analyser for meters. */
function usePcmPlayer() {
  const ctx = useRef<AudioContext | null>(null)
  const next = useRef(0)
  const analyser = useRef<AnalyserNode | null>(null)
  const buf = useRef<Uint8Array<ArrayBuffer> | null>(null)
  const ensure = () => {
    if (ctx.current) return ctx.current
    const c = new AudioContext({ sampleRate: 48000 })
    const an = c.createAnalyser()
    an.fftSize = 1024
    an.connect(c.destination)
    ctx.current = c
    analyser.current = an
    buf.current = new Uint8Array(new ArrayBuffer(an.fftSize))
    return c
  }
  const push = (data: ArrayBuffer) => {
    const c = ensure()
    const pcm = new Int16Array(data)
    const frames = pcm.length / 2
    if (!frames) return
    const ab = c.createBuffer(2, frames, 48000)
    const l = ab.getChannelData(0)
    const r = ab.getChannelData(1)
    for (let i = 0; i < frames; i++) {
      l[i] = pcm[i * 2] / 32768
      r[i] = pcm[i * 2 + 1] / 32768
    }
    const src = c.createBufferSource()
    src.buffer = ab
    src.connect(analyser.current!)
    // Keep ~0.4 s of buffer ahead to ride out network jitter (Google's guidance).
    const at = Math.max(next.current, c.currentTime + 0.4)
    src.start(at)
    next.current = at + ab.duration
  }
  const level = useCallback(() => {
    const an = analyser.current
    const d = buf.current
    if (!an || !d) return 0
    an.getByteTimeDomainData(d)
    let s = 0
    for (const v of d) s += ((v - 128) / 128) ** 2
    return Math.min(1, Math.sqrt(s / d.length) * 2.4)
  }, [])
  const scope = useCallback((canvas: HTMLCanvasElement | null) => {
    const an = analyser.current
    const d = buf.current
    if (!canvas || !an || !d) return
    an.getByteTimeDomainData(d)
    const g = canvas.getContext('2d')!
    const w = (canvas.width = canvas.clientWidth * devicePixelRatio)
    const h = (canvas.height = canvas.clientHeight * devicePixelRatio)
    g.strokeStyle = '#E9BD67'
    g.lineWidth = 1.5 * devicePixelRatio
    g.beginPath()
    d.forEach((v, i) => {
      const x = (i / d.length) * w
      const y = (v / 255) * h
      if (i) g.lineTo(x, y)
      else g.moveTo(x, y)
    })
    g.stroke()
  }, [])
  const reset = () => { next.current = 0 }
  const suspend = (on: boolean) => ctx.current && (on ? ctx.current.suspend() : ctx.current.resume())
  return { push, level, scope, reset, suspend, ensure }
}

export default function Studio() {
  const [channels, setChannels] = useState<Channel[]>([
    { text: 'Felt piano', weight: 1.2 }, { text: 'Warm acoustic guitar', weight: 0.8 }, { text: 'Ambient', weight: 0.6 },
  ])
  const [config, setConfig] = useState({ density: 0.35, brightness: 0.45, guidance: 4, temperature: 1.1, bpm: 72, scale: 'SCALE_UNSPECIFIED', muteBass: false, muteDrums: true, onlyBassAndDrums: false })
  const [status, setStatus] = useState<'idle' | 'connecting' | 'playing' | 'paused'>('idle')
  const [recording, setRecording] = useState(false)
  const [recStart, setRecStart] = useState(0)
  const [now, setNow] = useState(0)
  const [notice, setNotice] = useState('')
  const [takes, setTakes] = useState<Asset[]>([])
  const [scenes, setScenes] = useState<{ a: Scene | null; b: Scene | null }>({ a: null, b: null })
  const [morph, setMorph] = useState(0)
  const [newText, setNewText] = useState('')
  const ws = useRef<WebSocket | null>(null)
  const scopeRef = useRef<HTMLCanvasElement>(null)
  const pcm = usePcmPlayer()

  const send = (msg: unknown) => ws.current?.readyState === 1 && ws.current.send(JSON.stringify(msg))
  const apiConfig = (c = config) => ({
    density: c.density, brightness: c.brightness, guidance: c.guidance, temperature: c.temperature, bpm: c.bpm,
    scale: c.scale, muteBass: c.muteBass, muteDrums: c.muteDrums, onlyBassAndDrums: c.onlyBassAndDrums,
  })
  const live = channels.filter((c) => c.text.trim() && c.weight > 0)

  // Send prompt changes (debounced) while playing.
  useEffect(() => {
    if (status !== 'playing') return
    const t = setTimeout(() => send({ type: 'prompts', weightedPrompts: live }), 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channels, status])

  // Scope animation and record timer.
  useEffect(() => {
    let raf = 0
    const tick = () => {
      pcm.scope(scopeRef.current)
      setNow(Date.now())
      raf = requestAnimationFrame(tick)
    }
    if (status === 'playing') raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [status, pcm])

  useEffect(() => () => ws.current?.close(), [])

  const start = () => {
    pcm.ensure()
    pcm.reset()
    setStatus('connecting')
    setNotice('')
    const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/realtime`)
    sock.binaryType = 'arraybuffer'
    sock.onopen = () => sock.send(JSON.stringify({ type: 'start', weightedPrompts: live, config: apiConfig() }))
    sock.onmessage = (m) => {
      if (m.data instanceof ArrayBuffer) return pcm.push(m.data)
      const e = JSON.parse(m.data)
      if (e.type === 'playing') setStatus('playing')
      if (e.type === 'error') setNotice(e.message)
      if (e.type === 'filtered') setNotice(`Lyria ignored a prompt: ${e.prompt?.filteredReason ?? e.prompt?.text ?? 'filtered'}`)
      if (e.type === 'recording') setRecStart(Date.now())
      if (e.type === 'recorded') {
        setRecording(false)
        if (e.asset) setTakes((t) => [e.asset, ...t])
        if (e.error) setNotice(e.error)
      }
      if (e.type === 'closed') setStatus('idle')
    }
    sock.onclose = () => setStatus('idle')
    ws.current = sock
  }

  const stop = () => {
    send({ type: 'stop' })
    setStatus('idle')
    setRecording(false)
  }

  const pause = () => {
    const p = status === 'playing'
    send({ type: p ? 'pause' : 'play' })
    pcm.suspend(p)
    setStatus(p ? 'paused' : 'playing')
  }

  const setConf = (patch: Partial<typeof config>, reset = false) => {
    const next = { ...config, ...patch }
    setConfig(next)
    // The whole config is sent every time; tempo and key need a context reset (a hard change).
    send({ type: 'config', config: apiConfig(next), reset })
  }

  const record = () => {
    if (!recording) {
      send({ type: 'record', on: true, title: live.map((c) => c.text).slice(0, 3).join(' + ') || 'RealTime take' })
      setRecording(true)
    } else send({ type: 'record', on: false })
  }

  // Morph: interpolate every channel's weight between scene A and scene B.
  const applyMorph = (f: number) => {
    setMorph(f)
    const { a, b } = scenes
    if (!a || !b) return
    const texts = [...new Set([...a, ...b].map((c) => c.text))]
    const w = (s: Scene, t: string) => s.find((c) => c.text === t)?.weight ?? 0
    setChannels(texts.map((t) => ({ text: t, weight: Math.round((w(a, t) * (1 - f) + w(b, t) * f) * 100) / 100 })))
  }

  const recSeconds = recording && recStart ? Math.floor((now - recStart) / 1000) : 0

  return (
    <main className="studio">
      <h2 className="page-title">Studio</h2>
      <p className="lede">Play Lyria RealTime like a desk. Each channel is a musical idea; raise and lower them while it plays, then record the moment you like.</p>

      <div className="rt-bar">
        {status === 'idle' ? (
          <button className="btn" onClick={start} disabled={!live.length}>Start</button>
        ) : (
          <>
            <button className="btn" onClick={pause} disabled={status === 'connecting'}>{status === 'paused' ? 'Resume' : 'Pause'}</button>
            <button className="btn ghost" onClick={stop}>Stop</button>
          </>
        )}
        <button className={`btn${recording ? ' spend' : ' ghost'}`} onClick={record} disabled={status !== 'playing' && !recording} aria-pressed={recording}>
          <span className={`rec-lamp${recording ? ' on' : ''}`} /> {recording ? `Stop recording ${Math.floor(recSeconds / 60)}:${String(recSeconds % 60).padStart(2, '0')}` : 'Record'}
        </button>
        <span className="meta" style={{ color: 'var(--text-dim)', fontSize: 12 }}>
          {status === 'connecting' ? 'Connecting…' : status === 'playing' ? 'Live' : status === 'paused' ? 'Paused' : 'Stopped'}
        </span>
      </div>

      {notice && <p className="notice error" role="alert">{notice} Check your connection and prompts, then try again.</p>}

      {channels.length === 0 && <p className="empty">No channels yet. Add a musical idea below.</p>}
      <canvas ref={scopeRef} className="scope well" aria-hidden="true" />

      <div className="console well" role="group" aria-label="Prompt channels">
        {channels.map((c, i) => (
          <div key={i} className="channel">
            <span className="tape" style={{ ['--tilt' as string]: `${(i % 3) - 1}deg` }}>{c.text}</span>
            <div style={{ display: 'flex', gap: 8, height: 230 }}>
              <Fader value={c.weight} max={2} cap={CAPS[i % CAPS.length]} label={c.text} onChange={(v) => setChannels((cs) => cs.map((x, j) => (j === i ? { ...x, weight: v } : x)))} />
              <Meter read={() => (status === 'playing' ? pcm.level() * Math.min(1, c.weight) : 0)} segments={16} />
            </div>
            <span className="weight">{c.weight.toFixed(2)}</span>
            <button className="x" onClick={() => setChannels((cs) => cs.filter((_, j) => j !== i))} aria-label={`Remove ${c.text}`}>Remove</button>
          </div>
        ))}
        {channels.length < 6 && (
          <div className="channel" style={{ alignContent: 'start' }}>
            <input className="input" style={{ width: 96, fontSize: 12 }} placeholder="New idea" value={newText} aria-label="New channel"
              onChange={(e) => setNewText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && newText.trim()) { setChannels((cs) => [...cs, { text: newText.trim(), weight: 1 }]); setNewText('') } }} />
            <div style={{ display: 'grid', gap: 4, maxHeight: 250, overflowY: 'auto' }}>
              {SUGGEST.filter((s) => !channels.some((c) => c.text === s)).slice(0, 8).map((s) => (
                <button key={s} className="chip" style={{ minHeight: 30, fontSize: 12, padding: '0 6px' }} onClick={() => setChannels((cs) => [...cs, { text: s, weight: 1 }])}>{s}</button>
              ))}
            </div>
          </div>
        )}
      </div>

      <h3 className="engraved">Character</h3>
      <div className="knobs">
        <Knob name="Density" value={config.density} min={0} max={1} onChange={(v) => setConf({ density: v })} />
        <Knob name="Brightness" value={config.brightness} min={0} max={1} onChange={(v) => setConf({ brightness: v })} />
        <Knob name="Follow prompts" value={config.guidance} min={0} max={6} step={0.1} format={(v) => v.toFixed(1)} onChange={(v) => setConf({ guidance: v })} />
        <Knob name="Surprise" value={config.temperature} min={0} max={3} step={0.05} format={(v) => v.toFixed(2)} onChange={(v) => setConf({ temperature: v })} />
        <Knob name="Tempo" value={config.bpm} min={60} max={200} step={1} format={(v) => `${v} BPM`} onChange={(v) => setConfig((c) => ({ ...c, bpm: v }))} />
      </div>
      <div className="toggle-row" style={{ marginTop: 10 }}>
        <select className="select" style={{ width: 'auto' }} value={config.scale} onChange={(e) => setConfig((c) => ({ ...c, scale: e.target.value }))} aria-label="Key">
          {KEYS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <button className="btn small" onClick={() => setConf({}, true)} disabled={status !== 'playing'} title="Tempo and key changes restart the model's context">Apply tempo and key</button>
        <button className="chip" aria-pressed={config.muteDrums} onClick={() => setConf({ muteDrums: !config.muteDrums })}>No drums</button>
        <button className="chip" aria-pressed={config.muteBass} onClick={() => setConf({ muteBass: !config.muteBass })}>No bass</button>
        <button className="chip" aria-pressed={config.onlyBassAndDrums} onClick={() => setConf({ onlyBassAndDrums: !config.onlyBassAndDrums })}>Bass and drums only</button>
      </div>

      <h3 className="engraved">Morph between two scenes</h3>
      <div className="toggle-row">
        <button className="btn small" onClick={() => setScenes((s) => ({ ...s, a: channels }))}>Save as A{scenes.a ? ' (saved)' : ''}</button>
        <button className="btn small" onClick={() => setScenes((s) => ({ ...s, b: channels }))}>Save as B{scenes.b ? ' (saved)' : ''}</button>
      </div>
      <div className="morph">
        <span className="tape small">A</span>
        <input type="range" min={0} max={1} step={0.01} value={morph} disabled={!scenes.a || !scenes.b} onChange={(e) => applyMorph(Number(e.target.value))} aria-label="Morph from scene A to scene B" />
        <span className="tape small">B</span>
      </div>
      {(!scenes.a || !scenes.b) && <p className="meta" style={{ color: 'var(--text-dim)', fontSize: 12 }}>Set up the desk, save it as A, change it, save as B. The slider then glides between them without an abrupt jump.</p>}

      {takes.length > 0 && (
        <section>
          <h3 className="engraved">Recorded takes</h3>
          <div className="takes">{takes.map((a) => <TakeRow key={a.id} asset={a} />)}</div>
        </section>
      )}
    </main>
  )
}
