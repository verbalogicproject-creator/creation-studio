# CLAUDE.md

Guidance for Claude Code in this repository.

## What this is

**Creation Studio** is one private media studio for music (all Lyria models), voice (Gemini and OpenAI TTS), images (Nano Banana), video scoring and DAW-style editing. Everything shares one library, one cost ledger, one CLI (`studio`) and one MCP server (`creation-studio`). Its first client is the **Arrivals** story in `~/projects/parents`: that repo keeps its story files and calls the studio for all media.

## Read these for context

| File | Read it when |
|---|---|
| `HANDOFF.md` | **Where the work stands now**: phase table, next steps, what is unverified, decisions to respect. Read it right after this file |
| `index.md` | Entry point for outside reviewers: vision, status, constraints, decisions, file map, review brief |
| `README.md` | Setup, commands, CLI/MCP usage, presets |
| `architecture.mmd` (+ `.svg`/`.png`) | How packages, server, web, cloud APIs, the data folder and the parents repo connect |
| `LABS.md` | Findings: the APIs (§1–§17: model ids, safety filter, adherence, judge, RealTime, memory) and the Synth engine (§18–§69: the shared-memory engine, click-free parameters, module costs and licences, the bridge, the tempo-locked bass, the Drum Kit, the patch bay, Sounds and their levels, Acid, Pro EQ, engine-owned cables, the FM synth, live monitoring, the graph engine and the utility modules, the analysis feed and the whole-song benchmark, the FX0 effects (§70), the local models compared (§71), the Wavetable (§72), Psy FX (§73), the reverb baselines (§74)). Check before "fixing" surprising behaviour |
| `docs/reviews/how-it-works-2026-10-11.md` | **How it all works and the build order** (the DK track: the desk, full modular routing, a face for every module, worker lanes) |
| `docs/reviews/implementation-plan-2026-10-11.md` | **The phase plan** (Phases 0–6, PF and Wob tracks, open decisions), joining Astra's review and the verified docs inventory |
| `docs/workers/` | How to task headless workers (see "Headless workers" below): `prompting-headless-codex.md`, `prompting-headless-grok.md`, `prompting-headless-antigravity.md`; `clones.md` (one local clone per task); shared `rules.txt`; vendor prompting guides in `docs/prompting/` (OpenAI Codex, Google Gemini), `schemas/findings.json`, `briefs/` |
| `docs/synth/PLAN.md` (+ `docs/synth/research/`, `docs/synth/design/`) | **Current work:** the unified plan for the Synth tab, a Lyria + DAW hybrid (Faust modules in a shared-memory engine with render-ahead Workers, playlist, mixer, export, later FL Studio plugins). It has the user decisions, roles and file ownership, phases P1–P5 with tasks, the licence switch and the roadmap |

## Environment (PC: Ubuntu 26.04 x86_64, Ryzen 7 5800XT, 15 GB RAM, RTX 3060; Windows 11 for FL Studio planned)

- Repos live in `~/Desktop/codex/my_project/` (`creation-studio`, `parents`, `appfactory`, `SAG-synth`); `~/creation-studio-data` and `~/pw` are symlinks to folders there. Worker clones sit beside the main checkout (`../cs-<name>`), each with its own `npm ci`.
- Node 22 (no built-in TypeScript: everything runs through `tsx`), npm 10+, installed in `~/.local/opt/node` and linked in `~/.local/bin`; uv, pytest and ruff in `~/.local/bin`. sudo needs the user's password: system packages go in a script the user runs (`../setup-sudo.sh`).
- ffmpeg 8 (apt) with rubberband, agate, acrusher, acompressor, asendcmd, ebur128. Python helpers via uv: PyMusicLooper (`STUDIO_PYMUSICLOOPER`), Basic Pitch in a venv with onnxruntime (`STUDIO_BASIC_PITCH_VENV`); both are optional and fail with a clear message.
- Google Chrome (apt) for the user; headless checks in `~/pw` (`studio-*.mjs`, `synth-*.mjs`) use Playwright's Chromium (`~/.cache/ms-playwright`). Mermaid renders with `node ~/pw/mermaid-render.mjs architecture.mmd`. Scripts that generate (`lyria-*`, `synth-generate-once`, …) spend money: run them only with the user's word.
- NVIDIA driver 595 (open). Android SDK in `~/Android/Sdk` (platform-tools, android-36, build-tools 36.0.0, emulator; KVM works), JDK 17 and 21.
- Workers' browser checks run their clone's own server on another port (`STUDIO_PORT=519x`) with a copy of the data folder as `STUDIO_DATA`; 5174 is the coordinator's.
- Audible results go to `~/Downloads/`; the user opens them.
- **Local models** (llama.cpp in `../ai-llm`: Qwen3.5-9B for the Copilot on port 8080, the user starts it with `ai-llm/scripts/serve-qwen.sh iq4`): always on the GPU (the CUDA library path from `ai-llm/scripts/common.sh`; without it llama.cpp silently loads into RAM), and only with no workers running. The PC has no swap; a CPU load beside a worker froze it on 2026-10-12 (LABS §71).
- To stop the server: `pkill -f "[t]sx src/index.ts"` (the bracket stops pkill killing its own shell).

