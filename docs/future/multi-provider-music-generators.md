# Future idea: more music generators than Lyria (Suno, Udio, ElevenLabs, Stable Audio)

Written 2026-09-29 for a future build cycle, after the Synth plan (M2a to M12) is done. Nothing here is built. Sources are listed at the end. Anything I could not confirm is marked UNVERIFIED.

## 0. Phase 0 check (2026-10-13, coordinator, $0)

Official pages read on 2026-10-13; secondary sources marked.

| Question | Finding |
|---|---|
| **Suno API** | Still none. In July 2026 Suno's CPO said it will "start with a curated group of partners"; applications through an intake form linked from his LinkedIn post; it wants "experiences generative music makes possible for the first time". No docs, keys, prices, terms or date. Suno has a licence deal with Warner only; UMG and Sony cases are still open. **Verdict: wait.** |
| **Udio** | Unchanged: no API, downloads off since the UMG settlement. Not usable. |
| **ElevenLabs price** | Music API **$0.15 a minute** on every paid tier (official API pricing page). Free plan: no downloads, no streaming, personal use only. |
| **ElevenLabs compose** | `music_length_ms` **3,000 to 600,000 ms** (exact length); `composition_plan` (sections) or `prompt`; models `music_v1`, `music_v2`, `music_v2_5`; `force_instrumental`; `seed` (not exactly reproducible); PCM output; `store_for_inpainting` must be set **at generation**, so only ElevenLabs songs can be repaired later, never a Lyria take. |
| **ElevenLabs stems** | `separate-stems` takes **any uploaded audio file** and returns a ZIP of stems, so existing Lyria takes can be split. 2, 4 or 6 stems at 0.5× or 1× the generation cost (secondary sources; the official page names no price). |
| **ElevenLabs rights** | "You retain any and all rights in and to your Input and Output." Starter: commercial use but attribution ("Eleven Music") and no streaming distribution; Creator and up: streaming allowed with the platforms' AI disclosure; film, TV, radio and studio games need Enterprise. |
| **ElevenLabs privacy** | No zero-retention or training statement found in the music docs or terms: **unknown**. Uploads are copyright-screened. Rule until known: no family media and no user voice to ElevenLabs. |
| **Stable Audio 2.5** | Stability's own price update: text-to-audio and audio-to-audio 20 credits = **$0.20 a generation** (Aug 2025); a 2026 recheck of the platform page failed to load. |

## 0b. Local trial (2026-10-13, coordinator, $0): ACE-Step 1.5, MiniMax Music 3, Demucs

Installed in `../ai-music/` (one venv each, `install.sh`; trial scripts in `trial/`), run on the RTX 3060 (12 GB) one at a time, each under `systemd-run --user --scope -p MemoryMax=...`. Renders in `~/Downloads/music-trial-2026-10-13/`. Same prompts as three existing Lyria takes, plus a 60 s psytrance brief. Tempo and key measured with `studio listen` (our DSP).

| Prompt | Asked | ACE-Step 1.5 (turbo, 1.7B LM) | MiniMax Music 3 (4-bit nf4) |
|---|---|---|---|
| Psy lead | 145 BPM | 145 BPM | 171.5 BPM |
| Acid line | 145 BPM, A minor | 96 BPM, A minor | 73.9 BPM, F minor |
| Ambient neoclassical | 76 BPM, C major | 76.2 BPM, C major | 46.7 BPM, B major |
| Psytrance, 60 s | 145 BPM, F# minor | 145 BPM, F# minor, 60.0 s exact | 84.8 BPM, G# major |
| Time for 60 s | | 25 s (load 5 min the first time) | 4.6 min (load 2 to 3.5 min) |

