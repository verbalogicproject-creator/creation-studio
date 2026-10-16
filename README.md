# Creation Studio

A private media studio: make music with every Lyria model, narrate with Gemini and OpenAI voices, generate images, score videos, arrange it all on a DAW-style timeline, and build tracks in the **Synth** tab, a psytrance-first modular synth and DAW. One library, one cost ledger, a CLI and an MCP server, so the same studio works from the browser, the shell, Claude Code and Codex.

Built for **Arrivals**, an illustrated story ([`~/projects/parents`](../parents)), and general enough for anything else.

## What it does

| Area | Features |
|---|---|
| **Create** | Brief → prompt variants → lint (free) → cost estimate → generate → A/B. Blocked prompts are rewritten and retried; a fallback model takes over. |
| **Judge** | Every take is measured (key, BPM, loudness, true peak, tail) and compared with what the prompt asked. Gemini adds a qualitative scorecard and a revised prompt. It never spends again on its own: you decide. |
| **Studio** | Lyria RealTime console: steer a live stream, record it, render long beds. |
| **Voice** | Scene narration with designed Gemini voices and OpenAI voices: takes, tuning, lock, build app audio. Every take is kept so nothing is paid twice. |
| **Images** | Job files with labelled references, `store: false`, candidates with provenance. |
| **Edit** | Tracks and clips (trim, split, move, fade, gain), time-stretch and pitch (Rubber Band), effects (trance-gate, gate, filter sweep, delay, compressor, bitcrush, reverb), undo/redo, cached renders, a 16-pad sampler with a step sequencer, Freesound SFX with automatic credits. |
| **Library** | Search by sound (cross-modal embeddings), describe, "more like this", smart loops (repeated section, beat-snapped), audio → MIDI. |
| **Synth** | A modular DAW on a shared-memory WASM engine with render-ahead playback. Instruments: Kick, Psy Bass (envelope locked to one 1/16), Acid, the Lite Synth, the FM synth (three operators, OPL waves, routing knobs), the **Wavetable** synth (two table oscillators with seven warps, 41 built-in tables plus 46 free AKWF tables, your own Serum/Vital tables by import, or any take turned into a table), **Psy FX** (risers, downlifters, zaps, impacts and textures from note-length sweeps), the Drum Kit (with per-pad outputs), **Perc** (synthesized hats, shakers, rides, claps, snares and toms with choke groups) and the Sample Synth, with 188 factory Sounds (bells, pads, plucks, lasers, psychedelic movement, 41 for the Wavetable, 40 for Psy FX, 30 for FM, 16 for Perc). Psy FX has a step sequencer (16 to 64 steps, swing, five lanes) as a modulation source. Effects: EQ3, Pro EQ (hold Alt on a band to listen to it alone; input and output spectra), Pro Filter (Ladder, Comb, Formant and Phaser types, 6 dB slope, Stereo/Mid/Side), the **Pro Compressor** (lookahead, auto release, keyed sidechain with a listen switch, a transfer curve and reduction history), **Drive** (Soft, Tube, Tape, Hard, Fold and Bit characters, with an Eco/HQ quality switch: HQ oversamples 4x for clean highs, Eco costs a third), delay, a compressor with a sidechain key, limiter, reverbs, Vowel, Phaser, Flanger, Chorus and Shifter; every module has factory presets, and your own presets save beside them. Routing parts: Blend, Utility, Crossover, Mix. **Full modular routing:** any effect in any slot of any track, bus or the master, with parallel branches, feedback, sends between buses, sidechain keys from any track or bus, and latency compensation on every path (sends, groups, keys). Modulators (LFO, random, envelope follower) live in any patch and can be cabled into each other. **Freeze** renders a heavy track to audio and plays that instead (a frozen Psy FX track costs about 1 % of what it did). Audio takes can **stretch** to the tempo while keeping their pitch. Armed tracks are heard through the whole song (their effects, sends and master) at about 10 to 20 ms in the shared monitor (the PC floor is 10 ms and rises by itself after a dropout; the phone keeps 20 ms; LABS §126). Playback keeps going when you leave the page. Views: Rack, Playlist, Mixer, FX, piano roll, drum roll, Patch, Macros; the patch bay (any source to any parameter, with wiring mode), painted shapes, the Forge (a Lyria take → a playable note), Sing (voice → notes), sample packs indexed in place. Songs are command envelopes with undo, a crash-safe edit journal and named versions. Export runs as a cancellable job (WAV, MP3, stems, MIDI). Projects save as `.csp` (JSON) or `.cspz` (with media). |
| **The desk** (the Synth tab on a desktop; `?desk=0` brings back the page) | 32 window types (Sing stays hidden), floating, with snap, tile, layouts and Detach (a window in its own browser window): Playlist, Piano roll, Step sequencer, Channel rack, Mixer, Routing, a plugin face for every module (hand-made faces for Pro EQ, Pro Filter and the instruments, including Wavetable, FM and Psy FX), Modulators, Macros, Shape, Cables, Sounds, Samples and kits, Magic, Forge, the Lyria designer, Export, History (the mix's spectrum over time in 3D), the Copilot, Glassbox, Findings, Journeys, Ears, MIDI and keys, Sing, Project and Dev. Cables are drawn across the desk; right-click any knob to modulate it, connect it to a macro, automate it, record a ride as automation, or learn a MIDI controller. **Wiring mode** (W) lights every port so you patch any source to any knob in two clicks or by keyboard. **Play and record:** a MIDI keyboard or the computer keys (K; piano layout from A), the Record key (R) with count-in and metronome, note repeat and tap tempo. A browser, a status bar with lamps and a real CPU readout (measured load, last-ten-seconds peak, ring depth and dropouts, apart from the module budget), menus and a command palette (Ctrl+Shift+P). **Arrange:** a time range (drag the ruler or click a section; it is also the loop) with six verbs in the playlist and the piano roll: duplicate (Ctrl+B), clear, clear one track, slice at the edges, insert time and delete time, each one undo step and also a command for the Copilot (a note that crosses a cut ends at the cut, as in FL); audio onto the playlist (drop a library sample or a pack file: its tempo is measured by DSP, it is stretched to the song tempo with pitch kept and placed on its own audio track; **Bake to tempo** makes a clean copy); **hum into the roll** (Record source Voice: one bar of count-in, then the click mutes, and the notes land in the selected clip as one undo step); File, New from template (Psy, Empty, Psy starter, From this song) with your own templates; refusals are counted in the Journeys window; playlist sections (add, rename, resize), a draggable End marker for the song's length, lane mute and reorder, pattern search, a snap grid that follows the zoom, and drum patterns loaded from a pack's MIDI files. **Mix:** a live gain-reduction reading for a keyed compressor (on the duck row and the desk's insert rows), a kick and bass fit lamp on the bass strip, a modulation recorder (arm a macro or control, ride it, one envelope per control on stop), and a fixed -1 dBFS output guard after the master strip whenever the master has an active limiter (a later EQ boost can no longer push the output over). |
| **Copilot** | Plain words become a reviewed list of routing edits: "put Pro Filter on the bass and sidechain it from the kick". The prompt is grounded in a graph of the DAW's declared facts, each edit cites them, and a request that names nothing real gets a question instead of a guess. The model is local Qwen3.5-9B (free, offline) or, by your click, Claude Haiku 5.5 (paid, about $0.001 an ask; see Providers below). You apply the result in one undo step. |
| **Listening** | `studio listen`, `listen diff` and `song listen` measure takes and song regions; `studio identify` finds exact copies, re-encodes and an excerpt's source and offset in the local fingerprint index; the **Ears** window (a tuner, momentary and short-term loudness, tempo follow) and MCP `listen_live` read the engine or the microphone live. All free and local. Ears' Identify key is not wired to the fingerprint index yet (the route answers 503, "unavailable"); the tuner, loudness and tempo work. |
| **Costs** | Ledger per call, daily budget, confirm threshold. |

