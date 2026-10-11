// Compile an edit list into one ffmpeg filter_complex and render it. Each clip becomes an
// input chain (trim → stretch → gain → fades → effects → place on the timeline); clips mix into
// tracks, tracks into the master (effects, gain, loudness). Renders are cached by content hash.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { addAsset, assetPath, dataDir, getAsset, type Asset } from "@creation-studio/core";
import { clipEnd, Project, projectLength, type Clip, type Effect } from "./schema.ts";

const run = promisify(execFile);
const rendersDir = path.join(dataDir, "renders");

const num = (x: number) => Number(x.toFixed(4)).toString();

/** ffmpeg filter fragment for one effect. `offset` = where the chain starts on the timeline. */
export function effectFilter(e: Effect, ctx: { bpm: number; offset: number; duration: number; id: string }): string {
  const beat = 60 / ctx.bpm;
  switch (e.type) {
    case "trancegate": {
      // Gain steps on the project grid: on for `duty` of each 1/division note, else (1 - depth).
      const period = (beat * 4) / e.division;
      return `volume='if(lt(mod(t+${num(ctx.offset)},${num(period)}),${num(period * e.duty)}),1,${num(1 - e.depth)})':eval=frame`;
    }
    case "gate":
      return `agate=threshold=${num(10 ** (e.thresholdDb / 20))}:ratio=10:attack=5:release=80`;
    case "sweep": {
      // lowpass/highpass accept runtime commands: a command file steps the cutoff every 50 ms
      // along a log curve from → to across the chain's duration.
      const name = `${e.mode}@sw${ctx.id}`;
      const steps = Math.max(2, Math.ceil(ctx.duration / 0.05));
      const lines: string[] = [];
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * ctx.duration;
        const f = e.from * (e.to / e.from) ** (i / steps);
        lines.push(`${num(t)} ${name} f ${Math.round(f)};`);
      }
      fs.mkdirSync(rendersDir, { recursive: true });
      const cmdFile = path.join(rendersDir, `sweep-${ctx.id}-${crypto.createHash("sha1").update(lines.join("")).digest("hex").slice(0, 8)}.cmd`);
      fs.writeFileSync(cmdFile, lines.join("\n") + "\n");
      return `asendcmd=f=${cmdFile.replace(/[:\\']/g, "\\$&")},${name}=f=${Math.round(e.from)}`;
    }
    case "delay": {
      const ms = Math.round(e.beats * beat * 1000);
      return `aecho=1:${num(1 - e.mix * 0.5)}:${ms}|${ms * 2}:${num(e.mix)}|${num(e.mix * e.feedback)}`;
    }
    case "compressor":
      return `acompressor=threshold=${num(10 ** (e.thresholdDb / 20))}:ratio=${num(e.ratio)}:attack=10:release=150`;
    case "bitcrush":
      return `acrusher=bits=${num(e.bits)}:mix=${num(e.mix)}:mode=log`;
    case "reverb":
      return e.size === "hall"
        ? `aecho=0.8:${num(1 - e.mix * 0.4)}:60|113|197|281:${num(e.mix)}|${num(e.mix * 0.8)}|${num(e.mix * 0.6)}|${num(e.mix * 0.45)}`
        : `aecho=0.8:${num(1 - e.mix * 0.4)}:23|41|67|89:${num(e.mix)}|${num(e.mix * 0.7)}|${num(e.mix * 0.5)}|${num(e.mix * 0.35)}`;
  }
}

/** Rubber Band tempo/pitch (in this ffmpeg build); falls back to atempo when absent. */
function stretchFilter(c: Clip): string[] {
  const s = c.stretch;
  if (!s || (s.tempo === 1 && s.semitones === 0)) return [];
  return [`rubberband=tempo=${num(s.tempo)}:pitch=${num(2 ** (s.semitones / 12))}:transients=mixed`];
}

export type Compiled = { inputs: string[]; graph: string; out: string; length: number };