## Headless workers (codex, grok, agy)

Besides Sonnet subagents, three CLIs in `~/.local/bin` can take a brief and work headless. **Before tasking one, read its guide** in `docs/workers/`: models and efforts, the flags, copy-paste recipes (A read-only review, B clone implementation, C structured triage, D follow-up), the prompt template, gotchas and a run log.

| Tool | Guide | Models (2026-10-11) | Default picks |
|---|---|---|---|
| `codex exec` | `prompting-headless-codex.md` | `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6-sol`, `gpt-6-luna`, `gpt-reserve`, `gpt-5.6-terra` (no GPT-6 Terra) | Stage reviews: concise, by the coordinator, with improvements for the next stage (the user, 2026-10-11); Astra `high` only on request; implementation: 6.1 Sol `high` (design-heavy lanes) or `medium` (mechanical lanes), up to 3 at once; chores: Luna `medium`; second opinion: Terra `xhigh` |
| `grok` | `prompting-headless-grok.md` | `grok-4.7` only | **Read-only reviews** at `medium` after each merge wave (the user, 2026-10-12: "use it, integrate"; the DK4 review found 4 Major bugs). Headless implementation needs `--always-approve`, which this PC forbids, so Grok never writes code here |
| `agy` (Antigravity) | `prompting-headless-antigravity.md` | `gemini-3.8-flash-*`, `gemini-3.1-pro-*`, `claude-opus/sonnet-5-5-*`, `gpt-oss-120b-medium` (effort is in the slug) | Reviews: `gemini-3.1-pro-high`; implementation: `gemini-3.8-flash-high` |

- Write the brief to a file from the template in `prompting-headless-codex.md` §4 (all three guides share it); briefs go in `docs/workers/briefs/`, reviews in `docs/reviews/`. Pass `docs/workers/rules.txt` as the non-negotiables (grok: `--rules`).
- Writers work only in a **local clone** `../cs-<task>` (branch `codex/`, `grok/` or `agy/<task>`; recipe in `docs/workers/clones.md`), with `npm ci` done first: their sandboxes block network and git worktrees break their commits. No browsers in workers; Chrome checks are the coordinator's. Read-only runs use `-s read-only` (codex), `--sandbox read-only --permission-mode plan` (grok), `--mode plan --sandbox` (agy).
- Never `danger-full-access`, `--always-approve`/`bypassPermissions` or `--dangerously-skip-permissions` on this PC.
- Codex and grok runs use the user's subscription quota: name the model and effort to the user before a long `xhigh`/`max` run. Launch long runs in the background; check the result (codex exit + log, grok `stopReason`, agy `status` — `WAITING` means a soft-denied permission).
- After a run: read the whole output or diff, verify the claims that would change a decision, re-run the gates on the merge, and add a row to the guide's run log.

## Commands

