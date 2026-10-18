import { registerDeskTools } from "./desk-tools.ts";
import { registerGpuTools } from "./gpu-tools.ts";
import { registerCopilotTools } from "./copilot-tools.ts";
import { registerCopilotEval } from "./copilot-eval.ts";
// lyria: the Creation Studio command line. Every command prints plain text, or JSON with --json.
import { Command } from "commander";
import { registerSongTools } from "./song-tools.ts";
import {
  budget, deleteAsset, discoverModels, estimate, exportAsset, findCue, getAsset, ledgerSummary, listAssets, makeLoop,
  MODELS, packs, PROFILES, assetPath, updateAsset,
} from "@creation-studio/core";
import { craftSpecs, cuePrompt, generateSmart, lint, renderPrompt } from "@creation-studio/prompt";
import { coverArt, describe, indexLibrary, judge, pendingIndex, renderRealtime, revisePrompt, scoreVideo, sectionLoop, semanticSearch, transcribe, vary } from "@creation-studio/labs";
import { duckUnder, type Asset } from "@creation-studio/core";
import { analyzeAsset, analyzeLibrary } from "@creation-studio/analysis";
import { registerListenTools } from "./listen-tools.ts";
import { registerFingerprintTools } from "./fingerprint-tools.ts";

const program = new Command().name("studio").description("Creation Studio: make music for any project with Google's Lyria models.").option("--json", "machine-readable output");
const json = () => program.opts().json as boolean;
const out = (human: string, data: unknown) => console.log(json() ? JSON.stringify(data, null, 2) : human);

program.command("models").description("Models, what each is for, and which ones the API really serves").option("--discover", "check the live API").action(async (o) => {
  const d = o.discover ? await discoverModels(true) : null;
  const rows = Object.values(MODELS).map((m) => ({ ...m, live: d ? d.live.includes(m.id) : undefined }));
  out(rows.map((m) => `${m.live === false ? "✗" : m.live ? "✓" : "·"} ${m.id.padEnd(24)} ${m.usdPerCall === null ? "  n/a" : "$" + m.usdPerCall.toFixed(2)}  ${m.legacy ? "(legacy) " : ""}${m.bestFor}`).join("\n") + (d?.unknown.length ? `\n\nServed but not in the registry: ${d.unknown.join(", ")}` : ""), { models: rows, discovery: d });
});

program.command("presets").description("Preset packs and their cues").argument("[pack]").action((pack?: string) => {
  const ps = packs().filter((p) => !pack || p.pack === pack);
  out(ps.map((p) => `${p.pack}: ${p.label}\n${p.cues.map((c) => `  ${p.pack}/${c.id.padEnd(18)} ${c.model.padEnd(4)} ${c.title}`).join("\n")}`).join("\n\n"), ps);
});

program.command("prompt").description("Turn a brief into Lyria prompts (Gemini)").argument("<brief>").option("-n, --variants <n>", "how many", "3").option("-m, --model <id>", "target model", "lyria-3-clip-preview").option("--pack <pack>", "apply a preset pack's rules").option("--loop", "must loop seamlessly").action(async (brief: string, o) => {
  const pack = o.pack ? packs().find((p) => p.pack === o.pack) : undefined;
  const specs = await craftSpecs(brief, { variants: Number(o.variants), pack, loop: o.loop });
  const rendered = specs.map((s) => ({ spec: s, prompt: renderPrompt(s, o.model), lint: lint(renderPrompt(s, o.model), o.model, { instrumental: s.instrumental }) }));
  out(rendered.map((r, i) => `${i + 1}. ${r.spec.title} (${r.spec.bpm} BPM, ${r.spec.key})\n${r.prompt}${r.lint.length ? `\n   ${r.lint.map((l) => `${l.level}: ${l.message}`).join("\n   ")}` : ""}`).join("\n\n"), rendered);
});

program.command("lint").description("Check a prompt for free before spending").argument("<prompt>").option("-m, --model <id>", "model", "lyria-3-clip-preview").action((prompt: string, o) => {
  const l = lint(prompt, o.model, { instrumental: /instrumental/i.test(prompt) });
  out(l.length ? l.map((x) => `${x.level}: ${x.message}`).join("\n") : "Looks good.", l);
});

