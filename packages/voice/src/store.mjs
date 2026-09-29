// Where narration takes live:
//   story/audio/<scene>/candidates/<id>.<hash>.<stamp>.wav + .json   every take (WAVs git-ignored)
//   story/audio/<scene>/candidates.json                              index for the audition page / panel
//   story/audio/<scene>/locked.json + locked/<id>.wav                the chosen take per line
//   mp3/<provider>/<voice>/<scene>/<id> - <text>.mp3 + index.json    library of every take ever paid for
import fs from "node:fs";
import path from "node:path";
import { wavToMp3 } from "./audio.mjs";

// Takes made before providers existed have no `provider` field: they are Gemini.
export const providerOf = (meta) => meta.provider ?? "gemini";

export function createStore(repo, scene, cfg) {
  const audioDir = path.join(repo, "story/audio", scene);
  const outDir = path.join(audioDir, "candidates");
  const lockFile = path.join(audioDir, "locked.json");
  fs.mkdirSync(outDir, { recursive: true });

  // Existing takes, grouped by line id, lettered A, B, C… in creation order.
  function takes() {
    const byId = {};
    for (const f of fs.readdirSync(outDir).filter((f) => f.endsWith(".json")).sort()) {
      const meta = JSON.parse(fs.readFileSync(path.join(outDir, f), "utf8"));
      if (!fs.existsSync(path.join(outDir, meta.file))) continue;
      (byId[meta.id] ??= []).push(meta);
    }
    for (const list of Object.values(byId)) {
      list.sort((a, b) => a.created.localeCompare(b.created));
      list.forEach((t, i) => (t.take = String.fromCharCode(65 + i)));
    }
    return byId;
  }

  // The MP3 library: one folder per provider and voice, readable file names.
  const libDir = (p) => path.join(repo, "mp3", p);
  const libIndexFile = (p) => path.join(libDir(p), "index.json");
  const readLib = (p) => (fs.existsSync(libIndexFile(p)) ? JSON.parse(fs.readFileSync(libIndexFile(p), "utf8")) : []);
  const writeLib = (p, lib) => {
    fs.mkdirSync(libDir(p), { recursive: true });
    fs.writeFileSync(libIndexFile(p), JSON.stringify(lib, null, 2));
  };
  const voiceName = (v) => cfg.designed?.[v]?.name ?? v.toLowerCase();
  const fileSafe = (text) => text.replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ").trim().slice(0, 70).replace(/[.\s]+$/, "");
  const padId = (id) => id.replace(/-(\d+)$/, (_, n) => `-${n.padStart(2, "0")}`);
  const label = (k) => (providerOf(k) === "openai" ? `OpenAI ${k.voice}` : (cfg.designed?.[k.voice]?.label ?? k.voice));

  function exportTake(meta, lib) {
    if (lib.some((e) => e.source === meta.file)) return;
    const n = lib.filter((e) => e.scene === scene && e.id === meta.id && e.voice === meta.voice).length + 1;
    const rel = `${voiceName(meta.voice)}/${scene}/${padId(meta.id)} - ${fileSafe(meta.text)}${n > 1 ? ` (take ${n})` : ""}.mp3`;
    const { mp3, rate, seconds } = wavToMp3(fs.readFileSync(path.join(outDir, meta.file)), meta.id);
    const dir = libDir(providerOf(meta));
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), mp3);
    lib.push({
      file: rel, provider: providerOf(meta), scene, id: meta.id, text: meta.text, say: meta.say, voice: meta.voice,
      voice_name: voiceName(meta.voice), model: meta.model, mood: meta.mood, style: meta.style, speed: meta.speed, hash: meta.hash,
      sample_rate: rate, seconds: Number(seconds.toFixed(2)), source: meta.file,
      source_status: "model-generated", created: meta.created,
    });
  }

  // Copy every take into the library; returns {provider: [added, total]}.
  function exportAll() {
    const all = Object.values(takes()).flat().sort((a, b) => a.created.localeCompare(b.created));
    const result = {};
    for (const p of new Set(all.map(providerOf))) {
      const lib = readLib(p);
      const before = lib.length;
      for (const meta of all.filter((m) => providerOf(m) === p)) exportTake(meta, lib);
      writeLib(p, lib);
      result[p] = [lib.length - before, lib.length];
    }
    return result;
  }

  // Save one generated take (WAV + provenance) and add it to the library.
  function saveTake(j, wav) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 23);
    const file = `${j.id}.${j.hash}.${stamp}.wav`;
    fs.writeFileSync(path.join(outDir, file), wav.buf);
    const meta = {
      id: j.id, file, hash: j.hash, provider: j.provider, text: j.text, say: j.say, voice: j.voice, model: j.model,
      mood: j.mood, style: j.style, speed: j.speed, sample_rate: wav.rate, seconds: Number(wav.seconds.toFixed(2)),
      source_status: "model-generated", created: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(outDir, file.replace(/\.wav$/, ".json")), JSON.stringify(meta, null, 2));
    const lib = readLib(j.provider);
    exportTake(meta, lib);
    writeLib(j.provider, lib);
    return meta;
  }

  const readLocks = () => (fs.existsSync(lockFile) ? JSON.parse(fs.readFileSync(lockFile, "utf8")) : {});
  const writeLocks = (locks) => fs.writeFileSync(lockFile, JSON.stringify(locks, null, 2));

  // Locked takes are copied to story/audio/<scene>/locked/<id>.wav (committed; takes are not).
  function lock(locks, id, take) {
    const dir = path.join(audioDir, "locked");
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(outDir, take.file), path.join(dir, `${id}.wav`));
    locks[id] = { file: take.file, take: take.take, text: take.text, voice: take.voice, style: take.style, seconds: take.seconds };
    return `locked ${id} = ${take.take} (${take.voice}, "${take.style}")`;
  }

  // Index of every line that has takes, for the audition page and the panel.
  function index(lines) {
    const t = takes();
    const locks = readLocks();
    return lines
      .filter((l) => t[l.id])
      .map((l) => ({
        id: l.id, text: l.text, locked: locks[l.id]?.file ?? null,
        takes: t[l.id].map((k) => ({ ...k, label: label(k) })),
      }));
  }
  const writeIndex = (lines) => fs.writeFileSync(path.join(audioDir, "candidates.json"), JSON.stringify(index(lines), null, 2));

  return { outDir, takes, readLib, exportAll, saveTake, readLocks, writeLocks, lock, index, writeIndex };
}