| Command | Does |
|---|---|
| `npm start` | API + built web app on http://127.0.0.1:5174 |
| `npm run build` | Build `apps/web` to `dist/` (the running server serves the new files at once: it reads `dist/` on every request, so only server code changes need a restart; never restart the user's server while they test) |
| `npm test` | vitest (uses a throwaway `STUDIO_DATA`; never touches the real library) |
| `npm run typecheck` | tsc over all packages |
| `npm run studio -- <cmd>` | The CLI (`studio help`) |

## Layout

`packages/`: `core` (config, library, ledger, prices, ffmpeg, presets, model registry, `local.ts` the local llama.cpp provider), `synth` (the Synth tab's pure core: `schema/` (song format 2 with graph patches, patch, `sound.ts` presets, `preset.ts` module presets, `bay.ts` the patch bay, `spec.ts` module specs and ports, `address.ts` node addresses, `workspace.ts` the desk's layout, `persist.ts` the project file, journal, versions and jobs), `commands.ts` and `routing.ts` (the routing commands), `validate.ts`, `refs.ts` (the reference walker), `project.ts` (`.csp`/`.cspz`), `engine/` (`core.ts` shared-memory engine, `compile.ts` with `graph()` (patches as graphs: branches, feedback rings, keys, latency compensation), `graph.ts` the planner, `deps.ts` the routing order, `spectrum.ts` the analysis feed, `events.ts`, native units `sampler.ts` Drum Kit (with pad outputs), `samplesynth.ts`, `wavetable.ts` + `wt.ts` (the Wavetable synth and its tables) + `wtimport.ts`, `modulators.ts`, the bay runtime `bay.ts` + the shared converter `convert.ts`), `host/` (render-ahead transport with shared live monitoring and the analysis feed, ring, meters, `live.ts` the light live engine, `record.ts` the recorder, `repeat.ts` note repeat), `sing/` (transcribe, `rootOf`), `midi/` (file import, drum mapping, input messages), `shape.ts` (painted shapes reader); server parts in `src/node` (`store.ts` songs, versions and replay receipts, `jobs.ts` render jobs, `projectio.ts` project import and export, `copilot.ts` the Copilot's prompt, schema and validation)), `plugin-ui` (the plugin family: module layouts as pure data, ParamBridge v1 with its contract (audition, pattern context, actions, presets, the parameter menu), the kit (`kit/`: knobs, segments, latches, glass, spectrum, envelope graph, step lane, key strip, `ParamMenu`), AutoFace, the hand-made faces (`proeq/`, `profilter/`, `instruments/<id>/` for Psy Bass, Acid, FM, Lite Synth, Kick and the Drum Kit), the face manifest and the no-loose-ends gates), `synth-dsp` (Faust sources `dsp/*.dsp`, including the utility modules Blend, Utility, Crossover and Mix; our shared DSP libraries `dsp/*.lib` (`fm.lib`, `vowel.lib`, `modfx.lib` the modulation effects, `mfilter.lib` the multimode filter), which the build inlines where a .dsp imports them, since this Faust has no cross-file import; build with facts per module (explicit ports in `scripts/facts.ts` `PORTS`), licence scanner, audition scripts), `director` (the console director, reusable in any project: reporters' stages stitched into journeys, breaks marked, a collaborative report to paste to the AI; no dependencies, an optional React hook; the user's own design), `prompt` (spec → prompt, lint, rewrite, `generateSmart`), `analysis` (own tempo/beat/key DSP in `dsp.ts` + ffmpeg + Python helpers; essentia.js is dev-only), `labs` (judge, describe, search, video scoring, loops, RealTime), `voice` (.mjs, moved from parents), `image` (.mjs, moved from parents), `edit` (edit-list schema, ffmpeg compiler, sampler, `process.ts` the sample recipe, Freesound), `cli`, `mcp`. `apps/`: `server` (Hono: `app.ts` routes, `index.ts` listener, `origin-guard.ts`, `synth.ts` songs, `samples.ts` upload/slice/process, `sounds.ts` presets, `kits.ts` user kits, `packs.ts` sample pack folders indexed in place, `bridge.ts` the agent bridge, `local.ts` the local-model and Copilot routes, `wavetables.ts` table import and resample), `web` (React 19 + Vite PWA; the Synth tab in `src/pages/Synth/` (the phone page, and `session.ts`, the one interface to the song, engine and transport); the desk in `src/desk/` (the desktop's Synth tab; the phone keeps the page; `?desk=0`/`?desk=1` force either: `registry.ts` windows and commands, `workspace.ts`, `Desk.tsx`, `windows/` (one file per lane registers its bodies), `plugin/PluginFrame.tsx`, `cables/` the cable layer, `history/` the 3D spectrum, `copilot/`, `cables/` also holds wiring mode (`WiringMode.tsx`, `SourceShelf.tsx`, `wiring.ts`), `performance/` MIDI, computer keys and recording, `tools/Wavetables.tsx`, `wording.test.ts` the wording gate); module descriptors and WASM in `public/wam/<id>/`, shipped wavetables in `public/wavetables/` (`wt:<pack>/<name>` ids), kits in `public/kits/`, factory Sounds in `public/sounds/`). `presets/*.yaml`: cue packs.

## Rules