- **ACE-Step 1.5** (MIT): follows tempo, key and length; "isn't bad" by the user's ear. Repaint of 24 to 32 s changed only that region, but the rest is re-decoded (difference about 19 dB under the music), not bit-identical. Text-to-music, repaint, cover, 10 s to 10 min.
- **MiniMax Music 3** (community licence: show "MiniMax-Music3" in a commercial product; a deal above $20M a year): ignores tempo and key; sounds good but "super chill, not psytrance at all" (the user). It added a voice despite `[Instrumental]`. **Spoken quotes: good** (the user); they need a strict "voice only, no background music" prompt. Atmosphere: one of two good; pads: pass. Fits 12 GB only in 4-bit: the 8B language model and the transformer in bitsandbytes nf4 load straight to the GPU (10.0 GB after load, 11.0 GB peak); the official low-VRAM path parks 17 GB of weights in RAM and would not fit 15 GB. The download is 27 GB when only the pipeline's folders are fetched (`qwen_7B`, `flowmatching_vae.pth` and `dav.pth` are the original repo's copies, unused by the diffusers pipeline; 48 GB with them).
- **Demucs** (MIT, `htdemucs_ft`): "a good job" (the user). 4 stems in about 20 to 25 s per track, under 3 GB RAM; stems sum back to the mix within 18 to 32 dB SDR. The 6-stem model sums back worse (15 to 18 dB). Its vocal stem isolates a MiniMax quote.
- **Lyria RealTime's "stems" are not stems:** the full, bass-and-drums and no-bass-no-drums takes are three separate performances of one prompt (they do not sum: -4.4 dB SDR), so Demucs is the only way to stems of a take.

**Roles so far:** Lyria for genre character; ACE-Step for free, local, on-grid parts at exact length and repairs; MiniMax for spoken vocal samples; Demucs for stems of anything. Integration into the studio: the user's brainstorm (next).

## 1. The idea in one paragraph

The user pasted a chatbot conversation into `/storage/emulated/0/idea.txt`. It says Lyria 3 has "alternatives": "Suno AI and Udio for full-song vocal creation, and ElevenLabs Music for commercial, license-clean production", plus "Stable Audio (v3)" for "instrumental background beds, loops, and custom sound design" and "Sonilo" for "background tracks matched to an exact second-count duration". It then says Suno and Udio have no official API keys, but "you can absolutely use these exact models inside Claude Code or Codex by using third-party API aggregators combined with ... MCP". It suggests Apiframe, Sunor or AIMLAPI, or a free local proxy that reuses "your personal session cookie". The musician's real idea is: **let the studio make music with more than one generator, so each job gets the best engine, and the results land in the same library, the same DAW and the same ledger.** The chat text is a pasted chatbot answer ("AI can make mistakes"). Its prices and claims are not verified, and some parts are risky (section 6).

## 2. Why it could be a game changer

Lyria is one voice. Today it has known limits (LABS 3 to 7, PLAN roadmap): no exact length, no grid, no stems, text and images only as input, weak adherence. Other engines are strong exactly where Lyria is weak:

| What you want | Lyria today | What another engine may give |
|---|---|---|
| Fix one bad part of a good take | Not possible, generate again | ElevenLabs "inpainting" edits a section; Stable Audio 2.5 inpaints a time range |
| Make music from your own audio | Not possible (text and images only) | Stable Audio 2.5 accepts audio-to-audio and inpainting |
| Stems (drums, bass, other, vocals) | Not possible (LABS 7) | ElevenLabs stem separation API (2 or 4 stems); Suno and Udio have stems only inside their apps |
| Exact length | Not controllable (LABS 4) | ElevenLabs takes 3 s to 10 min; Stable Audio up to 3 min; Sonilo claims exact seconds (UNVERIFIED) |
| Sung vocal songs | Lyria 3 has vocals | Suno and Udio are known for this, but see section 6 |
| A section plan you control | Text only | ElevenLabs "composition plan": JSON with sections, styles, lengths |

Musical value for this studio:
- **Second opinion per idea.** Same brief, two engines, the judge and DSP compare them. The studio already has this loop for Lyria takes.
- **Repair instead of retake.** Inpainting fixes the 4 bad bars without losing the good 60 seconds. This answers the biggest complaint in LABS 3 to 5.
- **Real stems for the DAW.** Stems become audio blocks on the Synth playlist (M8). Today Lyria takes are one flat block.
- **Vocals and lyrics** for the Arrivals story and demos, if a legal route exists.
- **Grid-exact parts stay local** (kick, bass). Cloud engines fill the textures. This matches the hybrid in PLAN.

## 3. Feasibility on this phone and stack

