# AI listening: giving Claude and the local Qwen ears (research, 2026-10-11)

Status: research only. Nothing here is built. Licences were read from each repo's LICENSE file or the GitHub/Hugging Face API on 2026-10-11; "last push" is the GitHub `pushed_at` date on that day. Anything marked **unverified** was not checked against a primary source.

## 1. The idea

A listening layer for Creation Studio that turns audio into measured facts an LLM can reason about. It works like a guitar tuner (pitch, cents, notes), a frequency analyser (energy by band, resonances, harshness, sub), a metronome and timer (tempo, beat grid, swing, timing drift), Shazam (fingerprints: is this a known take, a near copy, a duplicate?), a loudness meter (LUFS, crest, ducking depth), a transcriber (notes, chords, key), a structure reader (intro, build, drop, repeats) and a diff tool (what changed between two renders). The output is one **listening report**: a timeline plus a JSON summary and a short text version, with every number traceable to the measurement that made it. Claude reads it through the `creation-studio` MCP server and the `studio` CLI; the local Qwen reads the same report (and, for some questions, a spectrogram image through its vision input). Inputs are our renders and Lyria takes, any audio file, and a live microphone. The rule from LABS §14 still holds: DSP measures, models only judge qualities, and no model may invent a number.

## 2. What we already have

The new layer should grow out of these, not replace them.

| Piece | Where | What it does today |
|---|---|---|
| Tempo, beats, key | `packages/analysis/src/dsp.ts` | Own TypeScript DSP, no dependencies: STFT, band spectral-flux onset envelope, autocorrelation + comb tempo with a 120 BPM prior and constant-tempo beat grid; tuned chroma (circular-mean tuning, ±50 cents) matched to Temperley profiles, with a confidence margin |
| Loudness and QA | `packages/analysis/src/index.ts` (`ffmpegQa`), `report.ts` (`releaseReport`) | ffmpeg `ebur128` (integrated LUFS, true peak), `astats` clipping, `silencedetect` tail; the release report adds DC, balance, low-band mono compatibility, streamed PCM |
| Asked vs measured | `index.ts` (`compare`, `tempoMatch`, `keyMatch`) | Octave-tolerant tempo matching and "close" keys (fifth, relative, parallel), from LABS §14 |
| essentia.js cross-check | `index.ts`, `STUDIO_ANALYSIS=essentia` | AGPL, dev-only, never shipped |
| Monophonic pitch and transcription | `packages/synth/src/sing/` | McLeod Pitch Method at 16 kHz, attack-aware segmentation, tuning and drift estimation, Krumhansl-Kessler key by duration, beat quantising, `root.ts` (root note + cents of a sample). Pure TS, runs in the page and in Node |
| Polyphonic transcription | `packages/analysis/src/python.ts` (`toMidi`) | Basic Pitch (ONNX) in a uv venv, optional; plus a key from the note histogram (LABS §15: two independent key estimates agree) |
| Loop points | `python.ts` (`loopPoints`) | PyMusicLooper, optional |
| Model judging | `packages/labs` (`judge`, `describe`, `semanticSearch`) | Gemini judge and describe with DSP numbers in the prompt; `gemini-embedding-2` text/image/audio search (paid, LABS §9) |
| Live meters | `packages/synth/src/host/ring.ts`, `apps/web/src/pages/Synth/audio.ts` | Shared-memory meter rows from the engine; Web Audio `AnalyserNode` spectrum (FFT 4096) in the page |
| MCP tools | `packages/mcp/src/index.ts` | `describe_take`, `judge_takes`, `find_by_sound`, `to_midi`, `smart_loop`, `inspect_region` (what the song says plays), `synth_live_observe` (peak/RMS of the running tab, 100–2000 ms) |
| Local LLM | `~/Desktop/codex/my_project/ai-llm/`, how-it-works §7.12 | Qwen3.5-9B IQ4_NL with vision on llama.cpp build b11559 (it ships `llama-server` and `llama-mtmd-cli`); about 7 GB VRAM; **no audio input** |
| ffmpeg 8 | system | Already has the `chromaprint` muxer (checked: `ffmpeg -muxers`), plus `aspectralstats`, `drmeter`, `replaygain`, `showspectrumpic`, `showcqt`: a fingerprint and a spectrogram picture cost no new install |

What is missing: a common report shape, time-resolved output (most numbers are whole-take), spectral and timbre descriptors, downbeats and sections, chords, fingerprints and an index, A/B diff, stems, local embeddings, a local model that hears audio, and a live microphone path outside the sing-to-notes feature.

## 3. The survey

Fit codes: **TS** = in-process TypeScript (or our own port); **WASM** = in the browser or Node via WebAssembly/ONNX Runtime; **uv** = an optional Python helper via uv like PyMusicLooper and Basic Pitch; **GPU** = a uv helper on the RTX 3060 (12 GB); **GPL-helper** = only as a separate process or a `packages/*-gpl` pack; **no** = do not use.

### 3.1 Pitch: monophonic

