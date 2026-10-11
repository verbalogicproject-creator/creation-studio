# PC start: continue Creation Studio on the Ryzen 5800XT / RTX 3060

*Written 2026-10-11 on the phone, the last session before the move. For an Opus coordinator in Claude Code on the PC. Research facts below were checked on the web on 2026-10-11; re-check anything marked "unverified" before building on it.*

## Who you are and what to read

You are the **coordinator**: you plan, review, test and merge; Sonnet workers implement in their own worktrees (see `CLAUDE.md` "Synth work is coordinated" and `docs/synth/PLAN.md`). Read in this order: `CLAUDE.md`, `HANDOFF.md`, this file, then `docs/synth/PLAN.md` (P5 is the FL/plugin phase).

The PC dual-boots **Linux** (Claude Code, the studio server, builds, the Python/GPU stack) and **Windows 11** (FL Studio, the sound card's ASIO driver, the MIDI keyboard). PLAN.md's older "Windows + WSL2" row is superseded by this; update it.

## Getting the code (the user runs this before starting Claude)

```bash
gh auth login                      # once, if gh is not signed in yet
mkdir -p ~/projects && cd ~/projects
gh repo clone verbalogicproject-creator/creation-studio
gh repo clone verbalogicproject-creator/arrivals parents
gh repo clone verbalogicproject-creator/appfactory
gh repo clone verbalogicproject-creator/SAG-synth
cd creation-studio && git fetch --all   # brings codex/filter, sonnet/* too
```

Already cloned? Update instead: `cd ~/projects/<repo> && git pull --ff-only` (in each repo). The phone pushed last on 2026-10-11: creation-studio `master` at this file and `codex/filter` at `87b9216`; appfactory `main` at `0aa1427`; parents `main` has one commit (`4f9016d`) that the user pushes from the phone, so check `git log -1` there and pull again if it is missing.

## Step 0: migrate (do this first, report each item)

1. Tools on Linux: git, gh, Node 22 + npm 10+, ffmpeg with `rubberband` and `ebur128` filters (`ffmpeg -filters | grep -E "rubberband|ebur128"`; if missing, install a static ffmpeg 7/8 build), uv, Chrome. Faust needs no system install (`@grame/faustwasm` comes through npm) unless you take direction D.
2. `npm ci`, then `npm run typecheck`, `npm test`, `npm run build`, `npm start`; open http://127.0.0.1:5174 and confirm the Synth tab reports cross-origin isolation (the server sends COOP `same-origin` + COEP `credentialless`, `apps/server/src/app.ts`).
3. Secrets and data the user carries by hand or restores from the encrypted rclone remote (`~/projects/parents/scripts/backup-private.sh` describes it): `.env` (Gemini, OpenAI, Freesound id + key; never print them), `~/creation-studio-data`, the `~/pw/*.mjs` Chrome test scripts (+ `npm i` there), and the Claude memory files (copy into this project's `~/.claude/projects/<path-key>/memory/`).
4. Register the MCP server: `claude mcp add -s user creation-studio ~/projects/creation-studio/packages/mcp/bin/studio-mcp`.
5. Update `CLAUDE.md`'s Environment section for the PC and retire the phone-only rules (3.5 GB ceiling, `flock` one-heavy-job lock, "no Chrome beside a build", 1× screenshots). Keep every other rule.
6. Fix `HANDOFF.md`: B21 is merged into master (it says "pending merge"). Run the full suite and the `~/pw` Chrome checks; record the numbers.

## Step 1: the agenda already decided

1. **Pro Filter** on branch `codex/filter` (pushed 2026-10-11; commit `87b9216` is unfinished: `profilter.dsp`, equations, built module, facts entry; no panel layout, tests or CPU check yet). Brief: `docs/synth/briefs/codex-b21-filter-export.md` §2. Merge `origin/master` first.
2. **Export button** in the app (engine and CLI exist; never run on a real song).
3. Then the page roadmap: phase 6 (modulation recorder page), 7 (keys, record, Web MIDI), 8 (patch view).

## Step 2: optional directions (the user picks; ask before starting any)

Ground truth for all of them: the engine is **Faust modules compiled to WASM** *plus* native TypeScript units (Drum Kit `sampler.ts`, `samplesynth.ts`, `modulators.ts`, the bay runtime, the render-ahead transport) running in AudioWorklets/Workers over **SharedArrayBuffer**, which needs a cross-origin-isolated page. The Node server does the cloud calls (Lyria, TTS, images), the library, the ledger and ffmpeg. Every direction has to say where each of those runs.

### A. Web (the default; keep it primary)
Nothing to add. On Linux, Chrome sends Web Audio through PipeWire; browsers tend to ask for the *maximum* quantum (latency = quantum / rate, e.g. 1024 / 48 kHz ≈ 21 ms). First task: measure the real output latency (`AudioContext.outputLatency`, `baseLatency`) and underruns with PipeWire defaults vs a lower `default.clock.max-quantum`; record in LABS.md. Do not lower PipeWire's buffer permanently without the user.

### B. Desktop app, Linux and Windows (cheap; recommended second)
**Electron**, not Tauri. Electron bundles Chromium, so AudioWorklet, SharedArrayBuffer and isolation behave exactly as in Chrome, and its Node side can host the studio server in-process. Tauri uses the system webview: WebKitGTK on Linux, where WebRTC is still disabled (WebKit bug 274711, open in 2026) and audio-element failures are reported; AudioWorklet/SAB there is **unverified**, so don't bet on it. Electron 40 shipped on Chromium 144 (Jan 2026); majors follow Chrome every ~8 weeks, so check the current one. First task: a spike that loads the built web app in Electron with COOP/COEP set, plays the starter song with zero underruns on both OSes, and starts the server inside. Audio still goes through the OS mixer (PipeWire / WASAPI shared), so latency ≈ Chrome's; ASIO is **not** reachable from Chromium.

### C. APK (Android)
Three tiers, cheapest first:
1. **Installed PWA in Chrome** (already a PWA): Chrome on Android has SharedArrayBuffer since Chrome 88 for isolated pages. Needs the server reachable from the phone (`STUDIO_TOKEN` + LAN or a host).
2. **TWA via Bubblewrap**: wraps the PWA as an APK (Play Store-able); the page runs in a Chrome Custom Tab, so isolation *should* hold, **unverified**: test `crossOriginIsolated` first. Same server question.
3. **Capacitor / plain WebView: no.** Android WebView does not support cross-origin isolation (Chromium closed it as working-as-intended), so the shared-memory engine cannot run there.
4. **A full native APK DAW** = a native engine: Oboe (AAudio on 8.1+) in C++, Faust modules via `faust2api -android`, and every TypeScript native unit ported to C++. Mid-tier phones still sit at 30–80 ms. This is a separate product; don't start it without the user's explicit go.
Toolchain (shared with the appfactory repo): Android Studio (Quail 2 was stable in July 2026; check for newer), command-line SDK, platform-tools/`adb` (USB to the user's phone), a JDK matching the Gradle plugin, KVM for the emulator.

### D. Native engine (Linux JACK/PipeWire, Windows ASIO)
Only after B proves the app, and only with the user's go. Faust has native targets for the same `.dsp` (`faust2jack*`, PipeWire `faust2pw*`, `faust2api`), but the native TS units and the transport must be rewritten (C++ or Rust). **ASIO:** Steinberg relicensed the ASIO SDK in Oct 2025 to GPLv3 *or* proprietary; GPLv3 clashes with the studio's permissive-licence rule, so a sellable app needs Steinberg's proprietary ASIO terms (or keep ASIO inside a GPL helper per `CLAUDE.md`). JUCE 8 handles ASIO/JACK/CoreAudio but is AGPLv3 or commercial (Starter free under US$20k revenue/year; check juce.com's current EULA). Permissive alternatives for audio I/O: RtAudio, miniaudio (check their ASIO paths and licences).

### E. VST3/CLAP plugins: start with the Pro EQ (the best next big step)
PLAN P5 A9 already says "Faust → CLAP and VST3 from the same `.dsp`". The path, all permissive:
1. `proeq.dsp` → **`faust2clap`** (now in the main Faust distribution; a June 2026 paper describes it, with a static mode and a hot-reload dev mode). Needs a native Faust install on the PC.
2. CLAP → VST3 with **free-audio/clap-wrapper** (MIT; CMake; needs the CLAP SDK and the VST3 SDK).
3. The **VST3 SDK is MIT since 3.8 (Oct 2025)**: no Steinberg agreement needed.
4. **FL Studio loads CLAP directly since FL Studio 2024** (and VST3), so test the CLAP first, then the VST3.
5. Build the Windows binaries on the Windows side (MSVC + CMake) or cross-compile; Linux builds test in Bitwig/Reaper/Ardour.
Steps: (a) build `proeq.clap` with the host's generic UI; check every one of the 58 ports maps, zero added latency, and A/B it against the web module with the same input (null test within a tolerance, rendered offline); (b) VST3 via clap-wrapper; (c) load both in FL on Windows, record the user's listening check; (d) only then a custom GUI (spectrum, bands, XY), which is the real work. Alternatives if faust2clap falls short: DPF (ISC; community Faust templates such as Fadeli), `faust2juce` (JUCE licence), nih-plug forks (Rust, ISC; check the VST3 binding crate's licence). Run `studio licence-audit --profile sellable` on anything shipped; Faust library functions carry their own licences.

## Rules that still apply

No spending without the user's click; measured numbers from DSP only; secrets never printed; tests never pin measured numbers; log real emergent insights in `docs/future/future-upgrades-emergent-insights.md`; the user approves which direction runs.

## Sources (checked 2026-10-11)

- VST3 MIT / ASIO GPLv3-or-proprietary: [Steinberg press release](https://ocl-steinberg-live.steinberg.net/_storage/asset/819253/storage/master/Press%20Release%20-%202025-10-29%20-%20VST%203.8%20-%20EN.pdf), [Libre Arts](https://librearts.org/2025/11/steinberg-relicenses-vst3-and-asio/)
- faust2clap: [arXiv 2606.13193](https://arxiv.org/abs/2606.13193), [Faust tools](https://faustdoc.grame.fr/manual/tools/)
- clap-wrapper: [free-audio/clap-wrapper](https://github.com/free-audio/clap-wrapper)
- FL Studio CLAP: [FL Studio 2024 news](https://www.image-line.com/news/fl-studio-2024), [plugin standards](https://www.image-line.com/fl-studio-learning/fl-studio-beta-online-manual/html/plugins_supported.htm)
- JUCE tiers: [JUCE 8 EULA amendments](https://forum.juce.com/t/amendments-to-the-juce-end-user-licence-agreement-for-juce-8/61265)
- WebView isolation: [Hermit known issues (Chromium bug)](https://hermit.chimbori.com/help/known-issues); Chrome Android SAB: [Chrome blog](https://developer.chrome.com/blog/enabling-shared-array-buffer)
- WebKitGTK WebRTC: [WebKit bug 274711](https://www2.webkit.org/show_bug.cgi?id=274711)
- Oboe: [Android low-latency audio](https://developer.android.com/games/sdk/oboe/low-latency-audio)
- Android Studio: [Quail 2 stable](https://androidstudio.googleblog.com/2026/07/android-studio-quail-2-now-available.html)
- Electron versions: [timeline](https://www.electronjs.org/docs/latest/tutorial/electron-timelines)
- PipeWire quantum: [OneUptime guide](https://oneuptime.com/blog/post/2026-03-02-configure-pipewire-low-latency-audio-ubuntu/view)
