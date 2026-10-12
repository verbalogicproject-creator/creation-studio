# apps/web

The React 19 + Vite PWA, served by `apps/server` at http://127.0.0.1:5174 from `dist/`. The server reads `dist/` on every request, so `npm run build` is enough after a web change; no restart.

| Path | What |
|---|---|
| `src/pages/` | Create, Studio, Voice, Edit, Library, Projects, Costs; `Synth/` is the phone page of the Synth tab |
| `src/pages/Synth/session.ts` | **The one interface to the song, engine and transport.** Desk windows go through it, not `audio.ts` or `sync.ts` |
| `src/desk/` | The desk, the desktop's Synth tab (`?desk=0`/`?desk=1` force either): `registry.ts` (windows and commands), `workspace.ts`, `windows/` (one file per lane registers its bodies), `mixer/`, `routing/`, `editors/`, `panels/`, `plugin/PluginFrame.tsx`, `cables/` (cable layer and wiring mode), `performance/` (MIDI, keys, record), `history/`, `copilot/`, `glassbox/`, `findings/`, `ears/`, `tools/` |
| `src/desk/sag/` | SAG: identities, `surface.ts` (builds `public/sag-surface.json`, drift-gated by `surface.test.ts`), find, open, act, geometry, the keys gate. `window.__sag` only with `?dev=1` or the bridge on |
| `src/debug/` | The director's DAW reporters and the Journeys console (`window.__director` with `?dev=1`) |
| `public/` | Module WASM and descriptors (`wam/<id>/`), wavetables, kits, factory Sounds |
| `scripts/` | Browser runners for the coordinator: `sag-geometry.ts`, `keys-gate.ts`, `faces-check.ts` (loopback only, the "Browser checks" song); level and audition scripts |

## Rules

- zustand selectors return primitives or are memoised (React error 185 otherwise).
- Browser checks never touch the user's songs.
- `wording.test.ts` gates the visible wording.

## Tests

`npx vitest run apps/web`; `npm run build`.
