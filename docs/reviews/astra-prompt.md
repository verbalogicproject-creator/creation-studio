# Task: a full review of the Creation Studio DAW (write `full-report-astra.md`)

You are reviewing Creation Studio, a private web DAW and media studio, at its current state on `master`. The owner is a psytrance producer who also uses FL Studio. The project just moved from an Android phone (Termux, 3.5 GB RAM, a phone-portrait UI) to a desktop PC (Ubuntu, Ryzen 7 5800XT, RTX 3060, 1080p/1440p monitors, mouse, keyboard, MIDI keyboard later). The question is: **what does it take to make this feel like a real DAW on the desktop, and what is missing before we add more features?**

Infer the scope from this brief and do the whole job without asking questions. You are in a read-only sandbox: read files and run search commands freely; do not try to build, run servers or edit files. Your final message IS the report: a complete Markdown document, nothing before or after it.

## Read first

- `CLAUDE.md`, `AGENTS.md`, `HANDOFF.md`, `index.md`, `README.md`, `architecture.mmd`.
- `docs/synth/PLAN.md`, `docs/synth/plans/how-it-all-fits-2026-10-02.md`, the section titles of `LABS.md` (read sections when a claim depends on them), `docs/future/`.
- The code: `apps/web/src/pages/Synth/` (views, `parts/`, `layouts.ts`, stores), `apps/web/src/` (other tabs: library, music, voice, image, edit), `packages/synth/src/` (schema, commands, engine, host), `apps/server/src/`, `packages/analysis`, `packages/labs`, `packages/edit`.
- The attached screenshots: the app as it renders today at 1920×1080 in Chrome. Each file name says which view it is.

## Constraints the advice must respect

- The architecture rule: **the song is the bus, the connections table is the patch bay.** Views never talk to each other; they read the song and edit it through command envelopes. Proposals that break this must say so and why.
- Never spend without the user's click (Lyria, TTS and image generation cost money). Measured numbers (key, BPM, loudness) come from DSP, never from an LLM.
- Shipped code stays permissive-licensed; GPL only in separate packs or helper processes.
- The engine is Faust modules compiled to WASM plus TypeScript units, in AudioWorklets/Workers over SharedArrayBuffer (cross-origin isolated). The web app stays primary; an Electron desktop shell, VST3/CLAP plugins from the same Faust sources, and an Android build are possible later directions.

## The report: sections, in this order

1. **Where it stands.** What the DAW actually does today, view by view and subsystem by subsystem, read from the code. Mark what is built but not reachable from the page, and what is half-finished. Cite file paths.
2. **Gaps against a real DAW.** Compare with FL Studio, Ableton Live, Bitwig and Reaper (search the web where it helps). Cover: arrangement and clip editing (split, slip, stretch, fades, comping, consolidate), the piano roll, the mixer and routing (sends, groups, sidechain, metering), automation, recording (audio and MIDI), the browser, project and file management, undo, export, latency and performance, plugins. For each gap: severity (blocker / major / minor), what it costs a producer in practice, and where it would live in the code.
3. **The desktop GUI: UI, UX and layout.** The UI was designed phone-first. Propose a desktop layout: docked, resizable panels; what is always visible (transport, browser, playlist, mixer, inspector); multi-monitor; keyboard shortcuts (a full proposed map, close to FL/Ableton habits); right-click menus; mouse-wheel zoom and scroll; drag and drop between the browser, playlist, piano roll and mixer; hover readouts; selection models. Give an ASCII sketch of the main layout and of each major view. Say which existing components carry over and which must be rebuilt.
4. **An interconnected, content-aware workflow.** How the library, Lyria generation, analysis (key, BPM, loudness), sample packs, Sounds, the playlist, the mixer and the patch bay should work as one flow. For example: key- and tempo-aware browsing and previews in time with the song, "send to playlist" from anywhere, analysis that drives suggestions, context-aware inspectors. Be concrete about the data that flows and the commands it uses.
5. **3D design ideas (three.js / react-three-fiber).** Where 3D genuinely helps a producer rather than decorates: for example a spatial patch-bay view, 3D spectrum or waveform history, a stereo-field or mix-space view, modulation visualised in space, performance views. For each: what it shows, how it reads the song or the engine meters, its cost (GPU, main-thread time beside the audio engine, bundle size), and whether it should be an optional view. Name the libraries (three.js, @react-three/fiber, drei, postprocessing) and their licences.
6. **Efficiency.** Fewer clicks and less hunting between views; and performance: main-thread budget, rendering of long playlists, worker use, bundle size and start time.
7. **What to fix before adding more.** A ranked roadmap: each item with why it comes at that point, rough effort (S/M/L), its dependencies and its risk. Separate "fix or finish what exists" from "new capability".
8. **Risks and open questions** for the owner.

## Style

Write in plain, simple language and clear paragraphs, each developing one idea; use lists and tables only for parallel items (gap lists, shortcut maps, the roadmap). Make direct statements and avoid jargon and filler. Every claim about the code cites a file path; mark anything you inferred rather than read. Be candid about weaknesses.
