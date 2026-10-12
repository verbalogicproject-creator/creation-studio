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
| **Synth** | A modular DAW on a shared-memory WASM engine with render-ahead playback. Instruments: Kick, Psy Bass (envelope locked to one 1/16), Acid, the Lite Synth, the FM synth (three operators, OPL waves, routing knobs), the **Wavetable** synth (two table oscillators with seven warps, 41 built-in tables plus 46 free AKWF tables, your own Serum/Vital tables by import, or any take turned into a table), **Psy FX** (risers, downlifters, zaps, impacts and textures from note-length sweeps), the Drum Kit (with per-pad outputs) and the Sample Synth, with 87 factory Sounds (bells, pads, plucks, lasers, psychedelic movement). Effects: EQ3, Pro EQ, Pro Filter, delay, a compressor with a sidechain key, limiter, reverbs, Vowel, Phaser, Flanger, Chorus and Shifter; every module has factory presets, and your own presets save beside them. Routing parts: Blend, Utility, Crossover, Mix. **Full modular routing:** any effect in any slot of any track, bus or the master, with parallel branches, feedback, sends between buses, sidechain keys from any track or bus, and latency compensation. Armed tracks are heard through the whole song (their effects, sends and master) at about 20 ms. Playback keeps going when you leave the page. Views: Rack, Playlist, Mixer, FX, piano roll, drum roll, Patch, Macros; the patch bay (any source to any parameter, with wiring mode), painted shapes, the Forge (a Lyria take → a playable note), Sing (voice → notes), sample packs indexed in place. Songs are command envelopes with undo, a crash-safe edit journal and named versions. Export runs as a cancellable job (WAV, MP3, stems, MIDI). Projects save as `.csp` (JSON) or `.cspz` (with media). |
| **The desk** (the Synth tab on a desktop; `?desk=0` brings back the page) | 22 floating windows with snap, tile, layouts and Detach (a window in its own browser window): Playlist, Piano roll, Step sequencer, Channel rack, Mixer, Routing, a plugin face for every module (hand-made faces for Pro EQ, Pro Filter and the instruments), Modulators, Macros, Shape, Cables, Sounds, Samples and kits, Magic, Forge, the Lyria designer, Export, History (the mix's spectrum over time in 3D), the Copilot, Project and Dev. Cables are drawn across the desk; right-click any knob to modulate it, connect it to a macro, automate it, record a ride as automation, or learn a MIDI controller. **Wiring mode** (W) lights every port so you patch any source to any knob in two clicks or by keyboard. **Play and record:** a MIDI keyboard or the computer keys (K; piano layout from A), the Record key (R) with count-in and metronome, note repeat and tap tempo. A browser, a status bar with lamps, menus and a command palette (Ctrl+Shift+P). |
| **Copilot** | A local model (Qwen3.5-9B on llama.cpp, free and offline) turns plain words into a reviewed list of routing edits: "put Pro Filter on the bass and sidechain it from the kick". You apply it in one undo step. |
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
studio song inspect <id> --from 0 --to 16 ; studio song apply <id> envelope.json
studio song commands [op]                 # command catalogue; --json includes JSON schemas
studio song versions <id> ; studio song version <id> "Before edit"
studio song restore <id> <revision>        # restore as a new revision of the same song
studio song branch <id> <revision> --title "Alternate"  # new song from a saved version
studio modules [id]                       # catalogue, or parameters/capabilities/ports
studio song missing <id> ; studio song relink <id> <from> <to>  # library sample ids
studio song export <id>                    # WAV 24 bit (and optionally MP3, stems, MIDI) with a sidecar JSON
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

Synth songs: `list_songs`, `create_song`, `validate_song`, `inspect_region`, `apply_commands` (a command envelope against a base revision), `save_project` and `open_project` (`.csp`/`.cspz`, free). Discovery: `command_schema` (optional `op`), `list_modules` (optional `category`), `module_spec {id}`. History: `song_versions`, `save_version`, `restore_version` (same song, new revision), `branch_song` (new song; saved revision required). The Copilot: `copilot_propose {id, request}` (a validated proposal from the local model; nothing is applied). Local synchronous export: `export_song {id, wav?, mp3?, stems?, midi?, fromBar?, toBar?, tailSeconds?}` (default WAV, bars from 1, inclusive end). Media: `missing_media {id}`, `relink_media {id, from, to}` (library sample ids). All are free. Render-job status and cancellation remain in the web server. The live page (only with `STUDIO_DEV_BRIDGE=1`, no spend verb): `synth_live_status`, `synth_live_command`, `synth_live_observe`.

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
node --import tsx packages/synth/scripts/bench-songs.ts <copy of songs/> 20   # the engine's cost per block on real songs
node ~/pw/mermaid-render.mjs architecture.mmd
```

See `architecture.mmd` for the structure and `LABS.md` for what building it revealed.

## Licences

Private project. The shipped analysis uses our own tempo, beat and key DSP; essentia.js (AGPL-3.0) is only a dev dependency for reference checks. Every Synth module and asset records its licence, and `studio licence-audit --profile sellable` must pass; GPL code goes only into separate `packages/*-gpl/` packs or helper processes. Freesound sounds keep their per-sound Creative Commons licences; the Edit page lists the credits a mix needs.

## Local model and Copilot (L1 and L2)

The studio can use the separately started Qwen3.5-9B llama.cpp helper for free, offline routing proposals. In a terminal, run `~/Desktop/codex/my_project/ai-llm/scripts/serve-qwen.sh iq4` and leave it open. The desk's **Local model** lamp shows on, off or busy; clicking opens Copilot and shows the startup command. Request controls hide while the helper is down, with an explanation; health is checked every ten seconds. The browser calls the studio API, never port 8080.

Open **Windows → Copilot**, describe an edit, choose **Propose**, review the command list, then **Apply** or **Discard**. Apply uses the song store in one undo step; a changed song or switched project refuses an old preview. Requests and their outcomes stay in session history when the window closes. Propose waits for the current song revision to save. For example: “Put Pro Filter on Acid and sidechain Pad from Kick.” Those tracks must exist.

The routes are `GET /api/local/health`, `POST /api/local/chat` and `POST /api/songs/:id/copilot {request, baseRevision}`, all free and behind the studio's Origin and token guards; the provider reads `STUDIO_LOCAL_LLM` (default `http://127.0.0.1:8080`, loopback only, no redirects, no cloud fallback). The Copilot never writes a song: it returns a validated proposal or a question. CLI: `studio song copilot <id> "<request>" [--apply]`; MCP: `copilot_propose {id, request}`. Load the model on the GPU and not beside heavy work: see `CLAUDE.md` Environment and LABS §71. Technical notes and the worker's report: `docs/reviews/l1-l2-report.md`.