program.command("gen").description("Generate takes from a preset or a prompt")
  .option("-p, --preset <pack/cue>", "e.g. parents/arrival")
  .option("--prompt <text>", "prompt text")
  .option("-m, --model <id>", "model (default: the cue's, or lyria-3-clip-preview)")
  .option("-t, --takes <n>", "number of takes", "1")
  .option("-i, --image <path...>", "reference images (up to 10)")
  .option("--project <name>").option("--cue <name>").option("--title <text>")
  .option("--wav", "WAV output where supported")
  .option("--fallback <id>", "model to try if the prompt is blocked", "lyria-3-clip-preview")
  .option("-y, --yes", "confirm spending above the threshold")
  .option("--dry-run", "show the cost only")
  .action(async (o) => {
    let prompt = o.prompt as string | undefined;
    let model = o.model as string | undefined;
    let meta: { project?: string; cue?: string; preset?: string; title?: string; brief?: string } = {};
    if (o.preset) {
      const { pack, cue } = findCue(o.preset);
      prompt ??= cuePrompt(pack, cue);
      model ??= cue.model === "pro" ? "lyria-3.5" : "lyria-3-clip-preview";
      meta = { project: pack.pack, cue: cue.id, preset: o.preset, title: cue.title, brief: cue.brief };
    }
    if (!prompt) throw new Error("Give --preset or --prompt.");
    model ??= "lyria-3-clip-preview";
    const est = estimate(model, Number(o.takes));
    if (o.dryRun) return out(`${est.calls} × ${model} = $${est.usd.toFixed(2)}${est.usd > budget.confirmAboveUsd ? " (needs --yes)" : ""}`, est);
    const r = await generateSmart(
      { model, prompt, takes: Number(o.takes), images: (o.image ?? []).map((path: string) => ({ path })), format: o.wav ? "wav" : "mp3", confirmed: o.yes, project: o.project ?? meta.project, cue: o.cue ?? meta.cue, preset: meta.preset, title: o.title ?? meta.title, brief: meta.brief },
      { fallbackModel: o.fallback, onProgress: (e) => !json() && e.type !== "done" && console.error(e.type === "take" ? `  take ${e.take}: ${e.asset?.id} (${e.asset?.duration?.toFixed(1)} s)` : e.type === "error" ? `  take ${e.take} failed: ${e.message}` : `  ${e.message}`) },
    );
    out([...r.notes, ...r.assets.map((a) => `${a.id}  ${a.model}  ${a.duration?.toFixed(1)} s  ${assetPath(a)}`), ...r.errors.map((e) => `error: ${e}`)].join("\n"), r);
    if (!r.assets.length) process.exitCode = 1;
  });

program.command("list").description("Library").option("--project <p>").option("--cue <c>").option("-s, --search <text>").option("-n, --limit <n>", "", "30").action((o) => {
  const as = listAssets({ project: o.project, cue: o.cue, text: o.search, limit: Number(o.limit) });
  out(as.map((a) => `${a.id}  ${(a.project ?? "-").padEnd(10)} ${(a.cue ?? "").padEnd(14)} ${a.model.padEnd(22)} ${a.duration?.toFixed(0).padStart(4)} s  ${"★".repeat(a.rating)}${a.favorite ? " ♥" : ""}  ${a.title}`).join("\n") || "The library is empty. Try: lyria gen --preset general/ambient-bed", as);
});

program.command("show").argument("<id>").action((id: string) => {
  const a = getAsset(id);
  if (!a) throw new Error(`No asset ${id}`);
  out(`${a.title}\n${a.model} · ${a.duration?.toFixed(1)} s · ${a.sampleRate} Hz · ${a.loudness} LUFS\n${assetPath(a)}\n\n${a.prompt}${a.lyrics ? `\n\n${a.lyrics}` : ""}`, a);
});

