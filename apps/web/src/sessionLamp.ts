// What the rest of the app may know about the Synth session without loading it (the Synth page is a lazy chunk): whether
// it is playing, and how to stop it. `pages/Synth/session.ts` keeps it up to date. The dock shows it on other pages, so
// playback that outlives the Synth page (P2.1) is never invisible; the mini player quiets the session when it starts.
import { create } from 'zustand'

export const useSessionLamp = create<{ playing: boolean; stop: (() => void) | undefined }>()(() => ({ playing: false, stop: undefined }))

/** The mini player started: a second source must not play over the session. */
export const PLAYER_PLAY_EVENT = 'cs:player-play'