## Setup

Requirements: Node 22, npm 10+, ffmpeg (with rubberband), a Gemini API key; optionally an OpenAI key, a Freesound key and the Python helpers.

```sh
npm i -g npm@10
npm install
cp .env.example .env    # then fill in your keys
npm run build
npm start               # http://127.0.0.1:5174
```

Optional Python helpers (about 400 MB):

```sh
uv tool install --python 3.12 pymusiclooper        # smart loop points
uv venv ~/.venvs/basic-pitch --python 3.12 && \
  uv pip install -p ~/.venvs/basic-pitch --no-deps basic-pitch && \
  uv pip install -p ~/.venvs/basic-pitch onnxruntime librosa mir_eval pretty_midi resampy scipy
```

### Settings (`.env`)

| Variable | Default | Meaning |
|---|---|---|
| `GEMINI_API_KEY` | – | Lyria, TTS, judge, embeddings, images |
| `OPENAI_API_KEY` | – | OpenAI voices |
| `ANTHROPIC_API_KEY` | – | Claude Haiku 5.5 for the Copilot's paid option (optional; the local model needs no key) |
| `FREESOUND_API_KEY` (or `STUDIO_FREESOUND_KEY`) | – | Sound-effect search (free key at freesound.org) |
| `STUDIO_DATA` | `~/creation-studio-data` | Library, assets, edits, renders |
| `STUDIO_PORT` / `STUDIO_HOST` | `5174` / `127.0.0.1` | Server address |
| `STUDIO_TOKEN` | – | Required to listen beyond loopback |
| `STUDIO_DAILY_USD` / `STUDIO_CONFIRM_USD` | `3` / `0.5` | Budget and "ask first" threshold |
| `STUDIO_VOICE_ROOT` / `STUDIO_IMAGE_ROOT` | `~/projects/parents` | Default story project |
| `STUDIO_PYMUSICLOOPER` / `STUDIO_BASIC_PITCH_VENV` | – | Python helper locations |
| `STUDIO_DEV_BRIDGE` | – | `1` turns on the agent bridge (`/api/dev/bridge`, no spend verbs; the page must also switch on "Allow agent control") |
| `STUDIO_PACK_ROOTS` | home and `/storage/emulated/0` | Colon-separated folders a sample pack may be registered from (replaces the defaults). Packs are indexed in place; a sample is copied into the library only when used |
| `STUDIO_ALLOWED_ORIGINS` | – | Extra origins the API accepts (a dev server that rewrites Host); empty by default |
| `STUDIO_KITS_DIR` / `STUDIO_SOUNDS_DIR` | `apps/web/public/{kits,sounds}` | Built-in drum kits and factory Sounds |
| `STUDIO_WAM_DIR` | `apps/web/public/wam` | Module descriptors and WASM |

