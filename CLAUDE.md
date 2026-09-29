# CLAUDE.md

Guidance for Claude Code in this repository.

## What this is

**Creation Studio** is one private media studio for music (all Lyria models), voice (Gemini and OpenAI TTS), images (Nano Banana), video scoring and DAW-style editing. Everything shares one library, one cost ledger, one CLI (`studio`) and one MCP server (`creation-studio`). Its first client is the **Arrivals** story in `~/projects/parents`: that repo keeps its story files and calls the studio for all media.

## Read these for context

| File | Read it when |
|---|---|
| `index.md` | Entry point for outside reviewers: vision, status, constraints, decisions, file map, review brief |
| `README.md` | Setup, commands, CLI/MCP usage, presets |
| `architecture.mmd` (+ `.svg`/`.png`) | How packages, server, web, cloud APIs, the data folder and the parents repo connect |
| `LABS.md` | Findings about the APIs (model ids, safety filter, adherence, judge, RealTime, memory). Check before "fixing" surprising behaviour |
| `docs/synth/PLAN.md` (+ `docs/synth/research/`) | **Current work:** the approved plan for the modular Synth tab (Faust modules in a shared-memory engine with render-ahead Workers, playlist, mixer, export), milestones M0–M11, user decisions, and the research behind them |

## Environment (Termux proot Ubuntu, arm64, 3.5 GB RAM)

- Node 22 without built-in TypeScript: everything runs through `tsx`. npm must be 10+ (npm 9.2 had a cache race).
- **Memory is the ceiling.** Run one studio process (the API serves the built web app). Screenshots at 1×. Never run several servers plus headless Chrome at once; Termux was killed for it.
- ffmpeg 8 with rubberband, agate, acrusher, acompressor, asendcmd, ebur128. Python helpers via uv: PyMusicLooper (`STUDIO_PYMUSICLOOPER`), Basic Pitch in a venv with onnxruntime (`STUDIO_BASIC_PITCH_VENV`); both are optional and fail with a clear message.
- Headless Chrome tests live in `~/pw` (`studio-*.mjs`), Mermaid renders with `node ~/pw/mermaid-render.mjs architecture.mmd`.
- To stop the server: `pkill -f "[t]sx src/index.ts"` (the bracket stops pkill killing its own shell).

## Commands

| Command | Does |
|---|---|
| `npm start` | API + built web app on http://127.0.0.1:5174 |
| `npm run build` | Build `apps/web` to `dist/` (restart the server to serve it) |
| `npm test` | vitest (uses a throwaway `STUDIO_DATA`; never touches the real library) |
| `npm run typecheck` | tsc over all packages |
| `npm run studio -- <cmd>` | The CLI (`studio help`) |

## Layout

`packages/`: `core` (config, library, ledger, ffmpeg, presets, model registry), `prompt` (spec → prompt, lint, rewrite, `generateSmart`), `analysis` (essentia.js + ffmpeg + Python helpers), `labs` (judge, describe, search, video scoring, loops, RealTime), `voice` (.mjs, moved from parents), `image` (.mjs, moved from parents), `edit` (edit-list schema, ffmpeg compiler, sampler, Freesound), `cli`, `mcp`. `apps/`: `server` (Hono), `web` (React 19 + Vite PWA). `presets/*.yaml`: cue packs.

## Rules

- **Never spend without the user's click.** The retake policy is "judge only, I decide": judging, describing and analysing never trigger a new generation. MCP `generate_music` needs `confirm`. Budget: `STUDIO_DAILY_USD`, `STUDIO_CONFIRM_USD`.
- Measured numbers (key, BPM, loudness) come from DSP, never from Gemini (it hears 16 kbps mono and guesses). Gemini judges qualities only.
- Every cloud call uses `store: false`. Keys live in the git-ignored `.env`; never print them, never send them to the browser (Freesound is proxied).
- The server is loopback-only unless `STUDIO_TOKEN` is set.
- The data folder `~/creation-studio-data` (SQLite, assets, edits, renders) is not in git. Don't delete assets that parents takes point to.
- Voice and image work for the parents repo follows its `CLAUDE.md` guardrails: family likenesses only with `store: false`, never clone a relative's voice or face, never commit `story/refs/`.
- The edit list (`packages/edit/src/schema.ts`) is the single source of truth for arrangements; add an effect there and in `effectFilter`, with a render test.
- Preset YAML: quote any title or brief containing `": "`. Run `studio lint` on new cues; no artist names.
- The user runs GitHub pushes.
