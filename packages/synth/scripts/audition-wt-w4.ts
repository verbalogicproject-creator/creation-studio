// Six raw solo engine auditions, no normalization; coordinator copies these to Downloads.
// node --import tsx packages/synth/scripts/audition-wt-w4.ts /tmp/wt-w4-audition
import fs from "node:fs";
import path from "node:path";
import { decodeWav, Song } from "../src/index.ts";
import { renderSongToFile } from "../src/node/render.ts";
const dir = process.argv[2];
if (!dir) throw new Error("Give an output directory.");
fs.mkdirSync(dir, { recursive: true });
const facts = [];
for (const id of ["wt-w4-fm-bell", "wt-w4-sync-sweep", "wt-w4-remapped-growl"]) {
  const sound = JSON.parse(fs.readFileSync(path.join("apps/web/public/sounds/wavetable", id + ".json"), "utf8"));
  for (const enabled of [false, true]) {
    const name = id + (enabled ? "-warp" : "-dry");
    const params = { ...sound.params, ...(enabled ? {} : { osc1_warp: 0, osc1_warp_amt: 0, mod1_depth: 0 }) };
    const notes = Array.from({ length: 8 }, (_, i) => ({ id: `n${i}`, pitch: (id.includes("growl") ? [48, 55, 51, 60] : [72, 76, 79, 84])[i % 4]!, start: i, duration: .65, velocity: .8, slide: false }));
    const song = Song.parse({ schemaVersion: 1, id: "wt-w4-audition", title: name, seed: 42, created: "2026-10-13", updated: "2026-10-13", tempo: [{ beat: 0, bpm: 145 }],
      channels: [{ id: "wt", name, kind: "instrument", volDb: 0, instrument: { nodes: [{ id: "inst", module: sound.module, state: { params, data: sound.data } }] } }],
      patterns: [{ id: "p", name, kind: "midi", lengthBeats: 8, notes: { wt: notes } }], lanes: [{ id: "l", blocks: [{ id: "b", pattern: "p", start: 0, length: 8 }] }] });
    const file = path.join(dir, name + ".wav"); renderSongToFile(song, file, { sampleRate: 48000, tailSeconds: 1, format: "f32" });
    fs.writeFileSync(path.join(dir, name + ".song.json"), JSON.stringify(song, null, 2) + "\n");
    const wav = decodeWav(fs.readFileSync(file)); let peak = 0, sum = 0, n = 0;
    for (const channel of wav.channels) for (const value of channel) {
      if (!Number.isFinite(value)) throw new Error(`Nonfinite ${name}`);
      peak = Math.max(peak, Math.abs(value)); sum += value * value; n++;
    }
    if (peak >= 1) throw new Error(`Clipping ${name}`);
    const fact = { name, peakDbFS: 20 * Math.log10(peak), rmsDbFS: 10 * Math.log10(sum / n), finite: true, frames: wav.channels[0]!.length };
    facts.push(fact); console.log(fact);
  }
}
fs.writeFileSync(path.join(dir, "measurements.json"), JSON.stringify(facts, null, 2) + "\n");