program.command("rate").argument("<id>").argument("<stars>").action((id: string, stars: string) => out("Saved.", updateAsset(id, { rating: Math.max(0, Math.min(5, Number(stars))) })));
program.command("fav").argument("<id>").action((id: string) => out("Saved.", updateAsset(id, { favorite: !getAsset(id)?.favorite })));
program.command("rm").argument("<id>").action((id: string) => (deleteAsset(id), out("Deleted.", { id })));

program.command("loop").description("Make a seamless loop: --smart cuts where the music repeats (PyMusicLooper + beats); otherwise crossfades end into start").argument("<id>").option("--smart").option("--pick <n>", "which candidate (0 = best)", "0").option("-c, --crossfade <s>", "", "2").option("--to <path>", "also export into a project").option("--profile <p>", "", "bed").action(async (id: string, o) => {
  const a = getAsset(id);
  if (!a) throw new Error(`No take ${id}`);
  if (!o.smart) {
    const f = await makeLoop(assetPath(a), Number(o.crossfade));
    return out(f, { file: f });
  }
  const r = await sectionLoop(id, { pick: Number(o.pick) });
  let exported = null;
  if (o.to) exported = await exportAsset(id, { to: o.to, profile: o.profile, sourceFile: r.file, name: `${a.cue ?? a.id}.loop`, note: r.method === "section" ? `section loop ${r.chosen?.start.toFixed(2)}-${r.chosen?.end.toFixed(2)} s` : "crossfade loop" });
  out(`${r.method === "section" ? `Loop ${r.chosen!.start.toFixed(2)}–${r.chosen!.end.toFixed(2)} s (${r.seconds} s), score ${r.chosen!.score}` : "No repeat found; crossfaded end into start"}\n${r.file}${exported ? `\nexported: ${exported.file}` : ""}\n\nCandidates:\n${r.candidates.map((c, i) => `  ${i}: ${c.start.toFixed(2)}–${c.end.toFixed(2)} s  score ${c.score}`).join("\n")}`, { ...r, exported });
});

program.command("midi").description("Transcribe a take to MIDI (Basic Pitch) and cross-check the key").argument("<id>").action(async (id: string) => {
  const t = await transcribe(id);
  out(`${t.midi}\n${t.notes} notes; MIDI key ${t.midiKey}, measured key ${t.dspKey ?? "?"}${t.agree === null ? "" : t.agree ? " (agree)" : " (disagree)"}`, t);
});

program.command("export").description("Export into a project folder with provenance").argument("<id>").requiredOption("--to <path>").option("--profile <p>", Object.keys(PROFILES).join("|"), "web").option("--loop <crossfade>").option("--name <file-stem>").action(async (id: string, o) => {
  const r = await exportAsset(id, { to: o.to, profile: o.profile, loop: o.loop ? Number(o.loop) : undefined, name: o.name });
  out(`${r.file}  ${r.duration.toFixed(1)} s, ${r.sampleRate} Hz, ${r.lufs} LUFS`, r);
});

program.command("cost").description("Spending").action(() => {
  const s = ledgerSummary();
  out(`Today $${s.today.toFixed(2)} of $${s.dailyCap.toFixed(2)} · all time $${s.total.toFixed(2)}\n${(s.byModel as { model: string; usd: number; calls: number }[]).map((m) => `  ${m.model.padEnd(24)} $${m.usd.toFixed(2)}  ${m.calls} calls`).join("\n")}`, s);
});

program.command("analyze").description("Measure key, tempo, loudness, true peak and tail (deterministic), and compare with the prompt").argument("[id]", "one take; omit for every unanalyzed take").action(async (id?: string) => {
  const show = (a: Asset) => {
    const c = a.meta.scorecard as { tempo?: { note: string }; key?: { note: string }; issues: string[] } | undefined;
    return `${a.id}  ${a.key ?? "?"}, ${a.bpm ?? "?"} BPM${c?.tempo ? `  tempo: ${c.tempo.note}` : ""}${c?.key ? `  key: ${c.key.note}` : ""}${c?.issues.length ? `\n      ${c.issues.join("; ")}` : ""}`;
  };
  if (id) return out(show(await analyzeAsset(id)), getAsset(id));
  const n = await analyzeLibrary((a) => !json() && console.log(show(a)));
  if (json()) out("", { analyzed: n });
  else console.log(`${n} take(s) analyzed.`);
});

