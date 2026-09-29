// `studio voice <scene> …`: the narration CLI (formerly parents/story/tools/gen-voice.mjs),
// with the same flags and output, plus --root to point at a project.
//
//   studio voice scene-01 --lines | --plan | [--only ids] [--takes N] [--voices A,B]
//   studio voice scene-01 --provider openai --voices cedar,marin --only table-2
//   studio voice scene-01 --lock table-2=B | --lock current | --export
//   studio voice scene-01 --build-app        locked takes → the project's app (MP3 + manifest)
//   studio voice --design "a man in his early forties, soft-spoken" --name "Narrator"
import { defaultRoot, designVoice, importTakes, openScene } from "./index.mjs";

export async function voiceCli(args) {
  const flag = (name, dflt) => {
    const i = args.indexOf(`--${name}`);
    return i === -1 ? dflt : args[i + 1];
  };
  const has = (name) => args.includes(`--${name}`);

  if (has("design")) {
    const id = await designVoice({
      description: flag("design"), name: flag("name", "Narrator"), gender: flag("gender", "male"),
      lang: flag("lang", "en-US"), model: flag("model", "gemini-3.8-flash-tts"),
    });
    console.log(`voice id: ${id}  (use it as narrator.voice or --voices)`);
    return;
  }

  const scene = args[0];
  if (!scene || scene.startsWith("--")) throw new Error("usage: studio voice <scene> [--root <project>] [--lines|--plan|--only ids|--takes N|--voices A,B|--lock id=B]");
  const provider = flag("provider", "gemini");
  if (!["gemini", "openai"].includes(provider)) throw new Error(`unknown provider "${provider}"`);
  const s = await openScene(scene, { root: flag("root", defaultRoot) });

  if (has("lines")) {
    for (const l of s.lines) console.log(`${l.id.padEnd(20)} ${l.tags.said ? "[said] " : l.tags.heard ? "[heard] " : ""}${l.text}`);
    return;
  }
  if (has("import-library")) {
    console.log(`Imported ${await importTakes(scene, { root: s.root })} take(s) into the studio library.`);
    return;
  }
  if (has("build-app")) {
    const { buildAppAudio } = await import("./build.mjs");
    await buildAppAudio(s.root, scene);
    return;
  }
  if (has("export")) {
    for (const [p, [added, total]] of Object.entries(s.store.exportAll())) console.log(`mp3/${p}: ${added} new, ${total} total`);
    return;
  }

  const opts = {
    provider,
    only: flag("only")?.split(","),
    heard: flag("heard", s.cfg.heard),
    voices: flag("voices")?.split(",") ?? [null],
    takes: Number(flag("takes", 0)),
  };

  if (has("lock")) {
    const arg = flag("lock");
    const [id, take] = arg.split("=");
    for (const line of s.lock(arg === "current" ? { current: true, ...opts } : { id, take })) console.log(line);
    return;
  }

  const { jobs, todo } = s.plan(opts);
  if (has("plan")) {
    for (const j of jobs) {
      const state = opts.takes ? `+${opts.takes} takes` : j.state;
      console.log(`${state.padEnd(10)} ${j.id.padEnd(20)} ${j.voice.padEnd(12)} ${j.mood.padEnd(8)} ${j.say}${j.tuned ? "  (tuned)" : ""}`);
    }
    console.log(`\n${todo.length ? `${todo.length * (opts.takes || 1)} request(s) would run` : "nothing to generate"}`);
    return;
  }
  await s.generate(opts);
}
