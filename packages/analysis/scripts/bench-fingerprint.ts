// Reproducible AL2 measurement, always in fresh disposable data. No measured gate values.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "al2-bench-"));
process.env.STUDIO_DATA = scratch;
process.env.STUDIO_DAILY_USD = "0";
const { Song } = await import("@creation-studio/synth");
const { renderSongToFile } = await import("@creation-studio/synth/node");
const { database, dbFile } = await import("@creation-studio/core");
const { fingerprintReference, identifyAudio } = await import("../src/fingerprint/index.ts");
const run = promisify(execFile);

try {
  let seed = 1729;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const seconds = 60, beats = seconds * 2;
  const notes = Array.from({ length: beats * 2 }, (_, i) => ({ id: `n${i}`, pitch: 48 + Math.floor(random() * 36), start: i * 0.5 + 0.04, duration: 0.25 + random() * 0.2, velocity: 0.55 + random() * 0.4 }));
  const song = Song.parse({ schemaVersion: 1, id: "al2-bench", title: "Known FM sequence", created: "x", updated: "x", tempo: [{ beat: 0, bpm: 120 }],
    channels: [{ id: "lead", name: "FM", kind: "instrument", instrument: { nodes: [{ id: "inst", module: { id: "fm", version: "0.1.0" }, state: { params: { m1_index: 3, m2_to_c: 0.5, unison: 1 } } }] }, volDb: -8 }],
    patterns: [{ id: "p", kind: "midi", name: "Sequence", lengthBeats: beats, notes: { lead: notes } }], lanes: [{ id: "l", blocks: [{ id: "b", pattern: "p", start: 0, length: beats }] }],
  });
  const file = path.join(scratch, "render.wav"), query = path.join(scratch, "excerpt.wav");
  renderSongToFile(song, file, { tailSeconds: 0 });
  const db = database();
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  const baseline = fs.statSync(dbFile).size;
  const start = performance.now();
  const index = await fingerprintReference(file, "own synth fixture");
  const indexWallSeconds = (performance.now() - start) / 1000;
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  const addedBytes = fs.statSync(dbFile).size - baseline;
  await run("ffmpeg", ["-v", "error", "-nostdin", "-y", "-i", file, "-af", "atrim=start=5.137:duration=6,asetpts=PTS-STARTPTS,volume=0.5011872336,lowpass=f=4000", query]);
  const queryStart = performance.now();
  const report = await identifyAudio(query, { excerpt: true });
  const querySeconds = (performance.now() - queryStart) / 1000;
  const repeatStart = performance.now();
  await fingerprintReference(file);
  const cachedIndexSeconds = (performance.now() - repeatStart) / 1000;
  console.log(JSON.stringify({ fixture: "60 s own FM render, 6 s -6 dB low-pass excerpt", sampleRate: 48000,
    indexWallSeconds, processingSeconds: index.processingSeconds, secondsPerMinute: indexWallSeconds * 60 / seconds,
    addedDatabaseBytes: addedBytes, bytesPerHour: addedBytes * 3600 / seconds, landmarkCount: index.landmarkCount,
    querySeconds, cachedIndexSeconds, matches: report.matches.map((m) => ({ method: m.method, offsetSeconds: m.offsetSeconds, confidence: m.confidence })),
    provenance: index.provenance,
  }, null, 2));
} finally {
  database().close();
  fs.rmSync(scratch, { recursive: true, force: true });
}