## CLI

```sh
npm run studio -- help
studio presets                          # cue packs
studio presets-of <module>              # factory and user module presets; free, apply_preset
studio sounds [module]                  # factory and user instrument Sounds; free, apply_sound
studio lint "<prompt>" --model lyria-3.5
studio gen --preset parents/arrival --takes 2 --dry-run
studio judge "<brief>" <id> <id>        # scorecards, ranked; no spending
studio loop <id> --smart                # loop at a repeated section
studio midi <id>
studio score-video clip.mp4 "gentle reveal, warm"
studio voice scene-01 --plan            # narration (see the parents repo)
studio image scene-01 beat-3 --dry-run
studio edit new "My mix" ; studio edit render <project-id>
studio sfx search wind in trees
studio cost
studio listen <take-or-song-id> --bars --text   # measured report per bar (loudness, spectrum, bands, onsets and swing, chords, key, repeats, events); --columns t,chord,swing picks columns; --png out.png for a spectrogram; free
studio listen diff <a> <b>                      # two takes, files or songs diffed bar by bar, the ten biggest changes ranked; free
studio fingerprint --all                       # resumable backfill of audio assets and renders; new audio is indexed on ingest; free
studio fingerprint /path/reference.mp3 --reference --licence unknown  # index a local reference in place
studio identify <file-or-asset-id>              # exact duplicates and re-encodes, with tool/licence provenance; free
studio identify excerpt.wav --excerpt          # excerpt's source, offset in seconds, aligned landmark confidence; free
studio song listen <song-id> --from-bar 5 --to-bar 12   # render those bars locally: measured beside what was written (inspect_region); free
studio song list ; studio song new "Idea" --bpm 145   # Synth songs (default: psy kick + rolling bass)
studio song copilot <id> "put Pro Filter on the bass" [--apply]   # the local model proposes routing edits; free
studio song copilot <id> "put Pro Filter on the bass" --provider cloud   # Claude Haiku 5.5: shows the worst-case price and asks [y/N]; --yes skips the question (needed without a terminal)
studio surface check                    # the surface graph is current (no drift) and passes integrity; local, free
studio surface show module::comp        # one node, its source lines, hash and admitted edges
studio surface find sidechain key       # search the declared facts (weighted FTS5), with file and line
studio surface relocate                 # move finding source lines to their unique exact quotes after LABS.md changes
studio copilot eval --provider local    # the frozen Copilot queries, no edits applied; --provider cloud spends (asks first, or --yes); --naive runs the old whole-catalogue prompt for comparison
studio desk find "filter cutoff"        # rank spoken words against the running desk's controls (needs STUDIO_DEV_BRIDGE=1 and Allow agent control)
studio desk act <sag-id> '{"type":"set","value":1200}'   # act on a desk control by its SAG identity
studio desk report                      # the director's collaborative report (journeys and where they broke)
studio song inspect <id> --from 0 --to 16 ; studio song apply <id> envelope.json
studio song commands [op]                 # command catalogue; --json includes JSON schemas
studio song versions <id> ; studio song version <id> "Before edit"
studio song restore <id> <revision>        # restore as a new revision of the same song
studio song branch <id> <revision> --title "Alternate"  # new song from a saved version
studio modules [id]                       # catalogue, or parameters/capabilities/ports
studio song missing <id> ; studio song relink <id> <from> <to>  # library sample ids
studio song export <id> --wav --from 1 --to 17   # WAV 24 bit, 48 kHz (and optionally --mp3, --stems, --midi) with a sidecar JSON and a release report printed: integrated LUFS, true peak and range against streaming targets
studio song save <id> song.csp             # a project file (.cspz: with its media, "collect and save")
studio song open song.cspz                 # opens it as a new song; media relinked by sha256, missing media listed
studio licence-audit --profile sellable    # what each profile ships; fails on GPL/AGPL in the sellable profile
npm run build -w packages/synth-dsp         # Faust → WASM with measured facts per module (imports, CPU, latency, licence)
npm run bundle -w packages/synth            # the browser runtime bundles
node apps/web/scripts/make-sounds.mjs       # regenerate the factory Sounds and their index
node apps/web/scripts/make-presets.mjs      # regenerate factory module presets and their index
```

