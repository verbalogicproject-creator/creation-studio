// Narration settings: the hand-edited story/voice/<scene>.voice.mjs, with the
// machine-written story/voice/<scene>.tuning.json (saved from the dev panel) merged on top.
// Also turns story lines into generation jobs, each with a content hash.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export function tuningFile(repo, scene) {
  return path.join(repo, "story/voice", `${scene}.tuning.json`);
}

export function readTuning(repo, scene) {
  const f = tuningFile(repo, scene);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {};
}

// Shallow-merge each section; per-line overrides merge per line. `null` deletes a key.
export function mergeTuning(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k];
    else if (k === "lines") {
      out.lines = { ...(base.lines ?? {}) };
      for (const [id, o] of Object.entries(v)) {
        if (o === null) delete out.lines[id];
        else out.lines[id] = Object.fromEntries(Object.entries({ ...(out.lines[id] ?? {}), ...o }).filter(([, x]) => x !== null));
      }
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = Object.fromEntries(Object.entries({ ...(base[k] ?? {}), ...v }).filter(([, x]) => x !== null));
    } else out[k] = v;
  }
  return out;
}

export function writeTuning(repo, scene, patch) {
  const next = mergeTuning(readTuning(repo, scene), patch);
  fs.writeFileSync(tuningFile(repo, scene), JSON.stringify(next, null, 2) + "\n");
  return next;
}

// The config module is re-imported when it changes (the dev server is long-running).
// `preview` is an unsaved tuning patch, merged in memory only (the panel's cost preview).
export async function loadConfig(repo, scene, preview) {
  const file = path.join(repo, "story/voice", `${scene}.voice.mjs`);
  const m = await import(`${pathToFileURL(file).href}?t=${fs.statSync(file).mtimeMs}`);
  const saved = readTuning(repo, scene);
  const t = preview ? mergeTuning(saved, preview) : saved;
  const lines = { ...m.lines };
  for (const [id, o] of Object.entries(t.lines ?? {})) lines[id] = { ...lines[id], ...o };
  return {
    narrator: { ...m.narrator, ...t.narrator },
    moods: { ...m.moods, ...t.moods },
    beats: { ...m.beats, ...t.beats },
    heard: t.heard ?? m.heard,
    lines,
    designed: m.designed ?? {},
    openai: { ...m.openai, ...t.openai },
    visualMode: t.visualMode ?? null,
    tuning: t,
  };
}

const sha = (x) => crypto.createHash("sha1").update(JSON.stringify(x)).digest("hex").slice(0, 8);

// Is this line's result affected by tuning.json? (Shown by --plan and the panel.)
function tuned(cfg, line, mood) {
  const t = cfg.tuning;
  return Boolean(t.lines?.[line.id] || t.moods?.[mood] || t.beats?.[line.knot] || t.narrator?.voice || t.openai);
}

// One job per (line, voice). `voices` [null] means the configured voice.
export function resolveJobs(cfg, lines, { provider = "gemini", only, heard = cfg.heard, voices = [null] } = {}) {
  const jobs = [];
  for (const l of lines) {
    if (l.text === "...") continue;
    if (l.tags.heard && heard !== "narrator") continue;
    if (only && !only.includes(l.id) && !only.includes(l.knot)) continue;
    const o = cfg.lines[l.id] ?? {};
    const mood = o.mood ?? (l.tags.heard ? "heard" : cfg.beats[l.knot]);
    const style = o.style ?? cfg.moods[mood];
    if (!style) throw new Error(`${l.id}: no mood "${mood}" in moods`);
    for (const v of voices) {
      const say = o.say ?? l.text;
      const extra = { tuned: tuned(cfg, l, mood) };
      if (provider === "openai") {
        // OpenAI gets the text without Gemini's inline tags; its instructions are persona + mood.
        const text = say.replace(/\s*<[^>]+>\s*/g, " ").trim();
        const voice = v ?? cfg.openai.voice;
        const model = cfg.openai.model;
        const instructions = `${cfg.openai.persona}\nTone: ${style}.`;
        const speed = cfg.openai.speed ?? 1;
        const hash = sha([text, voice, model, instructions, speed]);
        jobs.push({ ...l, ...extra, provider, say: text, voice, model, mood, style: instructions, speed, hash });
        continue;
      }
      const voice = v ?? o.voice ?? cfg.narrator.voice;
      const model = o.model ?? cfg.narrator.model;
      const hash = sha([say, voice, model, style]);
      jobs.push({ ...l, ...extra, provider, say, voice, model, mood, style, hash });
    }
  }
  return jobs;
}
