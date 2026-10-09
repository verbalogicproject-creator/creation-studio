// How loud is a NEW FM track (the module's own defaults, the sixteenth-note pattern Add track gives it) at a 0 dB fader? Prints the sample peak so
// TRACK_DB.fm (addtrack.ts) can be chosen to put it about -8 dBFS. Not a test: nothing is pinned.
//   flock /root/projects/.heavy.lock npx tsx apps/web/scripts/fm-track-level.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyCommands } from "../../../packages/synth/src/commands.ts";
import { renderSongToFile } from "../../../packages/synth/src/node/render.ts";
import { addTrackCommands } from "../src/pages/Synth/addtrack.ts";
import { psyTemplate } from "../src/pages/Synth/template.ts";

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "out/fm-track-level");
fs.mkdirSync(out, { recursive: true });
const base = psyTemplate();
const song = structuredClone(applyCommands(base, addTrackCommands(base, "fm")!).song);
for (const c of song.channels) c.mute = c.id !== "fm1";
song.channels.find((c) => c.id === "fm1")!.volDb = 0;
for (const n of song.master.inserts.nodes) if (n.module.id === "limiter") n.bypass = true;
const file = path.join(out, "fm.wav");
renderSongToFile(song, file, { from: 0, to: 4, tailSeconds: 0.5, format: "f32" });
const b = fs.readFileSync(file);
let pk = 0;
for (let i = 44; i + 4 <= b.length; i += 4) pk = Math.max(pk, Math.abs(b.readFloatLE(i)));
console.log("new FM track at 0 dB fader peaks", (20 * Math.log10(pk)).toFixed(1), "dBFS");
