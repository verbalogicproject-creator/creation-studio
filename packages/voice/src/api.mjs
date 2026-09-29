// The narration panel's API (state, plan, generate, lock, tuning), moved from the parents
// story app's Vite plugin. The studio server mounts it at /api/voice/:scene/:route; the story
// app's dev server proxies its /__narration/* there, so its panel is unchanged.
import path from "node:path";
import { buildAppAudio } from "./build.mjs";
import { defaultRoot, openScene } from "./index.mjs";

const MAX_REQUESTS = 20; // per Generate click, so a slip can't spend much

/** Handle one panel request. Returns [status, body]. */
export async function voiceApi(scene, route, body = {}, { root = defaultRoot } = {}) {
  const opts = {
    provider: body.provider ?? "gemini",
    only: body.only,
    voices: body.voice ? [body.voice] : [null],
    heard: body.heard,
  };

  // Everything the panel shows: lines, settings, every take (with a playable URL), locks.
  // `url` is a Vite /@fs path (the project's own dev server serves it); `studioUrl` goes
  // through the studio server.
  const state = async () => {
    const s = await openScene(scene, { root });
    const takes = {};
    for (const e of s.store.index(s.lines)) {
      takes[e.id] = e.takes.map((t) => ({
        ...t,
        url: `/@fs${path.join(s.store.outDir, t.file)}`,
        studioUrl: `/api/voice/${scene}/file?name=${encodeURIComponent(t.file)}`,
      }));
    }
    const locks = Object.fromEntries(Object.entries(s.store.readLocks()).map(([id, l]) => [id, l.file]));
    const { narrator, openai, moods, beats, heard, lines, designed, visualMode, tuning } = s.cfg;
    return { scene, root, lines: s.lines, config: { narrator, openai, moods, beats, heard, lines, designed, visualMode }, tuning, takes, locks };
  };

  if (route === "state") return [200, await state()];

  if (route === "plan") {
    const s = await openScene(scene, { root, preview: body.patch });
    const { todo } = s.plan(opts);
    return [200, { requests: todo.length, lines: todo.map((j) => j.id) }];
  }

  if (route === "generate") {
    let s = await openScene(scene, { root });
    if (body.patch) {
      s.writeTuning(body.patch);
      s = await openScene(scene, { root });
    }
    const { todo } = s.plan(opts);
    if (todo.length > MAX_REQUESTS) return [400, { error: `${todo.length} requests is more than ${MAX_REQUESTS}; narrow it down or use the CLI.` }];
    const log = [];
    await s.generate(opts, (m) => log.push(m));
    return [200, { log, state: await state() }];
  }

  if (route === "lock") {
    const s = await openScene(scene, { root });
    const log = s.lock({ id: body.id, take: body.file });
    await buildAppAudio(root, scene, (m) => log.push(m));
    return [200, { log, state: await state() }];
  }

  if (route === "tuning") {
    const s = await openScene(scene, { root });
    s.writeTuning(body.patch ?? {});
    if (body.rebuild) await buildAppAudio(root, scene, () => {});
    return [200, { state: await state() }];
  }

  return [404, { error: `no route ${route}` }];
}

/** Path of a take file for streaming (basename only: no traversal outside the takes folder). */
export function takeFile(scene, name, { root = defaultRoot } = {}) {
  return path.join(root, "story/audio", scene, "candidates", path.basename(name));
}
