// lyria: the Lyria Studio command line. Every command prints plain text, or JSON with --json.
import { Command } from "commander";
import {
  budget, deleteAsset, discoverModels, estimate, exportAsset, findCue, getAsset, ledgerSummary, listAssets, makeLoop,
  MODELS, packs, PROFILES, assetPath, updateAsset,
} from "@lyria-studio/core";
import { craftSpecs, cuePrompt, generateSmart, lint, renderPrompt } from "@lyria-studio/prompt";

const program = new Command().name("lyria").description("Lyria Studio: make music for any project with Google's Lyria models.").option("--json", "machine-readable output");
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

program.command("loop").description("Make a seamless loop WAV next to the original").argument("<id>").option("-c, --crossfade <s>", "", "2").action(async (id: string, o) => {
  const a = getAsset(id);
  if (!a) throw new Error(`No asset ${id}`);
  const f = await makeLoop(assetPath(a), Number(o.crossfade));
  out(f, { file: f });
});

program.command("export").description("Export into a project folder with provenance").argument("<id>").requiredOption("--to <path>").option("--profile <p>", Object.keys(PROFILES).join("|"), "web").option("--loop <crossfade>").option("--name <file-stem>").action(async (id: string, o) => {
  const r = await exportAsset(id, { to: o.to, profile: o.profile, loop: o.loop ? Number(o.loop) : undefined, name: o.name });
  out(`${r.file}  ${r.duration.toFixed(1)} s, ${r.sampleRate} Hz, ${r.lufs} LUFS`, r);
});

program.command("cost").description("Spending").action(() => {
  const s = ledgerSummary();
  out(`Today $${s.today.toFixed(2)} of $${s.dailyCap.toFixed(2)} · all time $${s.total.toFixed(2)}\n${(s.byModel as { model: string; usd: number; calls: number }[]).map((m) => `  ${m.model.padEnd(24)} $${m.usd.toFixed(2)}  ${m.calls} calls`).join("\n")}`, s);
});

program.parseAsync().catch((err: Error) => {
  console.error(`lyria: ${err.message}`);
  process.exit(1);
});