// ---------- Labs ----------

program.command("judge").description("Scorecards: measured key/tempo/loudness vs the prompt, plus Gemini's judgement (best first); proposes a better prompt, never spends").argument("<brief>").argument("<ids...>").action(async (brief: string, ids: string[]) => {
  const cards = await judge(ids, brief);
  const first = getAsset(ids[0]);
  const revised = first ? await revisePrompt(first.prompt, brief, cards) : null;
  out(
    cards.map((c) => `${c.score.toFixed(1)}  ${c.id}  measured ${c.measured.key ?? "?"}, ${c.measured.bpm ?? "?"} BPM${c.vocalsHeard ? "  VOCALS" : ""}` +
      `${c.tempo ? `\n      tempo: ${c.tempo.note}` : ""}${c.key ? `\n      key: ${c.key.note}` : ""}` +
      `\n      ${c.fitsBrief}${c.defects.length ? `\n      heard: ${c.defects.join("; ")}` : ""}${c.issues.length ? `\n      measured issues: ${c.issues.join("; ")}` : ""}`).join("\n") +
      (revised ? `\n\nSuggested prompt (${revised.why}):\n${revised.prompt}\nTo try it: studio gen --prompt "<that prompt>" --takes 2` : ""),
    { cards, revised },
  );
});

program.command("describe").description("Gemini describes a take and writes a prompt with its musical DNA (also an adherence check)").argument("<id>").action(async (id: string) => {
  const d = await describe(id);
  const a = getAsset(id)!;
  out(`${d.summary}\n${d.genre}, ${d.bpm} BPM, ${d.key}\n${d.instruments.join(", ")}\n${d.structure}\n\nAsked for: ${a.prompt.slice(0, 200)}\nRecreate with: ${d.prompt}`, d);
});

program.command("vary").description("A new piece with the same DNA as a take (describe → regenerate)").argument("<id>").argument("[how]", "e.g. 'slower, add strings, 2 minutes'", "").option("-m, --model <id>", "", "lyria-3.5").option("-y, --yes").action(async (id: string, how: string, o) => {
  const r = await vary(id, how, { model: o.model, confirmed: o.yes });
  out([...r.result.notes, ...r.result.assets.map((a) => `${a.id}  ${a.duration?.toFixed(1)} s  ${a.title}`), ...r.result.errors].join("\n"), r);
});

program.command("index").description("Embed takes for search by sound (gemini-embedding-2)").action(async () => out(`Indexed ${await indexLibrary()} new takes.`, {}));

program.command("find").description("Search by words, an image, or 'more like' a take").argument("[text]").option("--image <path>").option("--like <id>").option("-n, --limit <n>", "", "8").option("--index", "embed new takes first (paid)").action(async (text: string | undefined, o) => {
  if (o.index) await indexLibrary();
  else if (pendingIndex().takes) console.error(`${pendingIndex().takes} takes are not indexed (about $${pendingIndex().usd.toFixed(2)}); add --index to include them.`);
  const r = await semanticSearch({ text, image: o.image, like: o.like }, Number(o.limit));
  out(r.map((x) => `${x.score.toFixed(3)}  ${x.id}  ${x.asset?.title}`).join("\n"), r);
});

program.command("score-video").description("Music timed to a video's cuts, keyframes as inspiration, muxed").argument("<video>").argument("<brief>").option("-m, --model <id>", "", "lyria-3.5").option("-y, --yes").action(async (video: string, brief: string, o) => {
  const r = await scoreVideo(video, brief, { model: o.model, confirmed: o.yes });
  out(`cuts at ${r.cuts.map((c) => c.toFixed(1)).join(", ")} s\n${r.muxed ?? r.errors.join("\n")}`, r);
});