## MCP

The `studio-mcp` server is registered in Claude Code as `creation-studio`:

```sh
claude mcp add --scope user creation-studio -- npx tsx ~/projects/creation-studio/packages/mcp/src/index.ts
```

Tools: `list_module_presets` and `list_sounds` (factory and user presets/Sounds; free, for `apply_preset` / `apply_sound`), `list_models`, `list_presets`, `craft_prompt`, `generate_music` (needs `confirm`), `search_library`, `get_asset`, `make_loop`, `export_asset`, `judge_takes`, `describe_take`, `find_by_sound`, `score_video`, `render_realtime`, `smart_loop`, `to_midi`, `edit_arrangement`, `render_arrangement`, `search_sfx`, `listen_take`, `listen_diff`, `listen_region` and `spectrogram` (measured numbers, the A/B diff by bar, a song region measured beside what was written, and a spectrogram PNG; free), `identify_audio` (local exact/excerpt matches and copy flags, with offset, confidence and provenance; free), `cost_status`.

Live listening (only with `STUDIO_DEV_BRIDGE=1` and Allow agent control; free, read-only): `listen_live` returns the Ears window's current readings as JSON (pitch and cents, momentary, short-term and integrated LUFS, onset strength, tempo with confidence and lock). It never returns audio, never starts listening and never opens the microphone: you open Ears first.

Desk (SAG; only with `STUDIO_DEV_BRIDGE=1` and Allow agent control; free, no spend verb): `desk_surface` (declared controls joined to live identities, values and geometry), `desk_find` (words to controls), `desk_open` (open the window that hosts a control), `desk_act` (click, set a value in parameter units, press a key or note, a parameter menu item; returns a director journey) and `desk_report`.

Synth songs: `list_songs`, `create_song`, `validate_song`, `inspect_region`, `apply_commands` (a command envelope against a base revision), `save_project` and `open_project` (`.csp`/`.cspz`, free). Discovery: `command_schema` (optional `op`), `list_modules` (optional `category`), `module_spec {id}`. History: `song_versions`, `save_version`, `restore_version` (same song, new revision), `branch_song` (new song; saved revision required). The Copilot: `copilot_propose {id, request, provider?, confirm?}` (a validated proposal, nothing is applied; `provider` is `local`, free, or `cloud`, Claude Haiku 5.5 at about $0.001, which returns only the estimate until `confirm` is true). Local synchronous export: `export_song {id, wav?, mp3?, stems?, midi?, fromBar?, toBar?, tailSeconds?}` (default WAV, bars from 1, inclusive end); the result carries a release report (integrated loudness, true peak and range against streaming targets). The WAV bit depth (16, 24 or 32 float) and rate (44.1 or 48 kHz, resampled with soxr) are set in the desk's Export window and the export job's options, not as CLI or MCP flags. Media: `missing_media {id}`, `relink_media {id, from, to}` (library sample ids). All are free. Render-job status and cancellation remain in the web server. The live page (only with `STUDIO_DEV_BRIDGE=1`, no spend verb): `synth_live_status`, `synth_live_command`, `synth_live_observe`.

