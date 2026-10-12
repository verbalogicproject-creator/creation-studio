// One shared player for the whole app, with an analyser so meters show the real signal.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, type Asset } from '../api'
import { PLAYER_PLAY_EVENT } from '../sessionLamp'

type PlayerState = {
  current: Asset | null
  playing: boolean
  time: number
  duration: number
  play: (a: Asset) => void
  /** Switch to another take at the same position (A/B comparison). */
  switchTo: (a: Asset) => void
  toggle: () => void
  seek: (fraction: number) => void
  level: () => number
  loop: boolean
  setLoop: (v: boolean) => void
}

const Ctx = createContext<PlayerState | null>(null)
export const usePlayer = () => useContext(Ctx)!

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement | null>(null)
  const analyser = useRef<AnalyserNode | null>(null)
  const data = useRef<Uint8Array<ArrayBuffer> | null>(null)
  const [current, setCurrent] = useState<Asset | null>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [loop, setLoop] = useState(false)

  useEffect(() => {
    const a = new Audio()
    a.preload = 'auto'
    a.onplay = () => { setPlaying(true); window.dispatchEvent(new Event(PLAYER_PLAY_EVENT)) }
    a.onpause = () => setPlaying(false)
    a.onended = () => setPlaying(false)
    a.ontimeupdate = () => setTime(a.currentTime)
    a.onloadedmetadata = () => setDuration(a.duration)
    audio.current = a
    return () => a.pause()
  }, [])

  useEffect(() => {
    if (audio.current) audio.current.loop = loop
  }, [loop])

  // The analyser is created on first play (browsers require a user gesture for audio contexts).
  const ensureAnalyser = () => {
    if (analyser.current || !audio.current) return
    const ctx = new AudioContext()
    const src = ctx.createMediaElementSource(audio.current)
    const an = ctx.createAnalyser()
    an.fftSize = 512
    src.connect(an)
    an.connect(ctx.destination)
    analyser.current = an
    data.current = new Uint8Array(new ArrayBuffer(an.fftSize))
  }

  const play = useCallback((asset: Asset) => {
    const a = audio.current!
    ensureAnalyser()
    if (current?.id === asset.id) {
      if (a.paused) a.play().catch(() => {})
      else a.pause()
      return
    }
    setCurrent(asset)
    a.src = api.audioUrl(asset.id)
    a.play().catch(() => {})
  }, [current])

  const switchTo = useCallback((asset: Asset) => {
    const a = audio.current!
    ensureAnalyser()
    const f = a.duration ? a.currentTime / a.duration : 0
    setCurrent(asset)
    a.src = api.audioUrl(asset.id)
    a.onloadedmetadata = () => {
      setDuration(a.duration)
      a.currentTime = f * a.duration
      a.onloadedmetadata = () => setDuration(a.duration)
    }
    a.play().catch(() => {})
  }, [])

  const toggle = useCallback(() => {
    const a = audio.current!
    if (!a.src) return
    if (a.paused) a.play().catch(() => {})
    else a.pause()
  }, [])

  const seek = useCallback((f: number) => {
    const a = audio.current!
    if (a.duration) a.currentTime = Math.max(0, Math.min(1, f)) * a.duration
  }, [])

  /** RMS level 0..1 of what is playing right now. */
  const level = useCallback(() => {
    const an = analyser.current
    const d = data.current
    if (!an || !d || audio.current?.paused) return 0
    an.getByteTimeDomainData(d)
    let sum = 0
    for (const v of d) sum += ((v - 128) / 128) ** 2
    return Math.min(1, Math.sqrt(sum / d.length) * 2.6)
  }, [])

  return <Ctx.Provider value={{ current, playing, time, duration, play, switchTo, toggle, seek, level, loop, setLoop }}>{children}</Ctx.Provider>
}
