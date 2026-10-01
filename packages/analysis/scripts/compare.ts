// Scores our own tempo and key (dsp.ts) against the essentia.js numbers stored in the library records, and against the BPM
// and key the prompt asked for. READ ONLY: the library is never written. Run: npx tsx packages/analysis/scripts/compare.ts [limit]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { assetPath, listAssets } from "@creation-studio/core";
import { analyseKey, analyseTempo } from "../src/dsp.ts";
import { askedFromPrompt, keyMatch } from "../src/index.ts";

const limit = Number(process.argv[2] ?? 5000);
const decode = (file: string) => {
  const b = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-t", "240", "-ac", "1", "-ar", "44100", "-f", "f32le", "-"], { maxBuffer: 1 << 29 });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const within = (a: number, b: number, tol: number) => b > 0 && Math.abs(a - b) / b <= tol;
const octave = (a: number, b: number) => [1, 2, 0.5, 1.5, 2 / 3].some((f) => within(a, b * f, 0.02));

type Row = { askedKey?: string | null; id: string; ref: number | null; asked: number | null; bpm: number; conf: number; refKey: string | null; key: string; kconf: number; tune: number; match: string; sec: number };
const rows: Row[] = [];
for (const a of (process.env.ONLY_B ? [] : listAssets({ limit })).filter((x) => x.kind !== "voice" && x.kind !== "image" && (x.bpm || x.key))) {
  let file: string;
  try { file = assetPath(a); } catch { continue; }
  if (!fs.existsSync(file)) continue;
  try {
    const x = decode(file), t0 = performance.now();
    const t = analyseTempo(x), k = analyseKey(x);
    const key = `${k.key} ${k.scale}`;
    rows.push({ askedKey: askedFromPrompt(a.prompt).key, id: a.id, ref: a.bpm, asked: askedFromPrompt(a.prompt).bpm, bpm: t.bpm, conf: t.confidence, refKey: a.key, key, kconf: k.strength, tune: k.tuningCents, match: a.key ? keyMatch(a.key, key).verdict : "-", sec: (performance.now() - t0) / 1000 });
  } catch (e) { console.error("skip", a.id, String(e).slice(0, 80)); }
}
const withRef = rows.filter((r) => r.ref);
const exact = withRef.filter((r) => within(r.bpm, r.ref!, 0.02)).length, oct = withRef.filter((r) => octave(r.bpm, r.ref!)).length;
const withAsk = rows.filter((r) => r.asked);
const askExact = withAsk.filter((r) => within(r.bpm, r.asked!, 0.02)).length, askOct = withAsk.filter((r) => octave(r.bpm, r.asked!)).length;
const refAskExact = withAsk.filter((r) => r.ref && within(r.ref, r.asked!, 0.02)).length, refAskOct = withAsk.filter((r) => r.ref && octave(r.ref, r.asked!)).length;
const withKey = rows.filter((r) => r.refKey);
const kExact = withKey.filter((r) => r.match === "match").length, kClose = withKey.filter((r) => r.match === "close").length;
const pc = (a: number, b: number) => `${a}/${b} = ${((100 * a) / Math.max(1, b)).toFixed(1)} %`;
console.log(`takes with audio and an essentia record: ${rows.length}`);
console.log(`tempo vs essentia   (within 2 %): ${pc(exact, withRef.length)};  octave-tolerant: ${pc(oct, withRef.length)}`);
console.log(`tempo vs the prompt (within 2 %): ours ${pc(askExact, withAsk.length)}, octave-tolerant ${pc(askOct, withAsk.length)};  essentia ${pc(refAskExact, withAsk.length)}, octave-tolerant ${pc(refAskOct, withAsk.length)}`);
console.log(`key vs essentia: exact ${pc(kExact, withKey.length)}; relative/fifth/parallel near-misses ${pc(kClose, withKey.length)}`);
const withAskKey = rows.filter((r) => r.askedKey);
console.log(`key vs the prompt: ours exact ${pc(withAskKey.filter((r) => keyMatch(r.askedKey!, r.key).verdict === "match").length, withAskKey.length)}, near ${pc(withAskKey.filter((r) => keyMatch(r.askedKey!, r.key).verdict === "close").length, withAskKey.length)}; essentia exact ${pc(withAskKey.filter((r) => r.refKey && keyMatch(r.askedKey!, r.refKey).verdict === "match").length, withAskKey.length)}, near ${pc(withAskKey.filter((r) => r.refKey && keyMatch(r.askedKey!, r.refKey).verdict === "close").length, withAskKey.length)}`);
console.log(`mean analysis time ${(rows.reduce((s, r) => s + r.sec, 0) / Math.max(1, rows.length)).toFixed(2)} s per take`);
console.log("\nTempo disagreements (not within 2 %): id | essentia | prompt | ours | conf");
for (const r of withRef.filter((r) => !within(r.bpm, r.ref!, 0.02))) console.log(`${r.id.slice(0, 8)} | ${r.ref} | ${r.asked ?? "-"} | ${r.bpm} | ${r.conf}${octave(r.bpm, r.ref!) ? " (octave)" : ""}`);
console.log("\nKey disagreements: id | essentia | ours | verdict | conf | tuning");
for (const r of withKey.filter((r) => r.match !== "match")) console.log(`${r.id.slice(0, 8)} | ${r.refKey} | ${r.key} | ${r.match} | ${r.kconf} | ${r.tune}c`);

// ---------- Part B: engine renders with a known tempo (kick + offbeat bass, the hard octave case) ----------
import os from "node:os";
import path from "node:path";
import { psyPattern, Song } from "../../synth/src/index.ts";
import { renderSongToFile } from "../../synth/src/node/index.ts";
const node = (id: string, type: string, params: Record<string, number> = {}) => ({ id, module: { id: type, version: "0.1.0" }, state: { params } });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cmp-"));
let okExact = 0, okOct = 0, total = 0;
console.log("\nPart B, renders with a known tempo: truth | ours | conf");
for (const style of (process.env.STYLE ? [process.env.STYLE as "roll"] : ["roll", "gallop"] as const)) for (const bpm of (process.env.BPMS ? process.env.BPMS.split(",").map(Number) : [100, 120, 130, 138, 145, 150, 160, 174])) {
  const p = psyPattern({ idPrefix: "p", bars: 4, style });
  const song = Song.parse({
    schemaVersion: 1, id: "t", title: "T", created: "x", updated: "x", tempo: [{ beat: 0, bpm }],
    channels: [{ id: "kick", name: "Kick", kind: "instrument", instrument: { nodes: [node("inst", "kick")] } }, { id: "bass", name: "Bass", kind: "instrument", instrument: { nodes: [node("inst", "psybass", { cutoff: 500, sustain: 1 })] } }],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 16, notes: { kick: p.kick, bass: p.bass } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 16 * Math.ceil((bpm * 24) / 60 / 16) }] }],
  });
  const file = path.join(dir, `${style}-${bpm}.wav`);
  renderSongToFile(song, file, { tailSeconds: 0.5 });
  const t = analyseTempo(decode(file));
  total++;
  if (within(t.bpm, bpm, 0.02)) okExact++;
  if (octave(t.bpm, bpm)) okOct++;
  console.log(`${style} ${bpm} | ${t.bpm} | ${t.conf ?? t.confidence}${within(t.bpm, bpm, 0.02) ? "" : octave(t.bpm, bpm) ? " (octave)" : " WRONG"}`);
}
console.log(`renders: exact ${okExact}/${total}, octave-tolerant ${okOct}/${total}`);
fs.rmSync(dir, { recursive: true, force: true });