## Presets

`presets/*.yaml` holds 27 cues in five packs: `general`, `parents` (Arrivals), `electronic`, `film`, `calm`. Each cue has a brief, a spec (genre, instruments, BPM, key, mood, sections, avoid), a model, an export profile and a loop flag. The judge checks takes against the cue's asked BPM and key.

## Development

```sh
npm test              # vitest (throwaway data folder): edit renders, analysis, prompt lint, the synth engine and every module, the Synth page
npm run typecheck
node ~/pw/studio-edit.mjs   # headless E2E of the Edit page (server must run); ~/pw/synth-*.mjs check the Synth tab at 412 × 900
node ~/pw/check-song.mjs    # once: the "Browser checks" song every page check uses (never your own songs)
node ~/pw/desk-reach.mjs    # the desk: every window opens with 0 page errors; desk-*.mjs check faces, cables, wiring, recording, automation, wavetables, History, Copilot, presets
node ~/pw/desk-monitor.mjs  # live monitoring underruns
node ~/pw/desk-wave2.mjs    # Wave 2: ranges, audio drops, Bake, templates (19 checks); desk-hum.mjs hums with a fake mic (5); desk-gestures.mjs counts the gestures of three journeys
node --import tsx packages/synth/scripts/bench-songs.ts <copy of songs/> 20   # the engine's cost per block on real songs
node ~/pw/mermaid-render.mjs architecture.mmd
npx tsx apps/web/scripts/sag-geometry.ts <url>   # the geometry sweep: every declared control measured and hit-tested (a bridge-on throwaway server)
npx tsx apps/web/scripts/keys-gate.ts <url>      # every key of every instrument pressed through SAG and judged by its director journey (the Browser checks song; STUDIO_DEV_BRIDGE=1)
```

See `architecture.mmd` for the structure and `LABS.md` for what building it revealed.

## Licences

Private project. The shipped analysis uses our own tempo, beat and key DSP; essentia.js (AGPL-3.0) is only a dev dependency for reference checks. Every Synth module and asset records its licence, and `studio licence-audit --profile sellable` must pass; GPL code goes only into separate `packages/*-gpl/` packs or helper processes. Freesound sounds keep their per-sound Creative Commons licences; the Edit page lists the credits a mix needs.

## Desk windows added by Track SG

- **Glassbox** (Windows menu): search the surface graph with receipts, open a node (source file and lines, hash, edges by type, a one-hop drawing) and read the integrity report.
- **Findings**: the admission review. Candidate findings sit beside their LABS excerpt with a status (established, directional, not established, refuted, convention). Reading is always allowed; admitting, rejecting and marking "checked here" write only when the server runs with `STUDIO_DEV_BRIDGE=1`.
- **Copilot**: now the grounded Copilot (see below).
- **Journeys**: the director's console, with eight DAW journeys (note, cc, gesture, command, cable, arm, engine, record) reported along their real paths.

Every interactive control also carries a SAG identity (`data-sag-id`), so an agent can find and drive the desk by words: `window.__sag` in the page, the bridge verbs `ui.*`, the MCP `desk_*` tools and `studio desk`.

## Plugin build (Psy Bass VST)

`npm run build:vst -w packages/plugin-ui` makes one self-contained HTML file of the Psy Bass face (React, the kit, CSS and fonts inlined). The separate local repo `../psy-bass` (CLAP and VST3 through clap-wrapper) vendors it and shows it in a webview. The messages between the face and the plugin are in `docs/design/plugin-webview-protocol.md`. The studio side is `packages/plugin-ui/src/vst/webview.ts`.

## Local model and Copilot (L1 and L2)

The studio can use the separately started Qwen3.5-9B llama.cpp helper for free, offline routing proposals. In a terminal, run `~/Desktop/codex/my_project/ai-llm/scripts/serve-qwen.sh iq4` and leave it open. The desk's **Local model** lamp shows on, off or busy; clicking opens Copilot and shows the startup command. Request controls hide while the helper is down, with an explanation; health is checked every ten seconds. The browser calls the studio API, never port 8080.

