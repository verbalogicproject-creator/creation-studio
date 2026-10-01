# Creation Studio

A private, phone-first media studio: make music with every Lyria model, narrate with Gemini and OpenAI voices, generate images, score videos, and arrange it all on a DAW-style timeline. One library, one cost ledger, a CLI and an MCP server, so the same studio works from the browser, the shell, Claude Code and Codex.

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
studio licence-audit --profile sellable    # what each profile ships; fails on GPL/AGPL in the sellable profile
npm run build -w packages/synth-dsp         # Faust → WASM with measured facts per module (imports, CPU, latency, licence)
npm run bundle -w packages/synth            # the browser runtime bundles
node apps/web/scripts/make-sounds.mjs       # regenerate the factory Sounds and their index
```

## MCP

The `studio-mcp` server is registered in Claude Code as `creation-studio`:

```sh
claude mcp add --scope user creation-studio -- npx tsx ~/projects/creation-studio/packages/mcp/src/index.ts
```

Tools: `list_models`, `list_presets`, `craft_prompt`, `generate_music` (needs `confirm`), `search_library`, `get_asset`, `make_loop`, `export_asset`, `judge_takes`, `describe_take`, `find_by_sound`, `score_video`, `render_realtime`, `smart_loop`, `to_midi`, `edit_arrangement`, `render_arrangement`, `search_sfx`, `cost_status`.

## Presets

`presets/*.yaml` holds 27 cues in six packs: `general`, `parents` (Arrivals), `electronic`, `film`, `calm`. Each cue has a brief, a spec (genre, instruments, BPM, key, mood, sections, avoid), a model, an export profile and a loop flag. The judge checks takes against the cue's asked BPM and key.

## Development

```sh
npm test              # vitest: edit renders, analysis matching, prompt lint
npm run typecheck
node ~/pw/studio-edit.mjs   # headless E2E of the Edit page (server must run)
node ~/pw/mermaid-render.mjs architecture.mmd
```

See `architecture.mmd` for the structure and `LABS.md` for what building it revealed.

## Licences

Private project. essentia.js is AGPL-3.0: fine for private use, check before any hosted release. Freesound sounds keep their per-sound Creative Commons licences; the Edit page lists the credits a mix needs.
