// Creation Studio shell: masthead with today's budget, the page, and the dock (mini player +
// transport). Pages switch by hash so the phone's back button works.
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { api, money, secs, type Ledger } from './api'
import { Meter } from './components/controls'
import { PlayerProvider, usePlayer } from './components/player'
import Costs from './pages/Costs'
import Create from './pages/Create'
import Library from './pages/Library'
import Projects from './pages/Projects'
import Studio from './pages/Studio'
import Voice from './pages/Voice'
import Edit from './pages/Edit'
import { useSessionLamp } from './sessionLamp'
// The Synth tab brings its own engine glue, state library and stylesheet: load it when it opens.
const Synth = lazy(() => import('./pages/Synth'))

const PAGES = {
  create: { label: 'Create', icon: <path d="M4 20 L5 15 L15 5 L19 9 L9 19 Z M13 7 L17 11" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /> },
  studio: { label: 'Studio', icon: <g stroke="currentColor" strokeWidth="1.8"><path d="M6 3v18M12 3v18M18 3v18" /><rect x="3.5" y="12" width="5" height="3" fill="currentColor" /><rect x="9.5" y="6" width="5" height="3" fill="currentColor" /><rect x="15.5" y="15" width="5" height="3" fill="currentColor" /></g> },
  voice: { label: 'Voice', icon: <g fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" /></g> },
  edit: { label: 'Edit', icon: <g fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="5" width="8" height="4" /><rect x="9" y="11" width="11" height="4" /><rect x="5" y="17" width="6" height="3" /><path d="M14 3v18" strokeDasharray="2 2" /></g> },
  synth: { label: 'Synth', icon: <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M2.5 10c2.5-7 4.5-7 7 0s4.5 7 7 0c1-2.8 2.5-3.5 4.5-1" /><path d="M4 19h16" /><circle cx="14" cy="19" r="1.7" fill="currentColor" /></g> },
  library: { label: 'Library', icon: <g fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="7" cy="12" r="4.5" /><circle cx="17" cy="12" r="4.5" /><circle cx="7" cy="12" r="1" /><circle cx="17" cy="12" r="1" /><path d="M7 16.5 H17" /></g> },
  projects: { label: 'Projects', icon: <g fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="7" width="18" height="6" transform="rotate(-4 12 10)" /><path d="M5 17 H19 M5 21 H14" /></g> },
  costs: { label: 'Costs', icon: <g fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="8.5" /><path d="M14.5 8.5 C13.5 7.5 9.5 7.5 9.5 10 C9.5 12.5 14.5 11.5 14.5 14 C14.5 16.5 10.5 16.5 9.5 15.5 M12 6 V18" /></g> },
} as const
type PageId = keyof typeof PAGES

const pageFromHash = (): PageId => {
  const h = location.hash.replace('#', '').split('?')[0] as PageId
  return h in PAGES ? h : 'create'
}

/** The Synth session keeps playing when you leave its page (P2.1): say so, with a way to stop it and a way back. */
function SessionLamp() {
  const playing = useSessionLamp((s) => s.playing)
  const stop = useSessionLamp((s) => s.stop)
  if (!playing) return null
  return (
    <div className="player" role="status">
      <button className="btn small" onClick={() => stop?.()} aria-label="Stop the synth">Stop</button>
      <span className="tape small">The synth is playing</span>
      <button className="btn small ghost" onClick={() => (location.hash = 'synth')}>Open the synth</button>
    </div>
  )
}

function Dock({ page }: { page: PageId }) {
  const player = usePlayer()
  return (
    <div className="dock">
      <SessionLamp />
      {player.current && (
        <div className="player">
          <button className="btn small" onClick={player.toggle} aria-label={player.playing ? 'Pause' : 'Play'}>{player.playing ? 'Pause' : 'Play'}</button>
          <div style={{ display: 'grid', gap: 5, minWidth: 0 }}>
            <span className="tape small">{player.current.title}</span>
            <Meter read={player.level} horizontal segments={24} />
          </div>
          <span className="time">{secs(player.time)} / {secs(player.duration)}</span>
        </div>
      )}
      <nav className="transport" aria-label="Pages" style={{ gridTemplateColumns: `repeat(${Object.keys(PAGES).length}, 1fr)` }}>
        {(Object.keys(PAGES) as PageId[]).map((id) => (
          <button key={id} aria-current={page === id ? 'page' : undefined} onClick={() => (location.hash = id)}>
            <span className="lamp" />
            <svg viewBox="0 0 24 24" aria-hidden="true">{PAGES[id].icon}</svg>
            {PAGES[id].label}
          </button>
        ))}
      </nav>
    </div>
  )
}

/** The Synth tab has its own audio engine: stop the mini player while it is open. */
function QuietPlayer({ quiet }: { quiet: boolean }) {
  const player = usePlayer()
  useEffect(() => {
    if (quiet && player.playing) player.toggle()
    // Only when the tab opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiet])
  return null
}

export default function App() {
  const [page, setPage] = useState<PageId>(pageFromHash)
  const [ledger, setLedger] = useState<Ledger | null>(null)
  const refreshLedger = () => api.cost().then(setLedger).catch(() => {})
  useEffect(() => {
    const on = () => setPage(pageFromHash())
    window.addEventListener('hashchange', on)
    refreshLedger()
    return () => window.removeEventListener('hashchange', on)
  }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [page])
  // Where the Synth tab's back key goes: the page you came from.
  const previous = useRef<PageId>('create')
  useEffect(() => () => { if (page !== 'synth') previous.current = page }, [page])

  // The Synth tab takes the whole screen: no masthead, no dock, so there is one bottom bar.
  if (page === 'synth') {
    return (
      <PlayerProvider>
        <QuietPlayer quiet />
        <Suspense fallback={<p className="empty" style={{ padding: 24 }}>Loading the synth...</p>}>
          <Synth onBack={() => { location.hash = previous.current }} />
        </Suspense>
      </PlayerProvider>
    )
  }

  return (
    <PlayerProvider>
      <div className="shell">
        <header className="masthead">
          <h1>Fractal Creation Studio</h1>
          {ledger && <span className="budget">Today <b>{money(ledger.today)}</b> of {money(ledger.dailyCap)}</span>}
        </header>
        {page === 'create' && <Create onSpent={refreshLedger} />}
        {page === 'studio' && <Studio />}
        {page === 'voice' && <Voice />}
        {page === 'edit' && <Edit />}
        {page === 'library' && <Library />}
        {page === 'projects' && <Projects />}
        {page === 'costs' && <Costs />}
      </div>
      <Dock page={page} />
    </PlayerProvider>
  )
}