program.command("realtime").description("Render Lyria RealTime headlessly into a take (price unknown: needs --yes)").requiredOption("-p, --prompt <text...>", "weighted prompts as 'text:weight'").option("-s, --seconds <n>", "", "30").option("--bpm <n>").option("--density <0-1>").option("--brightness <0-1>").option("--no-drums").option("--title <t>").option("-y, --yes", "confirm the unknown-price render").action(async (o) => {
  const prompts = (o.prompt as string[]).map((p) => { const [t, w] = p.split(":"); return { text: t, weight: Number(w ?? 1) }; });
  const config: Record<string, unknown> = {};
  if (o.bpm) config.bpm = Number(o.bpm);
  if (o.density) config.density = Number(o.density);
  if (o.brightness) config.brightness = Number(o.brightness);
  if (o.drums === false) config.muteDrums = true;
  const a = await renderRealtime({ prompts, seconds: Number(o.seconds), config, title: o.title, confirmed: o.yes });
  out(`${a.id}  ${a.duration?.toFixed(1)} s  ${assetPath(a)}`, a);
});

program.command("bed").description("A long background bed from Lyria RealTime (headless), normalised and looped. Price unknown until checked in Cloud billing: needs --yes").requiredOption("-p, --prompt <text...>", "weighted prompts 'text:weight'").option("-s, --seconds <n>", "", "120").option("--bpm <n>").option("--density <0-1>", "", "0.3").option("--brightness <0-1>", "", "0.4").option("--to <path>", "export into a project folder").option("--profile <p>", "", "bed").option("--title <t>").option("-y, --yes", "confirm the unknown-price render").action(async (o) => {
  const prompts = (o.prompt as string[]).map((p) => { const [t, w] = p.split(":"); return { text: t, weight: Number(w ?? 1) }; });
  const config: Record<string, unknown> = { density: Number(o.density), brightness: Number(o.brightness), muteDrums: true };
  if (o.bpm) config.bpm = Number(o.bpm);
  const a = await renderRealtime({ prompts, seconds: Number(o.seconds), config, title: o.title ?? `Bed: ${prompts.map((p) => p.text).join(" + ")}`, confirmed: o.yes });
  const exported = o.to ? await exportAsset(a.id, { to: o.to, profile: o.profile, loop: 3 }) : null;
  out(`${a.id}  ${a.duration?.toFixed(0)} s${exported ? `\nexported: ${exported.file} (${exported.lufs} LUFS)` : ""}`, { asset: a, exported });
});

program.command("duck").description("Mix a voice over a music take; the music dips under speech").argument("<id>").argument("<voice-file>").requiredOption("-o, --out <file>").option("--bed-db <n>", "", "-6").action(async (id: string, voice: string, o) => {
  const a = getAsset(id);
  if (!a) throw new Error(`No take ${id}`);
  out(await duckUnder(assetPath(a), voice, o.out, { bedGainDb: Number(o.bedDb) }), {});
});

program.command("cover").description("Cover art for a take (Nano Banana, ~$0.07)").argument("<id>").action(async (id: string) => out(await coverArt(id), {}));

// ---------- Voice (narration) ----------

program.command("voice").description("Narration (Gemini / OpenAI TTS) for a project script; same flags as the old gen-voice.mjs, plus --root <project>").allowUnknownOption().helpOption(false).argument("[args...]").action(async (args: string[]) => {
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore: JS module
  const { voiceCli } = await import("@creation-studio/voice/cli");
  await voiceCli(args);
});

program.command("image").description("Image generation from a project's jobs (Nano Banana, store:false); same flags as the old gen-image.mjs, plus --root and --dry-run").allowUnknownOption().helpOption(false).argument("[args...]").action(async (args: string[]) => {
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore: JS module
  const { imageCli } = await import("@creation-studio/image");
  await imageCli(args);
});

// ---------- Edit ----------

