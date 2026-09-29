// Narration (text-to-speech) for any project that has a script and a voice config.
// Moved from parents/story/tools/voice (2026-09-29); the logic is unchanged, but the project
// folder is now a parameter. A project provides:
//   <root>/story/<scene>.en.ink              the script (ink; walked by lines.mjs)
//   <root>/story/voice/<scene>.voice.mjs     narrator, moods, beats, heard, lines, openai
//   <root>/story/voice/<scene>.tuning.json   panel-saved overrides (optional)
// Takes and locks stay in the project (<root>/story/audio, <root>/mp3) because its app plays
// them; every new take is also added to the studio library as a "voice" asset.
import fs from "node:fs";
import path from "node:path";
import { addAsset } from "@creation-studio/core";
import { storyLines } from "./lines.mjs";
import { designVoice, speak } from "./providers.mjs";
import { loadConfig, resolveJobs, writeTuning } from "./settings.mjs";
import { createStore } from "./store.mjs";

export { designVoice, writeTuning };

/** The default project for voice commands (the Arrivals story). */
export const defaultRoot = process.env.STUDIO_VOICE_ROOT ?? path.join(process.env.HOME ?? "", "projects/parents");

export async function openScene(scene, { root = defaultRoot, preview, project } = {}) {
  if (!fs.existsSync(path.join(root, "story", `${scene}.en.ink`))) throw new Error(`No script ${scene} in ${root}/story`);
  const cfg = await loadConfig(root, scene, preview);
  const lines = storyLines(root, scene, cfg.beats);
  const store = createStore(root, scene, cfg);
  const projectName = project ?? path.basename(root);

  // Jobs with their state: NEW (would call the API), have take, or locked.
  function plan(opts = {}) {
    const jobs = resolveJobs(cfg, lines, opts);
    const existing = store.takes();
    const library = store.readLib(opts.provider ?? "gemini").filter((e) => e.scene === scene);
    const locks = store.readLocks();
    const recorded = (j) => existing[j.id]?.some((t) => t.hash === j.hash) || library.some((e) => e.id === j.id && e.hash === j.hash);
    for (const j of jobs) {
      const lockedOk = locks[j.id] && existing[j.id]?.find((t) => t.file === locks[j.id].file)?.hash === j.hash;
      j.state = recorded(j) ? (lockedOk ? "locked" : "have take") : "NEW";
    }
    const todo = jobs.filter((j) => opts.takes || j.state === "NEW");
    return { jobs, todo };
  }

  // Generate `todo` (or `takes` extra takes per job); returns the saved takes' metadata.
  async function generate(opts = {}, log = console.log) {
    const { todo } = plan(opts);
    const saved = [];
    for (const j of todo) {
      for (let k = 0; k < (opts.takes || 1); k++) {
        const started = Date.now();
        const wav = await speak(j, log);
        const meta = store.saveTake(j, wav);
        saved.push(meta);
        // Also into the studio library, so search, judge and describe see narration too.
        await addAsset({
          model: j.model, kind: "voice", title: `${scene} ${j.id}: ${j.text.slice(0, 50)}`, prompt: j.style, audio: wav.buf, ext: "wav", mime: "audio/wav",
          project: projectName, cue: `${scene}/${j.id}`, brief: j.text, cost: 0,
          meta: { voice: j.voice, provider: j.provider, mood: j.mood, hash: j.hash, projectTake: meta.file, text: j.text },
        }).catch((e) => log(`[${j.id}] library copy failed: ${e.message}`));
        log(`[${j.id}] ${j.voice} / ${j.mood}  ${wav.seconds.toFixed(1)}s @ ${wav.rate} Hz  ${meta.file}  (${((Date.now() - started) / 1000).toFixed(0)}s)`);
      }
    }
    store.writeIndex(lines);
    return saved;
  }

  // Lock one take (by letter or file name), or with `current` the newest take matching
  // the current settings for every job in `opts`. Returns log lines.
  function lock({ id, take, current, ...opts }) {
    const locks = store.readLocks();
    const t = store.takes();
    const out = [];
    if (current) {
      for (const j of resolveJobs(cfg, lines, opts)) {
        const k = t[j.id]?.filter((x) => x.hash === j.hash).at(-1);
        if (k && locks[j.id]?.file !== k.file) out.push(store.lock(locks, j.id, k));
      }
    } else {
      const k = t[id]?.find((x) => x.take === String(take).toUpperCase() || x.file === take);
      if (!k) throw new Error(`no take ${take} for ${id}`);
      out.push(store.lock(locks, id, k));
    }
    store.writeLocks(locks);
    store.writeIndex(lines);
    return out;
  }

  return { root, scene, cfg, lines, store, plan, generate, lock, writeTuning: (patch) => writeTuning(root, scene, patch) };
}

/** Copy a project's existing takes into the studio library (once each, matched by take file). */
export async function importTakes(scene, { root = defaultRoot, project } = {}) {
  const { database } = await import("@creation-studio/core");
  const s = await openScene(scene, { root, project });
  const known = new Set(database().prepare("SELECT json_extract(meta, '$.projectTake') AS f FROM assets WHERE kind = 'voice'").all().map((r) => r.f));
  const projectName = project ?? path.basename(root);
  let n = 0;
  for (const [id, takes] of Object.entries(s.store.takes())) {
    for (const t of takes) {
      if (known.has(t.file)) continue;
      const wav = fs.readFileSync(path.join(s.store.outDir, t.file));
      await addAsset({
        model: t.model, kind: "voice", title: `${scene} ${id}: ${t.text.slice(0, 50)}`, prompt: t.style ?? "", audio: wav, ext: "wav", mime: "audio/wav",
        project: projectName, cue: `${scene}/${id}`, brief: t.text, cost: 0,
        meta: { voice: t.voice, provider: t.provider ?? "gemini", mood: t.mood, hash: t.hash, projectTake: t.file, text: t.text, imported: true },
      });
      n++;
    }
  }
  return n;
}
