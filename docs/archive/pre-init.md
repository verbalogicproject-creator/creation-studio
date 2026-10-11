# Pre-init: read this before running `/init`

You are about to write `AGENTS.md` for **Creation Studio**, taking over from Claude. `AGENTS.md` will be your instructions and your memory in every later session, so make it a **map that points to the real documents**, not a copy of them. Keep it short (about 150–250 lines), factual, and true to the files.

## 1. Read, in this order

1. `CLAUDE.md`: the rules and the layout. Every rule in its "Rules" section binds you too.
2. `HANDOFF.md`: where the work stands now (phase table, in progress, next steps, unverified, decisions).
3. `docs/synth/plans/how-it-all-fits-2026-10-02.md`: the current, approved plan (nine phases).
4. `index.md`: vision, status and the file map for an outside reader.
5. `docs/synth/PLAN.md`: roles, file ownership, the history of decisions (long: skim; read the "What sets the studio apart" block and the yardstick table).
6. `LABS.md`: numbered findings (§1–§54). Check it before "fixing" anything surprising.
7. `architecture.mmd`: how packages, server, web, the data folder and the parents repo connect.
8. The contract: `packages/synth/src/schema/` (`song.ts`, `bay.ts`, `patch.ts`, `sound.ts`), then `commands.ts` and `validate.ts`.
9. One example of each kind, to learn the patterns:
   - an engine module: `packages/synth-dsp/dsp/eq3.dsp` (small) and `acid.dsp` (well commented);
   - the engine: `packages/synth/src/engine/{core,compile,bay,nodes}.ts`;
   - a page view: `apps/web/src/pages/Synth/parts/PlaylistView.tsx` with its pure model `playlist.ts` and gesture machine `playlistgesture.ts`;
   - a test: `packages/synth/test/vowel.test.ts`.
10. The briefs for future work: `docs/synth/parametric-eq-SOT.md` (Pro EQ), `docs/synth/acid-synth-design.md`, `docs/future/wob-synth-draft.md`.

## 2. How to read the architecture (put this near the top of `AGENTS.md`)

- **The song is the bus; the connections table is the patch bay.** One JSON song (zod schemas) is the only meeting point. Views, instruments and effects never talk to each other: each reads the song and edits it through **command envelopes** (one envelope = one undo step); the engine plays what the song says.
- **Every parameter with a spec is a port**; a cable is a row of `song.connections`, converted by the one shared converter `packages/synth/src/engine/convert.ts`. Never structural targets (tempo, loop, sample, module, routing), no self-target, no cycles.
- **The engine is deterministic** and renders **bit-identically** live and offline (`packages/synth/src/node/render.ts`, `node/export.ts`). So anything audible can be rendered to a file and measured instead of guessed.
- **The engine owns control and macro cables** (`engine/nodes.ts`); modulation is **a shape placed by blocks** on the playlist.
- **Pure logic is separated from views**: models and gesture machines are DOM-free and tested; React components only draw and dispatch.

## 3. Rules to state plainly in `AGENTS.md`

- Never spend money (paid API generations) without the user's explicit click; no route that spends answers a GET.
- **Never push to GitHub, delete user data, or change `.env`** without the user's word. Never print keys.
- Only the coordinator changes `packages/synth/src/schema/**`, `commands.ts`, `validate.ts`; if you are the coordinator, a schema change is followed by `npm run build` (stricter than typecheck).
- Heavy commands (tests, typecheck, builds, Faust compiles) as `flock /root/projects/.heavy.lock <command>`, one per call, while on the phone (3.5 GB). On the PC this relaxes: check `CLAUDE.md`'s environment section.
- Tests never pin measured numbers (CPU, exact levels); goldens change only on purpose (`UPDATE_GOLDENS=1`).
- Faust: repeated multiplication compiles to a per-sample `powf`; use `sq()`. A new module parameter needs a place in `apps/web/src/pages/Synth/layouts.ts` or the panel tests fail.
- zustand selectors return primitives or are memoised (React error 185).
- Licences stay permissive (`studio licence-audit --profile sellable` must pass); GPL code may be read, never copied.
- After work lands, **update `HANDOFF.md`** (and `LABS.md` for findings): the docs are what makes the next session aware. If they drift, awareness is lost.

## 4. How to work with this user (put this in `AGENTS.md`)

- They say what they mean and their messages often end with a question to check understanding: when they ask "explain your understanding", answer that first, then act.
- Facts over flattery: grade ideas honestly; say plainly what is missing or unverified.
- Show anything audible: render offline with the engine, copy to `/storage/emulated/0/Download/…`, and open it with `termux-open <file>` so they hear it at once.
- They test by hand; announce when it is safe to test.
- Acid is a **melody** synth (their TD-3), never a bass. The bass is the Psy Bass with their tempo-locked 1/16 method.
- A separate project, the parents repo (a birthday gift due 2026-10-23), takes priority when they call it.

## 5. Commands to list

`npm start` (server + app on http://127.0.0.1:5174), `npm run build`, `npm test`, `npm run typecheck`, `npm run studio -- <cmd>` (incl. `studio song export`), `npm run build -w packages/synth-dsp -- <id>` (a Faust module). Stop the server: `pkill -f "[t]sx src/index.ts"`. Headless Chrome checks: `~/pw/*.mjs`.

## 6. What not to put in `AGENTS.md`

Not the phase details, numbers or decisions themselves (they change: point to `HANDOFF.md` and the plan); not secrets; not long copies of `CLAUDE.md`. If something in the docs contradicts the code, say so in your first report rather than choosing silently.

## 7. Check yourself after `/init`

Answer the questions in `docs/handoff/codex/quiz.md` from the repo, citing files. If one cannot be answered from `AGENTS.md` and the files it points to, fix `AGENTS.md`.