program.command("edit").description("Arrangements: studio edit list | new <title> [--bpm] | show <id> | render <id> [--library] | add <id> <take> [--track n] [--at s] [--in s] [--out s] [--fx trancegate,...] | undo <id> | redo <id>").argument("<action>").argument("[args...]").option("--bpm <n>", "", "90").option("--library").option("--track <n>", "1").option("--at <s>", "0").option("--in <s>", "0").option("--out <s>").option("--fx <list>").action(async (action: string, args: string[], o) => {
  const e = await import("@creation-studio/edit");
  if (action === "list") return out(e.listProjects().map((p) => `${p.id}  ${p.title}  (${p.tracks} tracks)`).join("\n") || "No arrangements yet: studio edit new \"My piece\"", e.listProjects());
  if (action === "new") { const p = e.newProject(args.join(" ") || "Untitled arrangement", Number(o.bpm)); return out(`${p.id}  ${p.title}`, p); }
  const id = args[0];
  if (action === "show") { const p = e.getProject(id); return out(p.tracks.map((t) => `${t.name}: ${t.clips.map((c) => `${c.label ?? c.sourceId} @${c.start}s`).join(", ") || "(empty)"}`).join("\n"), p); }
  if (action === "undo") return out("Undone.", e.undo(id));
  if (action === "redo") return out("Redone.", e.redo(id));
  if (action === "add") {
    const p = e.getProject(id);
    const a = getAsset(args[1]);
    if (!a) throw new Error(`No take ${args[1]}`);
    const t = p.tracks[Number(o.track) - 1] ?? p.tracks[0];
    const fx = (o.fx ? String(o.fx).split(",") : []).map((type) => ({ type })) as never;
    t.clips.push({ id: `c${Date.now()}`, sourceId: a.id, label: a.title, srcIn: Number(o.in), srcOut: o.out ? Number(o.out) : a.duration ?? 10, start: Number(o.at), gainDb: 0, fadeIn: 0, fadeOut: 0, effects: fx });
    return out("Added.", e.saveProject(p));
  }
  if (action === "render") {
    const r = await e.render(e.getProject(id), { toLibrary: o.library });
    return out(`${r.file}${r.cached ? " (cached)" : ""}  ${r.length.toFixed(1)} s${r.asset ? `\nlibrary: ${r.asset.id}` : ""}`, r);
  }
  throw new Error(`Unknown action "${action}"`);
});

program.command("slices").description("Beat-aligned slices of a take for the sampler").argument("<id>").option("--every <beats>", "", "2").action(async (id: string, o) => {
  const { slices } = await import("@creation-studio/edit");
  const r = await slices(id, { everyBeats: Number(o.every) });
  out(r.slices.map((s) => `${String(s.index).padStart(2)}  ${s.start.toFixed(2)}–${s.end.toFixed(2)} s`).join("\n"), r);
});

program.command("sfx").description("Sound effects from Freesound: studio sfx search <words> | studio sfx add <freesound-id-from-search> <words>").argument("<action>").argument("[args...]").option("--project <p>").action(async (action: string, args: string[], o) => {
  const { searchSfx, importSfx } = await import("@creation-studio/edit");
  if (action === "search") {
    const hits = await searchSfx(args.join(" "));
    return out(hits.map((h) => `${h.id}  ${h.duration.toFixed(1)} s  ${h.license.padEnd(9)} ${h.name}  (by ${h.username})`).join("\n") || "No sounds found.", hits);
  }
  if (action === "add") {
    const [fid, ...words] = args;
    const hit = (await searchSfx(words.join(" ") || fid, { max: 50 })).find((h) => String(h.id) === fid);
    if (!hit) throw new Error(`Sound ${fid} not in the results for "${words.join(" ")}"; search first and pass the same words.`);
    const a = await importSfx(hit, o.project);
    return out(`${a.id}  ${a.title} (${a.meta.license}, by ${a.meta.author})`, a);
  }
  throw new Error(`Unknown action "${action}"`);
});