### 3.1 What already exists to build on
| Need | Existing piece |
|---|---|
| A list of models with price, length, formats, vocals | `MODELS` in `packages/core/src/models.ts` (`ModelId` is a closed union of Lyria ids, `kind` is clip/pro/realtime) |
| Reality check against the live API | `discoverModels()` in `packages/core/src/discover.ts` (LABS 1) |
| One gate for all paid calls, reservation, unknown price blocks | `billedCall()` in `packages/core/src/ledger.ts`; dated prices in `packages/core/src/prices.ts` |
| Generate, safety-filter rewrite, fallback | `generate.ts` in core and `generateSmart` in `packages/prompt` |
| Library with provenance | `addAsset()` in `packages/core/src/library.ts`; `kind` includes "derived" |
| Measure key, BPM, loudness; judge; describe; loops; audio to MIDI | `packages/analysis`, `packages/labs`, Basic Pitch helper |
| CLI and MCP with `confirm` | `packages/cli`, `packages/mcp` (`generate_music`) |

### 3.2 What is missing
1. **A provider layer.** Today "model" means "a Lyria model". We need `provider + model + capabilities` (text-to-music, inpaint, audio input, stems, vocals, exact length, needs-consent-for-audio).
2. **Provider adapters**, one small file each, all behind `billedCall()`.
3. **Provenance per provider.** `library.ts` writes `watermark: "SynthID (Google)"` for every asset. That is only true for Lyria. It must become a per-provider field, plus licence terms and the date checked.
4. **A privacy row per provider** in the LABS endpoint table (`store:false` does not exist outside Google).
5. **Stem assets** in the song model (M2a assets and takes) so a take can own child assets.

### 3.3 Best approach: adapters inside the studio, not extra MCP servers
The chat suggests adding third-party music MCP servers to Claude Code. Do not do that for the studio.
- An outside MCP server bypasses the ledger, the daily budget, the confirm rule and the privacy table. It would break the rule "never spend without the user's click".
- The studio already IS an MCP server (`creation-studio`). Providers become **adapters behind it**, so Claude and Codex use one tool (`generate_music` with a `provider` field) and every call is ledgered.
- All heavy work is in the cloud. The phone only sends an HTTPS request and downloads a file. Memory cost is near zero. This idea fits the 3.5 GB limit far better than any local model.

### 3.4 Provider by provider (honest status)
| Engine | Official API? | Verdict |
|---|---|---|
| **ElevenLabs Music** | Yes: compose, composition plan (free, rate-limited), stem separation, inpainting. About $0.15 per minute in Sep 2026 (from blogs, UNVERIFIED, check the price page). Commercial use from the $6 Starter plan; film, TV and big games need Enterprise. Zero-retention mode is Enterprise only. Trained on licensed music. | **Best first extra provider.** Official, licensed, has the editing features we lack. |
| **Stable Audio 2.5** (Stability AI; the chat says "v3", UNVERIFIED) | Yes. 20 credits, about $0.20 per generation (UNVERIFIED, blog figures). Text-to-audio, audio-to-audio, inpainting. Up to 3 min. Licensed training data. Uploads must be audio you own. | **Best for "use my own audio".** Good for beds and loops. No vocals of note. |
| **Suno** | **No public API.** In July 2026 Suno said it is exploring a curated partner programme. Terms from 3 Sep 2026: commercial use only of output from "a permitted download" on a paid plan; getting output by other means is prohibited. Unofficial wrappers exist. | **Do not build on wrappers or cookies.** Wait for the official partner API. |
| **Udio** | No API found. Since 30 Oct 2025 downloads are disabled after the UMG settlement ("walled garden"). | **Not usable.** Nothing legitimate to call. |
| **Sonilo** | UNVERIFIED (only named in the chat). | Check later. |
| **Local open models** (e.g. ACE-Step, YuE, MusicGen) | n/a | UNVERIFIED on arm64 with 3.5 GB RAM. Almost certainly too heavy. Do not plan. |

### 3.5 Parts that cannot work as the chat describes
- "Free" cookie proxy (`suno-api` style): it uses your login, breaks when the site changes, and the Suno terms above forbid getting output outside the official download. Your account could be banned and you would have no licence to release the music. It also puts a session cookie of your account into a process on the phone.
- Aggregator "prices" like $0.014 per song: UNVERIFIED and likely to be reselling grey access.
- "Just talk to Claude Code like a project manager": true only after our adapter exists, and only with a confirm click.

## 4. How it fits the current plan

