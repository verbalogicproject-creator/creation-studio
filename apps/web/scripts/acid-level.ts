// B18: how loud is a NEW Acid track with the Classic Sound? Renders it alone (the other channels muted, the master limiter bypassed so the peak is the track's own)
// at 0 dB and prints the sample peak, so the track's default volume can be chosen to peak around the target. Not a test: the number is not pinned anywhere.
//   flock /root/projects/.heavy.lock npx tsx apps/web/scripts/acid-level.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyCommands } from "../../../packages/synth/src/commands.ts";
import { renderSongToFile } from "../../../packages/synth/src/node/render.ts";
import { addTrackCommands } from "../src/pages/Synth/addtrack.ts";
import { psyTemplate } from "../src/pages/Synth/template.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "out/acid-level");
fs.mkdirSync(out, { recursive: true });
const classic = JSON.parse(fs.readFileSync(path.join(here, "../public/sounds/acid/acid-classic.json"), "utf8")) as { params: Record<string, number> };

function peakOf(volDb: number | undefined, params: Record<string, number>): number {
  const base = psyTemplate();
  let song = applyCommands(base, addTrackCommands(base, "acid")!).song;
  song = structuredClone(song);
  for (const c of song.channels) c.mute = c.id !== "acid1";
  const acid = song.channels.find((c) => c.id === "acid1")!;
  if (volDb !== undefined) acid.volDb = volDb;
  acid.instrument!.nodes[0]!.state.params = { ...params };
  for (const n of song.master.inserts.nodes) if (n.module.id === "limiter") n.bypass = true;
  const file = path.join(out, `acid-${volDb ?? "default"}.wav`);
  renderSongToFile(song, file, { from: 0, to: 16, tailSeconds: 0.5, format: "f32" });
  const b = fs.readFileSync(file);
  let pk = 0;
  for (let i = 44; i < b.length; i += 4) pk = Math.max(pk, Math.abs(b.readFloatLE(i)));
  return 20 * Math.log10(pk);
}

// The track as Add track makes it (its params are only dist_type 0: the module's own defaults) and with the Classic Sound's values.
for (const [name, params] of [["as added (defaults)", { dist_type: 0 }], ["classic", classic.params]] as const) {
  console.log(name.padEnd(22), "peak at the track's own fader:", peakOf(undefined, params).toFixed(1), "dBFS");
}