const song = program.command("song").description("Synth songs: create, show, check, inspect and edit with commands");
registerSongTools(song, program, out);
registerCopilotTools(song, out);
registerCopilotEval(program, out);
song.command("list").action(async () => {
  const songs = (await import("@creation-studio/synth/node")).listSongs();
  out(songs.map((s) => `${s.id}  r${s.revision}  ${s.title}`).join("\n") || "No songs yet.", songs);
});
song.command("new").argument("<title>").option("--bpm <n>", "", "145").option("--empty", "no template (default: the psy starter song: kick, rolling bass, drums, returns)").action(async (title: string, o) => {
  const s = (await import("@creation-studio/synth/node")).createSong(title, { bpm: Number(o.bpm), template: o.empty ? "empty" : "psy" });
  out(`${s.id}  "${s.title}"  ${s.tempo[0]!.bpm} BPM`, s);
});
song.command("validate").argument("<id>").action(async (id: string) => {
  const r = (await import("@creation-studio/synth")).validateSong((await import("@creation-studio/synth/node")).getSong(id));
  out(r.problems.length ? r.problems.map((p) => `${p.severity}: ${p.message}`).join("\n") : "Valid.", r.problems);
});
song.command("inspect").argument("<id>").option("--from <beat>", "", "0").option("--to <beat>", "", "16").action(async (id: string, o) => {
  const r = (await import("@creation-studio/synth")).inspectRegion((await import("@creation-studio/synth/node")).getSong(id), Number(o.from), Number(o.to));
  out(`${r.song.title} r${r.song.revision}, beats ${o.from}-${o.to}: ${Object.entries(r.notesPerChannel).map(([c, n]) => `${c} ${n} notes`).join(", ")}; ${r.blocks.length} blocks`, r);
});
song.command("apply").description("Apply a command envelope from a JSON file ({baseRevision, idempotencyKey, commands})").argument("<id>").argument("<file>").action(async (id: string, f: string) => {
  const fs = await import("node:fs");
  const r = await (await import("@creation-studio/synth/node")).applyToSong(id, { ...JSON.parse(fs.readFileSync(f, "utf8")), source: "cli" });
  out(`revision ${r.revision}${r.replayed ? " (already applied)" : ""}: ${r.changes.length} changes`, r);
});

song.command("save").description("Save a .csp project, or collect samples into a .cspz. Free.").argument("<id>").argument("<file>").action(async (id: string, file: string) => {
  const result = await (await import("@creation-studio/synth/node")).saveProjectFile(id, file);
  out(`Saved ${result.path} (${result.bytes} bytes).`, result);
});
song.command("open").description("Open a .csp or .cspz as a new song; report missing media. Free.").argument("<file>").action(async (file: string) => {
  const result = await (await import("@creation-studio/synth/node")).openProjectFile(file);
  out([result.song.id, ...result.missing.map((id) => `Missing sample: ${id}`)].join("\n"), result);
});

song.command("export").description("Export the arranged song: WAV (24 bit), MP3 (320 kbps), stems, MIDI (default: WAV only), with a sidecar JSON and READMEs")
  .argument("<id>").option("--wav", "24-bit WAV, 48 kHz").option("--mp3", "MP3 320 kbps CBR").option("--stems [mode]", "tracks (editable), groups (master inputs), or reference (the full mix, described)").option("--midi", "a format-1 .mid with one track per instrument channel")
  .option("--out <folder>", "the folder (default: <data>/renders/<song id>)").option("--from <bar>", "first bar (counted from 1)").option("--to <bar>", "last bar included").option("--tail <seconds>", "tail after the end", "2")
  .option("--format <format>", "WAV sample format: s16 (16 bit, dithered), s24 (default) or f32 (32 bit float)").option("--rate <hz>", "sample rate: 44100 or 48000 (default)")
  .option("--target <target>", "loudness the release report compares against: streaming (default, -14 LUFS), club (-8 LUFS) or <lufs>,<truePeakDb> such as -10,-1")
  .action(async (id: string, o) => {
    const node = await import("@creation-studio/synth/node");
    const { exportFormatOptions, exportLines, exportTargetOption, exportWithReport } = await import("./export-report.ts");
    const formatOptions = exportFormatOptions(o.format, o.rate);
    const stemMode = o.stems === true ? "tracks" : o.stems;
    if (stemMode && !["tracks", "groups", "reference"].includes(stemMode)) throw new Error("--stems must be tracks, groups or reference.");
    const r = await exportWithReport(node as never, id, {
      ...(o.out ? { outDir: o.out } : {}), ...(o.wav ? { wav: true } : {}), ...(o.mp3 ? { mp3: true } : {}), ...(o.stems ? { stems: true, stemMode } : {}), ...(o.midi ? { midi: true } : {}),
      ...(o.from ? { fromBar: Number(o.from) } : {}), ...(o.to ? { toBar: Number(o.to) } : {}), tailSeconds: Number(o.tail), ...formatOptions, ...exportTargetOption(o.target),
    });
    out(exportLines(r).join("\n"), r);
  });