| Plan item | Relationship |
|---|---|
| S0 `billedCall`, prices, privacy table | **Required base**, already done. New providers must use it. Add their prices to `prices.ts` with dates. |
| M2a assets and takes schema | Design the asset record now so it can hold `provider`, `licence`, `parentAsset` (for stems). Cheap if done in M2a, a migration later. |
| M8 Audio Player, asset service, stretch, audio to MIDI | **Dependency for stems.** Stems are only useful once audio blocks and tempo conform exist. |
| M8b Sing an idea | Overlap: Stable Audio audio-to-audio could take a sung phrase. That sends the user's voice to a cloud, so it needs per-use consent (PLAN voice privacy rule). |
| R3 Linked versions, R4 one-shots and fills, R5 fit-and-audition | Extend naturally: more takes from more engines, ranked by the same DSP. |
| R6 Call-and-response | Its stated limit ("text-mediated, not audio continuation") is lifted by inpainting or audio-to-audio. |
| R2 AI producer, R8 reference compare | Can use the extra engines as "priced proposals". |
| Conflicts | None with the engine, mixer or playlist. One tension: PLAN says "No stems" for export (that is the user's own export). Provider stems are inputs, not export. |

**When to start:** after M8 (second result). The tiny part (provider field in the asset record, per-provider provenance) should be done during M2a and M8 because it is nearly free then.

## 5. Phased build plan

### Phase 0: paper and legal check (S, no code, $0)
- Read the current ElevenLabs and Stability terms and privacy pages. Record in LABS: retention, training use, commercial rights, what the plan tier must be.
- Re-check Suno's partner programme status. Decide "wait" or "in".
- Go/no-go: at least one provider allows commercial use, does not train on our uploads (or we accept that for non-sensitive material), and has a stable official API.

### Phase 1: proof of concept (M, about $1 to $2 total, only with the user's click)
- One adapter: ElevenLabs `compose` (text to music) plus `separate-stems`. Nothing else. CLI only, no UI.
- Put the key in `.env`. Wrap in `billedCall()` with a dated price and a hard per-call cap.
- Test brief: 3 briefs from an existing preset, one Lyria take each (already in the library) and one ElevenLabs take each (about 30 s).
- Measure with the existing DSP and judge (no new spending): key, BPM, loudness, tail, and Gemini quality score.
- **Go/no-go:** (a) the new engine scores at least as well as Lyria on 2 of 3 briefs, or wins on a specific job Lyria cannot do (exact length, stems); (b) stems sum back to the take within about 1 dB and sound usable when dropped onto the Edit timeline; (c) no key or prompt leaks to logs.
- Second test: `inpaint` one 4-bar section of a take. Go if the seam is not audible in a loudness-matched A/B by the user.

### Phase 2: v1 (M to L)
- Provider layer in core (`providers/` with a common interface and capability flags). Lyria becomes the first provider with no behaviour change. (M)
- ElevenLabs adapter: compose, composition plan, inpaint, stems. Studio UI: a provider picker in Create with the price and a consent box for audio uploads. (M)
- Stable Audio adapter: text-to-audio and audio-to-audio. (M)
- MCP and CLI: `provider` field, `confirm` required, same cost preview as Lyria. (S)
- Library: provider, licence, terms date and consent record in provenance. Stems as child assets. (S)
- Judge and compare: "A/B across providers" view using loudness-matched playback. (M)
- Tests: adapter contract tests with recorded fixtures (no live calls in `npm test`); ledger tests for each price. (S)

### Phase 3: extensions (each M, mostly L)
- Section-by-section regeneration from the Synth arrangement using inpainting (joins R2).
- "Repair this bar" button on a Lyria take: send the take to an inpainting provider (needs the consent flow).
- Stems straight onto the playlist as a group with a mixer group strip (needs M5, M8).
- Suno via an official partner API, if and when one exists.
- A cheap "fan out" mode: same brief to 2 providers, judge only, user decides (never auto-retry, per the rules).

## 6. Risks, privacy and cost

| Risk | Detail | Handling |
|---|---|---|
| **Terms and copyright** | Suno's terms (from 3 Sep 2026) and Udio's walled garden make unofficial routes unsafe for music the user wants to release. | Official APIs only. Store the terms date in provenance. |
| **Account and key safety** | Session cookies are worse than API keys: they act as the whole account. | Never use cookies. Keys only in `.env`, never sent to the browser. |
| **Privacy** | `store:false` is a Google setting. ElevenLabs zero retention is Enterprise only. Uploads to Stable Audio and stems from ElevenLabs send audio to a company. | Add each provider to the LABS privacy table. Block family media and the user's voice unless the user consents for that one use. Text-only calls carry no personal audio. |
| **Cost creep** | Pay per song or per minute; retries add up; stems cost 0.5x or 1x the generation. | `billedCall` reservation, unknown price blocks, daily cap, confirm threshold, cost preview per provider. Prices double or change: keep dated rates. |
| **Reliability** | APIs change or die (LABS 1: docs and API disagreed). | Live check like `discoverModels()`, contract tests, provider off-switch. |
| **Quality claims** | The chat ranks engines by marketing. | Only our DSP plus judge decide, on our briefs. |
| **Different watermarks and disclosure rules** | SynthID is Google's. Other engines have other rules. | Per-provider provenance fields. Keep the "model-generated" label. |
| **Scope creep** | Five engines is a maintenance load for one person. | Ship at most two providers in v1. |

Rough money: PoC about $1 to $2. Ordinary use about $0.10 to $0.30 per 30 to 60 s take (UNVERIFIED, from blog prices). Memory and CPU: negligible on the phone.

## 7. Open questions for the user

1. **Vocal songs**: how important are sung songs with lyrics (Suno's strength) versus instrumental beds, stems and repairs? If vocals are key, we wait for an official Suno API, or use Lyria 3 vocals meanwhile.
2. **Release plans**: will any music be released or sold? If yes, we only use engines with a clear commercial licence and record it per asset.
3. **Your own audio in the cloud**: are you willing to send your hummed or played phrases to Stable Audio or ElevenLabs (with a consent click each time), or must everything of yours stay on the phone?
4. **Budget**: is about $2 acceptable for the proof of concept, and what monthly cap should the second and third providers respect?
5. **Which pain first**: stems, repairing part of a take, or exact length? This sets the first adapter.

## 8. Verdict

- **Promising, but not as written.** The winning form is "many official engines behind one studio gate", not "Suno and Udio through cookie proxies".
- **Confidence: medium.** High that it is technically easy and cheap on this phone. Medium on value, because it depends on engine quality on your briefs and on terms I could not fully read.
- **Biggest value:** stems and inpainting, the two things Lyria cannot do. These plug straight into the audio blocks and the R2, R4 and R6 ideas.
- **Do not do:** cookie-based Suno access, Udio, or any outside music MCP server that skips the ledger.
- **First experiment:** ElevenLabs `compose` plus `separate-stems` plus one `inpaint`, on 3 existing briefs, about $2, scored by our own DSP and judge (Phase 1 go/no-go).

## Sources

- ElevenLabs Music API: https://elevenlabs.io/eleven-music-api
- ElevenLabs compose reference: https://elevenlabs.io/docs/api-reference/music/compose
- ElevenLabs stem separation: https://elevenlabs.io/docs/api-reference/music/separate-stems
- ElevenLabs composition plans: https://elevenlabs.io/docs/eleven-api/guides/how-to/music/composition-plans
- ElevenLabs Music v2 overview (inpainting, price cuts; secondary source): https://blog.dubspot.com/elevenlabs-music-v2-2026
- ElevenLabs pricing summary (secondary source, UNVERIFIED prices): https://bigvu.tv/blog/elevenlabs-pricing-2026-plans-credits-commercial-rights-api-costs/
- Suno API partner programme (Jul 2026): https://www.digitalmusicnews.com/2026/07/03/suno-is-opening-an-api-partner-program/
- Suno API reality and legal risks: https://aimlapi.com/blog/the-suno-api-reality
- Is there an official Suno API: https://tunova.ai/guides/is-there-an-official-suno-api
- Udio downloads halted after UMG settlement: https://www.webpronews.com/udio-halts-ai-song-downloads-after-copyright-settlement-with-umg-warner/
- Udio-UMG walled garden explained: https://www.chartlex.com/blog/business/udio-umg-walled-garden-explained-2026
- Stable Audio 2.5 announcement: https://stability.ai/news-updates/stability-ai-introduces-stable-audio-25-the-first-audio-model-built-for-enterprise-sound-production-at-scale
- Stable Audio 2.5 API cost and limits (secondary): https://www.therundown.ai/tools/stable-audio-2-5
- Stable Audio 2.5 inpaint: https://www.eachlabs.ai/stability/stable-audio/stable-audio-2-5-inpaint