Open **Windows → Copilot**, describe an edit, choose **Propose**, review the command list, then **Apply** or **Discard**. Apply uses the song store in one undo step; a changed song or switched project refuses an old preview. Requests and their outcomes stay in session history when the window closes. Propose waits for the current song revision to save. For example: “Put Pro Filter on Acid and sidechain Pad from Kick.” Those tracks must exist.

The routes are `GET /api/local/health`, `POST /api/local/chat` and `POST /api/songs/:id/copilot {request, baseRevision}`, all free and behind the studio's Origin and token guards; the provider reads `STUDIO_LOCAL_LLM` (default `http://127.0.0.1:8080`, loopback only, no redirects, no cloud fallback). The Copilot never writes a song: it returns a validated proposal or a question. CLI: `studio song copilot <id> "<request>" [--apply]`; MCP: `copilot_propose {id, request}`. Load the model on the GPU and not beside heavy work: see `CLAUDE.md` Environment and LABS §71. Technical notes and the worker's report: `docs/reviews/l1-l2-report.md`.


### The grounded Copilot (Track SG)

The Copilot no longer sends the whole module catalogue. `packages/synth/src/node/surface/` retrieves only the facts the request touches, deterministically (exact names first, then text, then one hop along the graph, merged by reciprocal rank fusion), and packs them into the prompt under a token budget. The Glassbox window and `studio surface` read the same graph. The graph is `packages/synth/surface-graph.json`: built with no model and no clock from the module catalogue, the command catalogue, presets and Sounds, the desk's SAG declarations, LABS.md and the admitted findings (`packages/synth/src/node/surface/findings.json`). It is committed and drift-gated: after a source change, `UPDATE_SURFACE_GRAPH=1` on the surface test regenerates it on purpose. The generic core (schema, integrity, canonical dump, FTS5, rank fusion, the evidence and citation gates) is `packages/glassbox`, which has no dependencies.

Each ask goes through these steps:

1. **Clarify before any model call.** If the request names nothing that exists, the host answers with a question and ranked candidates, and the model is never called (so a local model that is off does not matter here).
2. **A packed, receipted prompt.** The window shows the receipt: which facts were retrieved, by which signal, and how much of the budget they use. The same request on the same song gives a byte-identical prompt.
3. **Four outcomes.** A proposal (Apply or Discard), a question with candidates, a no-op with a fixed reason (`already_done`, `unsupported`, `out_of_scope`, `insufficient_evidence`), or a withheld proposal.
4. **Derived cites and the citation gate.** The model writes no citations. The host derives them from the ids in each command (operation, module, parameter, port). A command that names something not in the graph is withheld after one repair attempt. Refusals name the finding behind them, for example LABS §71 for a sidechain that points the wrong way.

**Providers.** The window has a switch. **Local** (Qwen3.5-9B) is the default and free. **Claude Haiku 5.5** (`packages/core/src/anthropic.ts`) needs `ANTHROPIC_API_KEY` in `.env`, is chosen per browser, and is sent only from your click on the Ask key (it reads "Ask, paid"; POST only). It costs $0.10 per million input tokens and $0.50 per million output tokens, about $0.001 an ask. The worst case is reserved in the ledger before each call and settled to the real token usage after. A reply that was billed but is unusable (a refusal, a cut-off answer) settles to its usage; a reply with no usage figure keeps the reservation; provider errors are redacted. A request the host answers with a question needs no model and costs nothing. The key stays on the server. The Copilot packs its prompt to the provider's real budget (about 32,000 tokens for Haiku, 7,900 for the local model).

The CLI and MCP take the provider too, and both confirm before they spend:

- `studio song copilot <id> "<request>" --provider cloud` prints the model and the worst-case price and asks `[y/N]`. Without a terminal it refuses unless you pass `--yes`.
- MCP `copilot_propose {id, request, provider?, confirm?}`: `provider` is `local` (default) or `cloud`. A cloud call without `confirm: true` returns the estimate and spends nothing.
- The estimate is made by running the real packed prompt against a chat that only records its input, so it matches what would be sent. It covers the first model call. If the first answer is invalid, `propose` makes one repair call that the estimate does not include. Pricing both rounds, and a priced estimate on the desk's Ask key, are briefed (`docs/workers/briefs/grok-fixes.md`) and not merged yet.
- `studio copilot eval --provider cloud` also spends and asks first (`--yes` skips the question).