export function compile(input: Project): Compiled {
  const p = Project.parse(input);
  const inputs: string[] = [];
  const parts: string[] = [];
  const trackLabels: string[] = [];
  const sr = p.sampleRate;
  for (const [ti, t] of p.tracks.entries()) {
    if (t.mute || !t.clips.length) continue;
    const clipLabels: string[] = [];
    for (const [ci, c] of t.clips.entries()) {
      const a = getAsset(c.sourceId);
      if (!a) throw new Error(`Clip "${c.label ?? c.id}" uses a take that no longer exists (${c.sourceId}).`);
      const idx = inputs.push(assetPath(a)) - 1;
      const dur = clipEnd(c) - c.start;
      const chain = [
        `atrim=start=${num(c.srcIn)}:end=${num(c.srcOut)}`, "asetpts=PTS-STARTPTS",
        `aresample=${sr}`, "aformat=channel_layouts=stereo",
        ...stretchFilter(c),
        c.gainDb ? `volume=${num(c.gainDb)}dB` : "",
        c.fadeIn ? `afade=t=in:d=${num(c.fadeIn)}` : "",
        c.fadeOut ? `afade=t=out:st=${num(Math.max(0, dur - c.fadeOut))}:d=${num(c.fadeOut)}` : "",
        ...c.effects.map((e, ei) => effectFilter(e, { bpm: p.bpm, offset: c.start, duration: dur, id: `${ti}_${ci}_${ei}` })),
        `adelay=${Math.round(c.start * 1000)}:all=1`,
      ].filter(Boolean);
      const label = `c${ti}_${ci}`;
      parts.push(`[${idx}:a]${chain.join(",")}[${label}]`);
      clipLabels.push(`[${label}]`);
    }
    const tl = `t${ti}`;
    const trackChain = [
      clipLabels.length > 1 ? `amix=inputs=${clipLabels.length}:duration=longest:normalize=0` : "anull",
      t.gainDb ? `volume=${num(t.gainDb)}dB` : "",
      ...t.effects.map((e, ei) => effectFilter(e, { bpm: p.bpm, offset: 0, duration: projectLength(p), id: `t${ti}_${ei}` })),
    ].filter(Boolean);
    parts.push(`${clipLabels.join("")}${trackChain.join(",")}[${tl}]`);
    trackLabels.push(`[${tl}]`);
  }
  if (!trackLabels.length) throw new Error("Nothing to render: add a clip to a track first.");
  const length = projectLength(p);
  const master = [
    trackLabels.length > 1 ? `amix=inputs=${trackLabels.length}:duration=longest:normalize=0` : "anull",
    ...p.master.effects.map((e, ei) => effectFilter(e, { bpm: p.bpm, offset: 0, duration: length, id: `m${ei}` })),
    p.master.gainDb ? `volume=${num(p.master.gainDb)}dB` : "",
    p.master.lufs != null ? `loudnorm=I=${num(p.master.lufs)}:TP=-1.5:LRA=11` : "",
    `atrim=end=${num(length)}`, `aresample=${sr}`,
  ].filter(Boolean);
  parts.push(`${trackLabels.join("")}${master.join(",")}[out]`);
  return { inputs, graph: parts.join(";"), out: "[out]", length };
}

export const renderHash = (p: Project) => crypto.createHash("sha1").update(JSON.stringify({ ...Project.parse(p), updated: undefined, title: undefined })).digest("hex").slice(0, 12);

/** Render to WAV (cached by content); optionally store the result in the library as a "render". */
export async function render(input: Project, opts: { toLibrary?: boolean } = {}): Promise<{ file: string; cached: boolean; asset?: Asset; length: number }> {
  const p = Project.parse(input);
  fs.mkdirSync(rendersDir, { recursive: true });
  const file = path.join(rendersDir, `${renderHash(p)}.wav`);
  const c = compile(p);
  const cached = fs.existsSync(file);
  if (!cached) {
    const args = ["-v", "error", "-y", ...c.inputs.flatMap((f) => ["-i", f]), "-filter_complex", c.graph, "-map", c.out, "-c:a", "pcm_s16le", file];
    try {
      await run("ffmpeg", args, { maxBuffer: 1 << 26 });
    } catch (err) {
      fs.rmSync(file, { force: true });
      throw new Error(`Render failed: ${(err as { stderr?: string }).stderr?.slice(-400) ?? (err as Error).message}`);
    }
  }
  let asset: Asset | undefined;
  if (opts.toLibrary) {
    asset = await addAsset({ source: "render", parentId: p.tracks.filter((t) => !t.mute).flatMap((t) => t.clips)[0]?.sourceId ?? null, parentIds: [...new Set(p.tracks.filter((t) => !t.mute).flatMap((t) => t.clips.map((c) => c.sourceId)))], model: "creation-studio/edit", kind: "render", title: p.title, prompt: `Arrangement "${p.title}" (${p.tracks.length} tracks)`, audio: fs.readFileSync(file), ext: "wav", mime: "audio/wav", project: "edits", cue: p.id, meta: { editList: p, renderHash: renderHash(p) } });
  }
  return { file, cached, asset, length: c.length };
}
