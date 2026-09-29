// Encode a project's locked narration (<root>/story/audio/<scene>/locked/<id>.wav) to MP3 in its
// app (<root>/story-app/public/audio/<scene>/), plus manifest.json mapping each line's exact
// text to its file. Moved from parents/story-app/scripts/build-audio.mjs (2026-09-29).
// The sample rate is read from each WAV header, and all clips must share one rate.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { wavToMp3 } from "./audio.mjs";
import { loadConfig } from "./settings.mjs";

export async function buildAppAudio(root, scene, log = console.log) {
  const audioDir = path.join(root, "story/audio", scene);
  const lockFile = path.join(audioDir, "locked.json");
  if (!fs.existsSync(lockFile)) return;
  const { narrator, heard } = await loadConfig(root, scene);
  const locks = JSON.parse(fs.readFileSync(lockFile, "utf8"));
  const out = path.join(root, "story-app/public/audio", scene);
  // Overwrite in place and remove only stale files: deleting the folder can confuse a dev
  // server's file watcher (it then serves index.html for the manifest).
  fs.mkdirSync(out, { recursive: true });
  const before = new Set(fs.readdirSync(out));

  const lines = {};
  let rate;
  let total = 0;
  for (const [id, lock] of Object.entries(locks)) {
    const clip = wavToMp3(fs.readFileSync(path.join(audioDir, "locked", `${id}.wav`)), id);
    rate ??= clip.rate;
    if (clip.rate !== rate) throw new Error(`${id}: ${clip.rate} Hz, but other clips are ${rate} Hz`);
    const mp3 = clip.mp3;
    // Content hash in the name so browsers never play a stale cached take.
    const file = `${id}.${crypto.createHash("sha1").update(mp3).digest("hex").slice(0, 8)}.mp3`;
    fs.writeFileSync(path.join(out, file), mp3);
    before.delete(file);
    lines[lock.text] = file;
    total += mp3.length;
  }
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify({ rate: narrator.rate ?? 1, heard, lines }, null, 2));
  before.delete("manifest.json");
  for (const stale of before) fs.rmSync(path.join(out, stale));
  log(`${scene}: ${Object.keys(lines).length} clips @ ${rate} Hz, ${(total / 1024 / 1024).toFixed(1)} MB, playback ${narrator.rate ?? 1}x`);
}