- **Never spend without the user's click.** The retake policy is "judge only, I decide": judging, describing and analysing never trigger a new generation. MCP `generate_music` needs `confirm`. Budget: `STUDIO_DAILY_USD`, `STUDIO_CONFIRM_USD`.
- Measured numbers (key, BPM, loudness) come from DSP, never from Gemini (it hears 16 kbps mono and guesses). Gemini judges qualities only.
- Every cloud call uses `store: false`. Keys live in the git-ignored `.env`; never print them, never send them to the browser (Freesound is proxied).
- The server is loopback-only unless `STUDIO_TOKEN` is set.
- The data folder `~/creation-studio-data` (SQLite, assets, edits, renders) is not in git. Don't delete assets that parents takes point to.
- Voice and image work for the parents repo follows its `CLAUDE.md` guardrails: family likenesses only with `store: false`, never clone a relative's voice or face, never commit `story/refs/`.
- The edit list (`packages/edit/src/schema.ts`) is the single source of truth for arrangements; add an effect there and in `effectFilter`, with a render test.
- Preset YAML: quote any title or brief containing `": "`. Run `studio lint` on new cues; no artist names.
- **The song is the bus; the connections table is the patch bay.** Views, instruments and effects never talk to each other: each reads the song and edits it through command envelopes; the engine plays what the song says. Every parameter with a spec is a port; a cable is a row of `song.connections` (source → target through a converter derived from the target's spec, `packages/synth/src/engine/convert.ts`, the one shared converter for the page and the engine). No structural targets (never tempo, loop, sample, module, routing), no self-target, no cycles (`validate.ts` enforces it). A preset is a `Sound`, applied by one command (`apply_sound`).
- **Synth work is coordinated:** the main session plans, reviews, tests and merges; workers (Sol via `codex exec` at `high`, Sonnet via `Agent`) implement in their own local clones, inside the "Files you own" of their brief (the lanes are in `docs/reviews/how-it-works-2026-10-11.md` §4). Only the coordinator changes `packages/synth/src/schema/**`, `commands.ts` and `validate.ts`. Sonnet commits after every finished step; Codex cannot commit in its sandbox, so the coordinator commits its work after reading the diff.
- **Tests never pin measured numbers** (a module's `cpu`, a golden's exact level): they change with every DSP build. Use fixtures for arithmetic and structural checks against real descriptors. Update a golden only on purpose (`UPDATE_GOLDENS=1`) and say why.
- **Module CPU (`descriptor.cpu`) is in phone-core units** (measured on the Termux phone). On the PC, measure a new module and `proeq` with `measure.ts`, write `new_pc × 4.335 / proeq_pc` (Pro EQ was 4.335 % on the phone), restore other descriptors, and log the PC numbers in LABS.md. Never leave PC numbers in descriptors beside phone ones.
- **No route that spends may answer a GET** (an `<img>` tag on any site can fire one); every `/api/*` route sits behind the Origin/Host guard. The agent bridge is off unless `STUDIO_DEV_BRIDGE=1`, and has no spend verb.
- **Faust wasm gotcha:** any repeated multiplication (`x*x`) compiles to a JS `powf` call per sample; use the `sq()` helper. The DSP build fails on JS math imports not on its allow-list.
- **zustand selectors return primitives or are memoised**: a selector that builds a new object re-renders without end (React error 185).
- **A new module parameter needs a place in its panel:** when a descriptor gains a parameter, add it to the module's layout map (`packages/plugin-ui/src/layouts/`, re-exported by `apps/web/src/pages/Synth/layouts.ts`) or mark it hidden; otherwise it lands on a "More" plate and the panel tests fail.
- **Sample packs are indexed in place, never copied or committed:** a pack sample enters the library only when it is used; pack files never go into git (their licence is the pack's, usually unknown).
- **Licences:** shipped code stays permissive. GPL code goes only into `packages/*-gpl/` packs or separate helper processes, and every module and asset records its licence.
- **A module parameter name is also its plugin parameter ID** (the plugin family, PF track): hosts use it for automation. Once a plugin ships, never rename a parameter; change it through descriptor versioning.
- **Emergent insights and third knowledge:** when building reveals an unplanned connection, optimisation or feature, or when two components together make a new third feature that belongs to neither, log it in `docs/future/future-upgrades-emergent-insights.md` (where it came from, what it gives, why it is cheap now). Log only what really emerged; never force it.
- **Browser checks never touch the user's songs:** headless scripts open the "Browser checks" song (`node ~/pw/check-song.mjs` makes it once; its id is in `~/pw/.check-song`). A page opened with empty storage makes a new song in the user's library.
- **Full test runs are the coordinator's:** workers run focused tests, typecheck and build in their clone (their sandboxes deny `ffprobe`), never inside `flock`; the coordinator runs the whole suite on the merge with `flock -w 900 /tmp/claude-1000/cs-heavy.lock`, and kills a worker's leftover test processes after its run.
- The user runs GitHub pushes.