| Tool | What | Runtime | Real time | Licence (code / weights) | Maturity | Fit |
|---|---|---|---|---|---|---|
| Our McLeod (`sing/pitch.ts`) | MPM pitch, clarity, cents | TS, page + Node | Yes | Ours | In use | **Keep as the tuner core** |
| [pitchy](https://github.com/ianprime0509/pitchy) | McLeod in JS | JS | Yes | 0BSD | Last push 2024-07, small, stable | Reference only; we already have MPM |
| [pitchfinder](https://github.com/peterkhayes/pitchfinder) | YIN, AMDF, McLeod, etc. in JS | JS | Yes | **GPL-3.0** (package.json says "GNU v3"; GitHub shows no SPDX) | Last push 2025-12 | **No** in shipped code |
| [librosa](https://github.com/librosa/librosa) `pyin` | Probabilistic YIN with voicing | Python | Offline | ISC | Very active (2026-10) | uv, as a cross-check |
| [CREPE](https://github.com/marl/crepe) / [torchcrepe](https://github.com/maxrmorrison/torchcrepe) | CNN pitch on raw audio, very accurate on mono sources | Python (TF / PyTorch); a TF.js demo exists (unverified for current builds) | Near real time on GPU | MIT / MIT (weights in repo) | crepe last push 2024-08; torchcrepe 2025-05 | uv/GPU for offline high-accuracy curves |
| [PESTO](https://github.com/SonyCSLParis/pesto) | Self-supervised pitch, 130k parameters, streamable VQT, <10 ms latency, 12× faster than real time on a consumer CPU ([TISMIR 2025](https://arxiv.org/abs/2508.01488)) | Python/PyTorch | **Yes** (designed for it) | **LGPL-3.0** | Active (2025-10) | uv helper (LGPL is fine as a separate process); a port of the tiny model to ONNX/WASM would need LGPL care, so keep it in the helper |
| [SPICE](https://www.kaggle.com/models/google/spice) (Google) | Self-supervised pitch | TF Hub / TF.js | Yes | Apache-2.0 (per TF Hub, **unverified** today) | Old (2019), unmaintained | No: PESTO supersedes it |
| [aubio](https://github.com/aubio/aubio) | YIN/YINFFT pitch, onsets, tempo, MFCC | C, Python, JS ports (e.g. [qiuxiang/aubiojs](https://github.com/qiuxiang/aubiojs), wrapper MIT but links aubio) | Yes | **GPL-3.0** | Last push 2026-04 | GPL-helper only; nothing it does is beyond our own code |

### 3.2 Pitch: polyphonic transcription

| Tool | What | Runtime | Real time | Licence (code / weights) | Maturity | Fit |
|---|---|---|---|---|---|---|
| [Basic Pitch](https://github.com/spotify/basic-pitch) | Audio → MIDI with pitch bends, instrument-agnostic, light (ICASSP 2022) | Python (ONNX/TF/CoreML/TFLite); [basic-pitch-ts](https://github.com/spotify/basic-pitch-ts) runs in the browser via TF.js | Faster than real time offline; not streaming | Apache-2.0 / Apache-2.0 | Python active (2025-11); TS port idle since 2023-05 | **Already in use (uv).** Keep; the TS port could run in the page later |
| [MT3](https://github.com/magenta/mt3) | Multi-instrument transcription (T5 tokens) | Python/JAX | No | Apache-2.0 / Apache-2.0 | Repo active (2026-10) | GPU helper, heavy; only if per-instrument MIDI matters |
| [YourMT3+](https://github.com/mimbres/YourMT3) | Improved MT3 (MoE encoder, multi-channel decoding) | Python/PyTorch | No | **GPL-3.0** | Last push 2024-11 | GPL-helper only |
| [Omnizart](https://github.com/Music-and-Culture-Technology-Lab/omnizart) | Piano, multi-instrument, drums, vocal melody, chords, beats | Python/TF | No | MIT (weights downloaded separately, licence **unverified**) | Last push 2026-05; TF stack is dated | Low priority |
| MuScriptor (large, ~1.3B) | Newer transcription model | Python | No | Code MIT, weights **CC-BY-NC** (per its [HF card](https://huggingface.co/MuScriptor/muscriptor-large), gated; not read in full) | 2026 | **No** (NC weights) |

Better path for mixes: separate stems first (3.9), then run Basic Pitch per stem and our MPM on the vocal stem.

### 3.3 Key and chords

| Tool | What | Runtime | Real time | Licence (code / weights) | Maturity | Fit |
|---|---|---|---|---|---|---|
| Our `analyseKey` + `sing/key.ts` | Tuned chroma + Temperley; note-duration KK | TS | Yes (chroma is cheap) | Ours | In use | **Keep**; add a key-over-time track |
| [Essentia](https://github.com/MTG/essentia) | KeyExtractor, HPCP, ChordsDetection, hundreds of descriptors | C++/Python; [essentia.js](https://github.com/MTG/essentia.js) WASM | Yes | **AGPL-3.0**; [models](https://essentia.upf.edu/models.html) **CC BY-NC-SA 4.0** (commercial licence on request) | Very active (2026-10) | Dev cross-check only (as now); never ship |
| [madmom](https://github.com/CPJKU/madmom) | CNN key, deep chroma chords, beats, downbeats, onsets | Python/Cython | Partly (online beat tracker) | Code BSD-2-Clause style; **model files CC BY-NC-SA 4.0** (from its LICENSE) | Last push 2026-03, releases rare | Algorithmic parts (DBN) OK in uv; **its trained models are NC** |
| [BTC](https://github.com/jayg996/BTC-ISMIR19) | Bi-directional transformer chords, 25 or 170 chord vocabularies (ISMIR 2019) | Python/PyTorch | No | MIT / MIT (also packaged as [puar-playground/btc-chord](https://huggingface.co/puar-playground/btc-chord), MIT) | Idle since 2020 but small and complete | **uv helper for chords**; best permissive option found |
| [ChordFormer](https://arxiv.org/abs/2502.11840) | Conformer large-vocabulary chords (2025) | Python | No | Code/weights **not found** | Paper | Watch |
| [NNLS Chroma / Chordino](https://github.com/c4dm/nnls-chroma) | Vamp plugin chords | C++ | Yes | **GPL-2.0** | Idle since 2020 | No |
| [Omnizart](https://github.com/Music-and-Culture-Technology-Lab/omnizart) chord module | Harmony transformer | Python/TF | No | MIT | see above | Alternative to BTC |

Cheap in-process fallback: chord templates on our tuned chroma per beat (our beats give the frames), with BTC as the accurate offline path. Basic Pitch notes per bar give a third, independent chord estimate (the LABS §15 pattern).

### 3.4 Tempo, beats, downbeats, groove

| Tool | What | Runtime | Real time | Licence (code / weights) | Maturity | Fit |
|---|---|---|---|---|---|---|
| Our `analyseTempo` | Constant tempo + beat grid + confidence | TS | Could be made causal | Ours | In use | **Keep**; add onset list, deviation from grid, swing ratio |
| [Beat This!](https://github.com/CPJKU/beat_this) | Beats + downbeats without a DBN; SOTA F1 over 18 datasets ([ISMIR 2024](https://arxiv.org/abs/2407.21658)) | Python/PyTorch; ONNX exports; a Rust port [beat-this-rs](https://github.com/danigb/beat-this-rs) (MIT, ONNX models, 1.1.0 on 2026-10-02); a [GGUF](https://huggingface.co/cstr/beat-this-GGUF) (MIT) | Offline (whole-file); small model ~10 MB ONNX | MIT / **MIT** ("code and the published model weights") | Active (2026-05) | **Top pick.** uv helper first; later ONNX Runtime in Node or the page (onnxruntime-web, MIT) |
| [BeatNet](https://github.com/mjhydri/BeatNet) | Online/real-time joint beat, downbeat, meter (CRNN + particle filter) | Python | **Yes** (causal) | CC-BY-4.0 (repo) | Last push 2026-04 | uv option for live-mic beat following; attribution needed |
| [madmom](https://github.com/CPJKU/madmom) | RNN beats/downbeats + DBN | Python | Online mode exists | BSD / **models NC** | see above | No (models NC); Beat This! is better and MIT |
| [all-in-one](https://github.com/mir-aidj/all-in-one) | Beats, downbeats, tempo, **section boundaries and labels** (intro/verse/chorus…) in one model, Harmonix-trained; runs Demucs internally; 10 songs (33 min) in 73 s on their GPU | Python/PyTorch + NATTEN + madmom (DBN) | No | MIT / MIT ([HF card](https://huggingface.co/taejunkim/allinone)) | Last push 2024-05 (stale; NATTEN install is fiddly) | GPU helper for structure; verify it installs on our stack |
| [Essentia](https://github.com/MTG/essentia) RhythmExtractor2013 | Beats/tempo | C++/WASM | Yes | AGPL-3.0 | Active | Dev cross-check only |

### 3.5 Structure and repetition

| Tool | What | Runtime | Real time | Licence (code / weights) | Maturity | Fit |
|---|---|---|---|---|---|---|
| [all-in-one](https://github.com/mir-aidj/all-in-one) | Functional section labels + boundaries | Python/GPU | No | MIT / MIT | see 3.4 | **GPU helper, first choice for labels** |
| [MSAF](https://github.com/urinieto/msaf) | Classic boundary + clustering algorithms (Foote, SF, OLDA, scluster…) | Python | No | MIT | Last push 2026-05 | uv option; or port one self-similarity method to TS |
| [SongFormer](https://github.com/ASLP-lab/SongFormer) | 2025 song structure model | Python/GPU | No | Code CC-BY-4.0; **depends on MuQ (CC-BY-NC weights) and MusicFM** | Active (2026-05) | **No** (NC dependency) |
| Own TS self-similarity | Beat-synchronous chroma + MFCC recurrence matrix, novelty curve, repeats | TS | Near (per bar) | Ours | To build | **Build**: cheap, gives "bars 17–32 repeat 1–16", which feeds loops (LABS §16) and the arranger |

### 3.6 Fingerprinting and similarity ("Shazam")

| Tool | What | Runtime | Real time | Licence | Maturity | Fit |
|---|---|---|---|---|---|---|
| [Chromaprint](https://github.com/acoustid/chromaprint) (`fpcalc`, ffmpeg `chromaprint` muxer) | Compact fingerprint for near-identical audio, duplicates, stream monitoring; not built for noisy mic snippets | C; already in our ffmpeg | Yes | Own code MIT; as a whole **LGPL-2.1** (bundled FFmpeg parts) | Active (2026-07) | **Use via ffmpeg (a separate binary we already run)** for duplicate detection and "is this the same take" |
| [rusty-chromaprint](https://github.com/darksv/rusty-chromaprint) | Rust port of Chromaprint | Rust → could build to WASM | Yes | MIT (crate) | 0.3.0, push 2026-03, "in progress" | Option for a fingerprint in the page |
| [AcoustID service](https://acoustid.org/webservice) | Lookup of released recordings | Web API | — | "Free for non-commercial use only" | Live | **No** for a sellable product; and our library is our own material anyway |
| [audfprint](https://github.com/dpwe/audfprint) | Landmark (Wang/Shazam-style peak pairs) fingerprinting, matches noisy excerpts | Python | Near | MIT | Idle since 2019 | **Algorithm to port to TS**: small, well described, permissive |
| [Dejavu](https://github.com/worldveil/dejavu) | Peak-pair fingerprinting with a database, mic recognition | Python + MySQL/Postgres | Yes | MIT | Idle since 2024-04 | Reference only |
| [Panako](https://github.com/JorenSix/Panako) | Robust to pitch shift and time stretch | Java | Yes | **AGPL-3.0** | Active (2026-09) | GPL-helper only, if pitch/tempo-shifted copy detection is needed |
| [Olaf](https://github.com/JorenSix/Olaf) | Small landmark fingerprinting, runs on microcontrollers and in the browser (WASM) | C | Yes | **AGPL-3.0** | Active (2026-10) | GPL-helper only |
| [Neural Audio Fingerprint](https://github.com/mimbres/neural-audio-fp) | Contrastive neural fingerprint (ICASSP 2021) | Python/TF | Segment-level | MIT (weights: train your own) | Push 2025-08 | Later, if landmarks are not robust enough |
| [GraFPrint](https://github.com/chymaera96/GraFP) | GNN fingerprint (2024–25) | Python/PyTorch | Segment-level | MIT | Push 2025-09 | Later |
| [PeakNetFP](https://github.com/guillemcortes/peaknetfp) | Peak-based neural fingerprint, robust to 50–200 % time stretch ([arXiv 2506.21086](https://arxiv.org/abs/2506.21086)) | Python | Segment-level | **CC BY-NC-SA 4.0** | 2025-12 | **No** (NC) |

Note: the original Shazam landmark patent family is old (early 2000s filings); whether every claim has expired was **not verified**. A permissive re-implementation of a published algorithm for our own private library is low risk, but check before selling.

### 3.7 Loudness and dynamics

| Tool | What | Runtime | Real time | Licence | Maturity | Fit |
|---|---|---|---|---|---|---|
| ffmpeg `ebur128`, `loudnorm`, `drmeter`, `astats`, `aspectralstats` | Integrated/short-term/momentary LUFS, LRA, true peak, DR, crest, per-frame spectral stats | Binary (we spawn it) | Yes (`ebur128` prints momentary values per 100 ms) | ffmpeg build-dependent (LGPL or GPL), used as a separate process | Active | **Already used; extend to time series** (momentary/short-term per 100 ms) |
| [libebur128](https://github.com/jiixyj/libebur128) | Reference R128 library | C | Yes | MIT | Idle since 2023-06 (stable) | Port its K-weighting + gating to TS/WASM for the live meter |
| [pyloudnorm](https://github.com/csteinmetz1/pyloudnorm) | BS.1770 in Python | Python | No | MIT | Push 2026-01 | Cross-check in tests only |
| Own TS | K-weighted LUFS (momentary 400 ms, short-term 3 s), crest factor, RMS envelopes, **ducking depth** (gain dip of a track under the kick, from two envelopes), transient density | TS (page + Node) | Yes | Ours | To build | **Build**: BS.1770 is a two-biquad filter and a gated mean |

### 3.8 Spectrum, timbre and descriptors

| Tool | What | Runtime | Real time | Licence | Maturity | Fit |
|---|---|---|---|---|---|---|
| [Meyda](https://github.com/meyda/meyda) | Real-time features: RMS, ZCR, spectral centroid/flatness/rolloff/spread/skew/kurtosis, MFCC, chroma, loudness (Bark), perceptual sharpness/spread | JS, Web Audio | **Yes** | MIT | Last push 2024-07 (quiet) | Reference or dependency; the formulas are short enough to own in TS beside our FFT |
| [librosa](https://github.com/librosa/librosa) | Full MIR toolkit (CQT, chroma, MFCC, onsets, pYIN, recurrence) | Python | No | ISC | Very active | uv helper and test oracle |
| [timbral_models](https://github.com/AudioCommons/timbral_models) | Perceptual timbre: hardness, depth, brightness, roughness, warmth, sharpness, boominess, reverb | Python | No | Apache-2.0 | Push 2026-07, small | uv helper: gives words a mix note can use ("boomy", "harsh") |
| [Essentia](https://github.com/MTG/essentia) | The richest descriptor set (dissonance, inharmonicity, tristimulus, HPCP…) | C++/WASM | Yes | **AGPL-3.0**; models NC | Active | Dev-only |
| [nnAudio](https://github.com/KinWaiCheuk/nnAudio) | GPU CQT/VQT/mel in PyTorch | Python | — | MIT | Push 2026-05 | Only if a GPU front end is needed |
| ffmpeg `showspectrumpic`, `showcqt` | Spectrogram and CQT pictures | Binary | — | ffmpeg | Active | **Spectrogram PNGs for vision models** at zero install |

Own TS additions worth building: band energies (sub <60, low 60–250, low-mid 250–500, mid 500–2k, presence 2–6k, air >6k), a long-term average spectrum against a reference curve, resonance finder (narrow peaks that persist above the smoothed spectrum), harshness index (2–5 kHz energy relative to the whole), sub-to-low ratio, stereo correlation per band, and masking between two tracks (band overlap of their spectra over time; LABS §21 found the kick masks the bass by ear).

### 3.9 Source separation

| Tool | What | Runtime | Real time | Licence (code / weights) | Maturity | Fit |
|---|---|---|---|---|---|---|
| [HT-Demucs](https://github.com/adefossez/demucs) (`htdemucs`, `htdemucs_ft`, 6-stem) | 4 or 6 stems; `htdemucs_ft` 9.20 dB SDR on MUSDB18-HQ (README) | Python/PyTorch; [demucs.cpp](https://github.com/sevagh/demucs.cpp) (MIT, ggml/Eigen); a WASM demo (archived) | No (several × real time on GPU, **unverified on our card**) | MIT / MIT | Original repo archived; maintained fork adefossez/demucs active (2026-08) | **GPU helper, first stem source** |
| [BS-RoFormer](https://github.com/lucidrains/BS-RoFormer), Mel-RoFormer, SCNet via [ZFTurbo MSST](https://github.com/ZFTurbo/Music-Source-Separation-Training) | Band-split transformers; BS-RoFormer won the SDX23 MSS track and reports 9.80 dB average SDR on MUSDB18HQ without extra data ([arXiv 2309.02612](https://arxiv.org/abs/2309.02612)); MSST lists vocals SDR ~10.9–11.0 for the best community checkpoints | Python/PyTorch | No | Code MIT; **community weights: licence not stated** on the MSST model list | Very active (2026-09) | GPU helper for the best vocal stem; **record each checkpoint's licence or treat as unknown** |
| [python-audio-separator](https://github.com/nomadkaraoke/python-audio-separator) | One CLI over UVR/MDX/RoFormer/Demucs models | Python | No | MIT / per model | Active (2026-10) | Convenient front end for the helper |
| [UVR GUI](https://github.com/Anjok07/ultimatevocalremovergui) | Desktop app | Python | No | MIT / per model | Active | Not needed (GUI) |
| [Open-Unmix](https://github.com/sigsep/open-unmix-pytorch) | Older baseline | Python | Near | MIT / MIT | Push 2024-06 | No: weaker than the above |

### 3.10 Embeddings: text-audio search and similarity

| Tool | What | Runtime | Real time | Licence (code / weights) | Maturity | Fit |
|---|---|---|---|---|---|---|
| [LAION-CLAP](https://github.com/LAION-AI/CLAP) | Joint text-audio space; music checkpoint `music_audioset_epoch_15_esc_90.14` (GTZAN zero-shot 71 % per README) | Python/PyTorch; HF `ClapModel` | Per-clip | Code CC0-1.0; checkpoints on [lukewys/laion_clap](https://huggingface.co/lukewys/laion_clap) CC0-1.0; [laion/larger_clap_music](https://huggingface.co/laion/larger_clap_music) **Apache-2.0** | Push 2025-05 | **Top pick for free local "search by words"**; GPU or CPU helper |
| [Microsoft CLAP](https://github.com/microsoft/CLAP) | CLAP 2022/2023 | Python | Per-clip | Repo MIT (archived); HF weights listed **MS-PL** | Archived | Second choice |
| [CLaMP 3](https://github.com/sanderwood/clamp3) | Retrieval across audio, MIDI, sheet music, 100+ languages | Python | Per-clip | MIT / [MIT](https://huggingface.co/sander-wood/clamp3) | Push 2025-05 | Worth a trial: links audio to our MIDI and notes |
| [MERT](https://github.com/yizhilll/MERT) | Music SSL encoder (95M/330M) | Python | — | Code Apache-2.0; **weights CC-BY-NC-4.0** | 2025 | **No** (NC weights) |
| [MuQ / MuQ-MuLan](https://github.com/tencent-ailab/MuQ) | Strong music SSL encoder + text-music joint model | Python | — | Code MIT; **weights CC-BY-NC-4.0** | 2025-08 | **No** (NC weights) |
| [OMAR-RQ](https://github.com/MTG/omar-rq) | MTG music encoder (330k hours) | Python | — | **Code AGPL-3.0; weights CC BY-NC-SA 4.0** | 2026-04 | **No** |
| [Music2Latent](https://github.com/SonyCSLParis/music2latent) | Consistency autoencoder latents | Python | — | **CC BY-NC 4.0** (repo LICENSE) | 2025-09 | **No** |
| `gemini-embedding-2` (current) | Text/image/audio in one space (LABS §9) | Cloud | — | Paid API | In use | Keep for picture ↔ music; CLAP takes over the free text ↔ audio path |

Pattern to note: most of the strongest 2025–26 music encoders ship **non-commercial weights**. CLAP (CC0/Apache) and CLaMP 3 (MIT) are the permissive ones found.

### 3.11 Audio-language models that can describe music locally

All need the RTX 3060 (12 GB) and compete with Qwen3.5-9B (~7 GB) for VRAM: run one at a time.

| Model | What | Runtime on our PC | Licence (weights) | Evidence | Fit |
|---|---|---|---|---|---|
| [Qwen2.5-Omni-7B](https://huggingface.co/Qwen/Qwen2.5-Omni-7B) | Audio + vision + text in | **llama.cpp mtmd supports it** ([multimodal.md](https://github.com/ggml-org/llama.cpp/blob/master/docs/multimodal.md)), GGUF at [ggml-org](https://huggingface.co/ggml-org/Qwen2.5-Omni-7B-GGUF); fits 12 GB at Q4 (**unverified here**) | **Apache-2.0** (HF `license_name`) | MMAU overall ~71.5 % reported in search results (**unverified against the paper**) | **First trial**: same server, same OpenAI-style API as the L track |
| Qwen2.5-Omni-3B | Smaller sibling | llama.cpp | **Qwen Research licence** (non-commercial) | — | **No** |
| [Qwen3-Omni-30B-A3B](https://github.com/QwenLM/Qwen3-Omni) (Instruct, Thinking, **Captioner**) | Strong audio/music understanding; the Captioner writes detailed audio captions | llama.cpp supports it; Q4_K_M GGUF is **18.6 GB** + 1.3 GB mmproj, so it only runs with MoE offload to our 15 GB RAM: **tight, unverified** | Apache-2.0 | Qwen reports SOTA on many audio benchmarks (not re-checked) | Later, if RAM allows; the Captioner is the most interesting for "describe this take" |
| [Gemma 4 E4B / E2B](https://huggingface.co/google/gemma-4-E4B-it) | Text + vision + audio (USM conformer encoder) | llama.cpp mixed-modality list; Q4_0 4.6 GB + 0.6 GB mmproj | **Apache-2.0** | The audio encoder is speech-oriented; **music quality unverified** | Cheap second trial; could even run beside Qwen3.5 |
| [Qwen2-Audio-7B-Instruct](https://huggingface.co/Qwen/Qwen2-Audio-7B-Instruct) | Audio chat | Transformers only; llama.cpp ships **no** GGUF "due to poor performance" | Apache-2.0 | MMAU music 56.3 % (test-mini, per search results) | No: Qwen2.5-Omni supersedes it |
| [MiDashengLM-7B](https://github.com/xiaomi-research/dasheng-lm) | General audio captions incl. music; 4-bit GPTQ variant | Transformers/vLLM (GPU) | Apache-2.0 ("research and commercial") | MusicQA and MuChoMusic evals in repo | Option for captions; not in llama.cpp |
| [Kimi-Audio-7B](https://github.com/MoonshotAI/Kimi-Audio) | Audio understanding + generation | Transformers (GPU); 12 GB fit **unverified** | MIT (HF), code Apache-2.0/MIT | — | Option |
| [Step-Audio 2 mini](https://github.com/stepfun-ai/Step-Audio2) | Audio LLM | Transformers | Apache-2.0 | — | Option |
| [Voxtral Mini 3B](https://huggingface.co/mistralai/Voxtral-Mini-3B-2507), [Ultravox 0.5](https://huggingface.co/fixie-ai/ultravox-v0_5-llama-3_2-1b), Qwen3-ASR | Speech-focused | llama.cpp | Apache-2.0 / MIT / Apache-2.0 | Speech | Lyrics/voice notes only, not music |
| [Music Flamingo](https://huggingface.co/nvidia/music-flamingo-hf), [Audio Flamingo 3](https://github.com/NVIDIA/audio-flamingo) | Best music-specific open LALMs (theory, structure, 15-minute tracks) | Transformers; community GGUFs exist | **Non-commercial** (NVIDIA OneWay Noncommercial; AF2/AF3 also under the Qwen Research licence) | AF3 MMAU music ~74.5 % (search results) | **No** for shipping; personal experiments only |
| [MU-LLaMA](https://github.com/shansongliu/MU-LLaMA) | Music QA (MERT + LLaMA) | Python | **GPL-3.0** code, MERT NC inside | Older | No |
| [SALMONN](https://github.com/bytedance/SALMONN) | Speech/audio/music LLM | Python | Code Apache-2.0; weights build on Vicuna/LLaMA (**licence chain unverified**) | Older | No |
| [LTU](https://github.com/YuanGongND/ltu) | Listen, Think, Understand | Python | No licence file found | Idle since 2024-04 | No |

Key point: these models still guess numbers (LABS §5 and §14 found the same of Gemini). They are for qualities ("the snare is buried", "sounds like a lo-fi bed"); every number in their prompt comes from our report, and their own numbers are dropped.

### 3.12 Browser and real-time stacks

| Option | What | Licence | Fit |
|---|---|---|---|
| Our TS DSP + `sing/` + the engine's shared-memory meters | FFT, chroma, MPM, onset flux; runs in an AudioWorklet or a Worker | Ours | **Base of the live path** (mic or engine output) |
| [Meyda](https://github.com/meyda/meyda) | Real-time descriptors | MIT | Use or crib formulas |
| [onnxruntime-web](https://github.com/microsoft/onnxruntime) | Run small ONNX models (Beat This! small ~10 MB, Basic Pitch, a CLAP audio tower) in the page | MIT | Later, for in-page models |
| [transformers.js](https://github.com/huggingface/transformers.js) | HF models in the browser (includes CLAP pipelines, **unverified for the music checkpoint**) | Apache-2.0 | Option for CLAP text→audio in the page |
| [essentia.js](https://github.com/MTG/essentia.js) | Essentia in WASM | **AGPL-3.0** | No (dev only, as now) |
| [aubiojs](https://github.com/qiuxiang/aubiojs) | aubio in WASM | wrapper MIT, aubio **GPL-3.0** | No |
| [Olaf](https://github.com/JorenSix/Olaf) WASM | Browser fingerprinting | **AGPL-3.0** | No |

### 3.13 Existing "AI listening" projects and MCP servers

| Project | What | Licence | Take-away |
|---|---|---|---|
| [beatlyzer](https://github.com/Profazia/beatlyzer) | MCP: `analyze_audio` (JSON schema `beatlyzer.analysis/v1`), `describe_audio` (prose), `visualize_audio` (4-panel PNG: waveform, loudness with events, brightness, mel spectrogram); librosa + heuristics | MIT | Same three-layer idea we want: JSON, prose, picture |
| [music-perception-mcp](https://github.com/AnqiPinku/music-perception-mcp) | "The ears of a DAW-control agent": `analyze_audio`, `measure_loudness`, `listen_subjective` (Gemini); separates deterministic facts from opinions; all-permissive pip deps | No licence file (GitHub shows none) | Confirms our DSP/judge split; do not copy code (no licence) |
| [mcp-music-analysis](https://github.com/hugohow/mcp-music-analysis) | librosa tempo, chroma, beats + whisper | MIT | Thin wrapper |
| IRCAM Amplify MCP | Cloud API: genre, mood, tempo, key, instruments | Commercial service | Not local |

None found combines live input, fingerprinting, A/B diff and a song-aware timeline; that combination, tied to our song model (`inspect_region` says what *should* play, the report says what *does*), is the distinctive part.

## 4. Recommended architecture

### 4.1 Three tiers

1. **In-process TypeScript (page and Node, real time).** A new `packages/listen` (pure, no DOM, like `sing/`) built on the FFT in `analysis/src/dsp.ts`: framewise descriptors (RMS, crest, band energies, centroid, flatness, rolloff, flux), K-weighted momentary/short-term LUFS, onsets, MPM pitch with cents (from `sing/`), tuned chroma per beat with template chords, key over time, tempo/beat grid with timing deviation and swing, a beat-synchronous self-similarity matrix (repeats, novelty boundaries), landmark fingerprints, and the A/B diff. The same code runs over a file in Node, over the engine's output tap in the page, and over a microphone `MediaStream` in an AudioWorklet. Live mode keeps rolling windows (100 ms meters, 3 s short-term, 8-bar summaries).
2. **uv Python helper (offline, CPU or GPU, optional).** One `listen-helper` venv, called like `python.ts` calls Basic Pitch and PyMusicLooper, each tool failing with a clear message when absent: Beat This! (beats/downbeats), BTC (chords), all-in-one (section labels), timbral_models (perceptual timbre words), librosa (oracle in tests), Basic Pitch (already there), LAION-CLAP `larger_clap_music` (embeddings). One JSON in, one JSON out per call, cached per asset and tool version in the asset's `meta`.
3. **GPU jobs on the RTX 3060 (offline, one at a time).** HT-Demucs (and, with recorded licences, a RoFormer vocal model) for stems, then tier 1 and 2 per stem; CLAP embeddings for the whole library; an audio-LLM (Qwen2.5-Omni-7B GGUF on the existing llama.cpp build) for qualities. These go through the cancellable child-process render jobs from DK2 lane A (P1.2), and swap with Qwen3.5-9B rather than sharing VRAM.

GPL/AGPL tools (Panako, Olaf, aubio, YourMT3) are not needed for the plan; if one is ever wanted it goes in a `packages/listen-gpl` helper process.

### 4.2 The report

One schema, `listen.report/v1`, versioned, every field with its unit and its source:

- `summary`: duration, LUFS-I, LRA, true peak, crest, tempo (+ confidence, half/double candidates), key (+ confidence, the two estimates and whether they agree), meter, tuning in cents, band balance vs a reference curve, stereo width, flags (clipping, DC, tail, mono issues).
- `timeline`: per bar (and per beat on request): section label, chord, key, LUFS-S, band energies, onset density, pitch range, events ("drop at 32.0 s, +8 LU", "vocal 18 cents flat bars 9–12", "kick and bass overlap 55–90 Hz").
- `stems` (when separated): the same blocks per stem.
- `matches`: fingerprint hits (asset id, offset, score) and nearest embeddings.
- `diff` (A/B): per-bar deltas of every series with the biggest changes ranked.
- `provenance`: tool, version, licence and parameters for each block; `measured` vs `judged` kept apart (the music-perception-mcp pattern).

Shapes for the two listeners:
- **Claude (MCP + CLI):** `listen_take(id | path, detail)`, `listen_region(song, from, to)` (render then listen, beside `inspect_region` so Claude can compare intent with result), `listen_diff(a, b)`, `identify(id | path | live seconds)`, `listen_live(ms)` (extends `synth_live_observe` from peak/RMS to the full live block), `spectrogram(id, from, to)` returning a PNG. The default reply is the summary plus a ranked list of findings; the full timeline is a resource fetched on demand, so the context stays small. All free; none spends (the spend rules stay as they are).
- **Qwen (L track):** a compact text rendering of the same report (one line per bar, fixed column order) inside its 8k context, plus optionally a `showspectrumpic`/`showcqt` PNG with labelled bars through its vision input. Its answers are schema-constrained as in §7.12; numbers it returns are discarded unless they quote the report.

### 4.3 The Shazam-like index

- **Exact and near-exact:** Chromaprint through our ffmpeg (`-f chromaprint`) for every asset and render; stored in SQLite; finds duplicates, re-exports and "this export is take X".
- **Excerpts, noisy and live:** our own landmark fingerprints (spectral peak pairs hashed as (f1, f2, Δt), audfprint/Wang style, MIT-licensed reference) in a SQLite hash table; a 5–10 s microphone or region snippet returns asset id, offset and score. Peaks come from the same STFT as tier 1.
- **Similar, not identical:** CLAP embeddings (free, local) for "sounds like" and word search, beside the existing Gemini embeddings for picture ↔ music.
- **Copy check for generations:** a Lyria take is fingerprinted against the library (and any reference tracks the user adds) to flag accidental near-copies; melody-level similarity can use Basic Pitch notes compared as interval sequences.

## 5. Fine-tuning a small local model

**Short answer:** yes, for models up to about 4–5B on this PC; **not** for the Qwen3.5-9B we serve today. Fine-tuning comes after a measured baseline (grammar-constrained decoding plus a few examples, no training), and only where that baseline fails.

### 5.1 What fits on an RTX 3060 (12 GB) with Unsloth

| Base model | Method | VRAM to train (Unsloth's figures) | Fits 12 GB? | Audio in? | Weights licence |
|---|---|---|---|---|---|
| Qwen3.5-9B (our L-track model) | bf16 LoRA | 22 GB ([Qwen3.5 fine-tune guide](https://unsloth.ai/docs/models/qwen3.5/fine-tune.md)) | **No** | No | Apache-2.0 |
| Qwen3.5-9B | QLoRA 4-bit | ~6.5 GB for a generic 9B ([requirements table](https://unsloth.ai/docs/get-started/fine-tuning-for-beginners/unsloth-requirements)) | Would fit, but Unsloth says: "It is not recommended to do QLoRA (4-bit) training on the Qwen3.5 models … due to higher than normal quantization differences" | No | Apache-2.0 |
| **Qwen3.5-4B** | bf16 LoRA | 10 GB | **Yes, tight** (batch 1–2, short sequences) | No (has vision; Unsloth has a [4B vision notebook](https://github.com/unslothai/notebooks/blob/main/nb/Qwen3_5_(4B)_Vision.ipynb)) | Apache-2.0 |
| Qwen3.5-2B / 0.8B | bf16 LoRA | 5 GB / 3 GB | Yes | No | Apache-2.0 |
| **Gemma 4 E4B** | QLoRA | 10 GB ("E4B requires 10GB VRAM"; LoRA needs 17 GB) ([Gemma 4 training guide](https://unsloth.ai/docs/models/gemma-4/train.md)) | **Yes, tight** | **Yes** (Unsloth: "supports all vision, text, audio and RL fine-tuning for Gemma 4"; audio clips up to 30 s) | Apache-2.0 |
| Gemma 4 E2B | LoRA | 8–10 GB | Yes | Yes | Apache-2.0 |
| Qwen2.5-Omni-7B, Qwen3-Omni | — | No Unsloth notebook found; Qwen3-Omni is far too big | No (**unverified** for Omni-7B) | Yes | Apache-2.0 |
| Whisper, EmbeddingGemma-2 audio | LoRA | Notebooks exist (`Whisper.ipynb`, `EmbeddingGemma2_(300M)-Audio.ipynb`) | Yes | Speech / audio embeddings | — |

Unsloth's own audio-LLM notebooks are Gemma 3n and Gemma 4 (`Gemma4_(E2B)-Audio`, `Gemma4_(E4B)-Audio`, `Gemma4_(12B)_Audio`, `Gemma3N_(4B)-Audio`). The E4B audio notebook is a German speech-to-text example: 3,000 clips at 16 kHz in Gemma's chat format (system / user with `<|audio|>` / model), `SFTTrainer` from TRL with `UnslothVisionDataCollator`, batch 2 × accumulation 4, sized for a free 16 GB Colab T4. Swapping "transcribe this" for "describe this bar" or "answer from this report" is the same recipe. 15 GB of system RAM is enough for 4B-class training; merging and GGUF export of a 4B model in 16-bit (~8 GB) should fit, the 9B would not comfortably (**unverified**).

### 5.2 What to train, and the data we can make ourselves

The studio can label its own data: the engine renders audio from a song whose notes, chords, tempo, sections and parameters are known exactly, DSP measures the result, and `validateSong` checks any command JSON. No hand labelling and no money (renders are local; no Lyria).

| Job | Model | Inputs → output | Free labels from | Starting size (estimate) |
|---|---|---|---|---|
| (b1) Words → routing/cable commands | Qwen3.5-4B text (or 2B) | plain request + a compact song summary (`inspect.ts`) → DK1c command envelope JSON | Generate commands programmatically from random valid songs, then write the request in words (templates, and the 9B or Claude paraphrasing, reviewed); every target passes `validateSong` and a replay | 1,000–3,000 pairs |
| (b2) Preset naming and drafting | Qwen3.5-4B text | module spec (+ measured descriptors of a render of the patch) → name, tags, a parameter set | Existing factory Sounds and lane-P presets; measured brightness, envelope and band balance make the name honest | 300–1,000 |
| (b3) Lyria prompt drafting and lint | Qwen3.5-4B text | brief → prompt that passes `studio lint` | Presets YAML, the prompt package's lint rules, past takes' asked-vs-measured verdicts | 500–1,500 |
| (a1) Report → answer | Qwen3.5-4B text | `listen.report/v1` text + a question → grounded answer that quotes the report | Questions generated from the report's own fields ("which bars are loudest?", "is the bass masked?") with answers computed from the numbers | 2,000–5,000 |
| (a2) Spectrogram → description | Qwen3.5-4B vision | labelled `showcqt` PNG + report → description | Render known songs; the description is templated from the song and the measurements | 1,000–3,000 |
| (a3) Audio → description | Gemma 4 E4B audio | ≤30 s clip (+ report text) → qualities in words, numbers copied from the report | Engine renders of known songs and Sounds with controlled changes (filter opened, kick louder, swing added), described from the change; the user's own notes on takes as gold | 2,000–5,000 clips |

Risks in the data: synthetic data teaches the synthetic distribution (our engine's sounds, not Lyria's or real mixes), so hold out Lyria takes and real recordings for evaluation; and paraphrases written by Claude or Gemini must be allowed by those providers' terms for training a model (**check before using them**; templates and the user's own words avoid the question).

### 5.3 Time, evaluation and tooling

- **Time (rough, unverified on our card):** a 4B LoRA on 2,000 short examples (≤1k tokens), 1–3 epochs, is on the order of tens of minutes to a couple of hours on a 3060; audio adds the encoder pass and longer sequences, so budget several hours for 3,000 clips. Measure with `max_steps=60` first, as the notebooks do.
- **Evaluation (before and after, same held-out set):** for commands, exact-match and validity rate (`validateSong` passes, the replayed song equals the target) against the untrained 9B with grammar and few-shot; for listening, "numbers quoted correctly" (every number in the answer must appear in the report: an automatic check), plus a blind A/B by the user on 30–50 held-out takes. A fine-tune that does not beat the untrained baseline is dropped.
- **Tooling:** [Unsloth](https://github.com/unslothai/unsloth) core (Apache-2.0; its optional Studio UI is AGPL-3.0, and the [notebooks repo](https://github.com/unslothai/notebooks) is LGPL-3.0; we would use the Python package only), [TRL](https://github.com/huggingface/trl) `SFTTrainer` (Apache-2.0), [PEFT](https://github.com/huggingface/peft) LoRA adapters (Apache-2.0), [datasets](https://github.com/huggingface/datasets) for the local JSONL/audio sets (Apache-2.0), [huggingface_hub](https://github.com/huggingface/huggingface_hub) to download bases (Apache-2.0; keep adapters and datasets local or in a private repo; never upload family audio). Export with `model.save_pretrained_gguf(dir, tokenizer, quantization_method="q4_k_m")` and serve with the existing llama.cpp build. llama.cpp can also load a LoRA adapter converted to GGUF beside an unchanged base (`--lora`), so one base can carry several small task adapters; whether a fine-tuned Gemma 4 audio projector (`mmproj`) exports cleanly is **unverified**.
- **Where it runs:** a uv venv outside the shipped code (like the L-track server), as a GPU job that stops the inference server while it trains (VRAM). Trained adapters are model weights: record their base licence (Apache-2.0 for Qwen3.5 and Gemma 4) and their data sources.

## 6. Phased build plan

| Phase | What | Value | Size |
|---|---|---|---|
| **AL0: the report from what we have** | `listen.report/v1` from existing `analyze()`, `releaseReport`, plus ffmpeg momentary/short-term LUFS series and `aspectralstats` per bar; `studio listen <id>` and MCP `listen_take`; a spectrogram PNG via `showspectrumpic` | Claude gets a timeline today, at no new install | Small |
| **AL1: TS descriptors and A/B** | `packages/listen`: band energies, crest, onsets, timing deviation and swing, chord templates on per-beat chroma, key over time, self-similarity repeats; `listen_diff`; `listen_region` beside `inspect_region` | Mix feedback and "did my change do what I meant" | Medium |
| **AL2: fingerprints** | Chromaprint via ffmpeg for all assets; TS landmark index; `identify` | Duplicate and copy detection, "which take is this" | Small–medium |
| **AL3: live ears** | The tier-1 code in an AudioWorklet over the mic and the engine tap; tuner (note + cents), live LUFS, tempo follow, live identify; `listen_live` | Real-time listening for Claude and the page | Medium |
| **AL4: uv helper** | Beat This! (downbeats), BTC (chords), all-in-one (sections), timbral_models, CLAP; cached in asset meta | Accurate downbeats, chords, section labels; free word search | Medium |
| **AL5: stems** | HT-Demucs job; per-stem reports; per-stem Basic Pitch and MPM | Transcription of mixes, per-instrument mix notes | Medium |
| **AL6: a local model that hears** | Qwen2.5-Omni-7B (then Gemma 4 E4B, maybe Qwen3-Omni Captioner) on the L-track server; report + audio + spectrogram in, schema-constrained qualities out | Free, offline "describe and judge" beside Gemini | Medium; after L1 |
| **FT0: baselines and eval sets** | Held-out eval sets for commands (L2), report Q&A and descriptions; score the untrained 9B with grammar + few-shot | Tells us whether fine-tuning is needed at all | Small; with L2 |
| **FT1: text adapter** | Qwen3.5-4B bf16 LoRA on generated command pairs (b1), then presets and prompts (b2, b3); GGUF or `--lora` on llama.cpp | A faster, smaller copilot if it beats the 9B baseline | Medium; after FT0 |
| **FT2: listening adapter** | Qwen3.5-4B on report Q&A (a1) and spectrogram descriptions (a2); Gemma 4 E4B QLoRA on engine-rendered clips (a3) | A local listener tuned to our report and our sounds | Medium–large; after AL1 and AL6 |

AL0 is the smallest step that gives value: it is mostly reshaping numbers we already measure into a timeline Claude can read.

Proof per phase, following the repo's rules: synthetic fixtures with known answers (a click track at a set tempo and swing, a sine at a set cents offset, a chord progression rendered by our own synths, a take and its re-export for fingerprints), structural tests rather than pinned measured numbers, and librosa/essentia only as dev oracles.

## 7. Licence risks and red flags

- **Non-commercial weights are the main trap.** Red: MERT, MuQ, MuQ-MuLan (CC-BY-NC-4.0); OMAR-RQ (CC BY-NC-SA 4.0, code AGPL); Music2Latent (CC BY-NC 4.0); Essentia models (CC BY-NC-SA 4.0; one Essentia page says BY-NC-ND); madmom's model files (CC BY-NC-SA 4.0); PeakNetFP (CC BY-NC-SA 4.0); Music Flamingo / Audio Flamingo (NVIDIA non-commercial, plus the Qwen Research licence); Qwen2.5-Omni-3B (Qwen Research); MuScriptor (CC-BY-NC per card); SongFormer (CC-BY-4.0 code, but it loads MuQ).
- **Copyleft code:** Essentia/essentia.js (AGPL-3.0, dev-only as now), Panako and Olaf (AGPL-3.0), aubio and aubiojs (GPL-3.0), pitchfinder (GPL-3.0), YourMT3 (GPL-3.0), MU-LLaMA (GPL-3.0), Chordino (GPL-2.0), audiowaveform (GPL-3.0). PESTO is LGPL-3.0 (fine as a helper). Chromaprint is LGPL-2.1 as a whole; we use it only through the ffmpeg binary we already spawn.
- **Unknown or unstated:** community RoFormer/MDX checkpoints (MSST lists no licences); all-in-one's weights (HF card says MIT, but they were trained on Harmonix annotations; fine for weights, **verify**); music-perception-mcp and LTU (no licence file); Omnizart's downloaded checkpoints.
- **Services:** AcoustID is free for non-commercial use only.
- **Attribution:** BeatNet is CC-BY-4.0 code (attribution required); Microsoft CLAP weights are MS-PL.
- **Training-data caveats:** Beat This! says some training audio is copyrighted or under limited CC licences while code and weights are MIT; LAION-CLAP was trained on LAION-Audio-630K and AudioSet. These do not change the weight licence but are worth recording in the licence audit.
- **Fine-tuning:** Unsloth core is Apache-2.0 but its Studio UI is AGPL-3.0 and its notebooks LGPL-3.0 (use the package, do not vendor the UI or notebooks); base weights Qwen3.5 and Gemma 4 are Apache-2.0, but any base with NC weights (Music Flamingo, MuQ-based models) would make the adapter NC too; training on text written by a cloud model depends on that provider's terms (**unverified**); Qwen3.5-9B cannot be fine-tuned properly on 12 GB (bf16 LoRA needs 22 GB; QLoRA is advised against), so a "fine-tuned 9B" is not on offer.
- Each tier-2/3 tool should record its code and weight licence in the report's `provenance`, and the sellable licence audit (`packages/cli/src/licence-audit.ts`) should learn about helper venvs before any of this ships.

## 8. Open questions

1. Does Qwen2.5-Omni-7B (Q4 GGUF) hear music well enough on our card to beat "report + Qwen3.5-9B reading text"? Needs a blind test on our own takes against the DSP facts and the user's ear.
2. Can Qwen3-Omni-30B-A3B run at all with 12 GB VRAM and 15 GB RAM (18.6 GB Q4 + mmproj + KV cache, beside Chrome)? Probably not comfortably; measure before planning on it.
3. Live microphone on which device: the PC page only, or also the phone (LABS §18–§19: few WASM memories, tight deadlines)? Tier 1 should be cheap enough, but the phone budget needs measuring.
4. Report granularity for Claude: per bar by default, per beat on request? How many findings before the context cost outweighs the value?
5. Reference tracks: will the user import commercial songs for reference-track analysis? If so, they stay local, indexed in place like sample packs, never committed.
6. Chords: is BTC (2019) good enough on generated electronic music, or is a chroma-template baseline plus Basic Pitch notes as good in practice? Needs a small labelled set from our own songs (we know the true chords of Synth songs, which is a free ground truth).
7. Do we want pitch- and tempo-shifted copy detection (Panako's strength)? If yes, either accept an AGPL helper or design shift-invariant landmarks ourselves.
8. Licence of community separation checkpoints: accept HT-Demucs (MIT) only, or audit specific RoFormer checkpoints one by one?
9. Should the live-listening path ever feed the patch bay (for example a detected pitch or onset as a modulation source)? It would be a new cable source type and touches the schema, which only the coordinator changes.