song.command("loudness").description("Match loudness: drive the master limiter until the song reaches a target (default -8 LUFS), measured on offline renders. Free and local; shows the plan unless --apply")
  .argument("<id>").option("--target <lufs>", "integrated loudness to reach", "-8").option("--max-gain <db>", "the most limiter drive allowed (0 to 18)", "18").option("--apply", "apply the found drive as one undoable edit")
  .action(async (id: string, o) => {
    const node = await import("@creation-studio/synth/node");
    const { releaseReport } = await import("@creation-studio/analysis");
    const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
    const song = node.getSong(id);
    const measure = async (s: typeof song) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loudness-"));
      try {
        const prepared = await node.prepareCanvasSong(s).finally(() => node.closeCanvasCompiler());
        const r = await node.exportSong(prepared, { outDir: dir, wav: true, releaseReport });
        const rep = r.report;
        if (!rep || rep.integratedLufs === null) return { integratedLufs: Number.NaN, truePeakDb: Number.NaN, samplePeakDb: Number.NaN, loudnessRange: 0 };
        return { integratedLufs: rep.integratedLufs, truePeakDb: rep.truePeakDb ?? Number.NaN, samplePeakDb: rep.truePeakDb ?? Number.NaN, loudnessRange: rep.loudnessRange ?? 0 };
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    };
    const plan = await node.planLoudness(song, measure, { targetLufs: Number(o.target), maxGainDb: Number(o.maxGain) });
    const line = (s: { gainDb: number; ceilingDb: number; integratedLufs: number; truePeakDb: number }) => `limiter drive ${s.gainDb.toFixed(1)} dB, ceiling ${s.ceilingDb.toFixed(1)} dB: ${s.integratedLufs.toFixed(1)} LUFS, true peak ${s.truePeakDb.toFixed(1)} dBTP`;
    const lines = [`Target ${plan.targetLufs} LUFS (${plan.reached ? "reached" : "not reached: the drive cap or the render budget stopped it"})`, `  before  ${line(plan.before)}`, `  after   ${line(plan.after)}`, `  renders ${plan.steps.length}`, ...plan.warnings.map((w) => `CAUTION: ${w}`)];
    if (o.apply && plan.commands.length) {
      const r = await node.applyToSong(id, { baseRevision: song.revision, idempotencyKey: `loudness-${Date.now()}`, label: `Match loudness ${plan.targetLufs} LUFS`, commands: plan.commands });
      lines.push(`Applied as revision ${r.revision} (one undo step).`);
    } else if (plan.commands.length) lines.push("Not applied: run again with --apply.");
    else lines.push("Nothing to change.");
    out(lines.join("\n"), plan);
  });

program.command("licence-audit").description("What each licence profile ships, with every licence; the sellable profile fails on GPL or AGPL").option("--profile <profile>", "personal (everything) or sellable (no *-gpl packs; fails on GPL/AGPL)", "personal").option("--all", "list every dependency, not only the ones that are not plainly permissive").action(async (o) => {
  if (o.profile !== "personal" && o.profile !== "sellable") throw new Error(`--profile must be personal or sellable, not "${o.profile}".`);
  const { formatReport, runAudit } = await import("./licence-audit.ts");
  const root = (await import("node:path")).resolve((await import("node:path")).dirname((await import("node:url")).fileURLToPath(import.meta.url)), "../../..");
  const report = runAudit(root, o.profile);
  out(formatReport(report, { all: o.all }), report);
  if (!report.ok) process.exitCode = 1;
});

registerListenTools(program, out);
registerFingerprintTools(program, out);
(await import("./preset-tools.ts")).registerPresetTools(program, out);
(await import("./surface-tools.ts")).registerSurfaceTools(program, out);

registerDeskTools(program, out);
registerGpuTools(program, out);

program.parseAsync().catch((err: Error) => {
  console.error(`studio: ${err.message}`);
  process.exit(1);
});
