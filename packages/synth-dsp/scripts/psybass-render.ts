// Offline Psy Bass renderer for tests and auditions: any module folder (the committed one or the frozen 0.3.0 fixture),
// notes with optional slides, parameter changes at chosen blocks. Same path as audition-lib (128-frame blocks).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error faustwasm ships no types for the deep ESM path
import { FaustPolyDspGenerator } from "@grame/faustwasm/dist/esm/index.js";

export const SR = 48000, BLOCK = 128;
export const wamPsybass = join(dirname(fileURLToPath(import.meta.url)), "../../../apps/web/public/wam/psybass");
export const fixture030 = join(dirname(fileURLToPath(import.meta.url)), "../test/fixtures/psybass-v0.3.0");
export type Note = { start: number; duration: number; pitch: number; velocity?: number };
export type Change = { at: number; params: Record<string, number> };
const cache = new Map<string, Promise<{ module: WebAssembly.Module; mixer: WebAssembly.Module; meta: string; name: string; voices: number }>>();

function load(dir: string) {
  let hit = cache.get(dir);
  if (!hit) {
    hit = (async () => {
      if (!existsSync(join(dir, "dsp-module.wasm"))) throw new Error(`no module in ${dir}`);
      const meta = readFileSync(join(dir, "dsp-meta.json"), "utf8");
      const voices = JSON.parse(readFileSync(join(dir, "descriptor.json"), "utf8")).faustMeta?.voices ?? 16;
      return { module: await WebAssembly.compile(readFileSync(join(dir, "dsp-module.wasm"))), mixer: await WebAssembly.compile(readFileSync(join(dir, "mixer-module.wasm"))), meta, name: JSON.parse(meta).name as string, voices };
    })();
    cache.set(dir, hit);
  }
  return hit;
}

/** Render `seconds` of stereo audio. Note times are floored to the block they fall in; `changes` apply at their time, also block-floored. */
export async function renderPsybass(dir: string, notes: readonly Note[], seconds: number, params: Record<string, number> = {}, changes: readonly Change[] = []): Promise<Float32Array[]> {
  const m = await load(dir);
  const gen = new FaustPolyDspGenerator();
  const dsp = await gen.createOfflineProcessor(SR, BLOCK, m.voices, { module: m.module, json: m.meta, soundfiles: {} }, m.mixer);
  const setP = (p: Record<string, number>) => { for (const [k, v] of Object.entries(p)) dsp.setParamValue(`/${m.name}/${k}`, v); };
  setP(params);
  dsp.start();
  const q = (t: number) => Math.floor(Math.round(t * SR * 1e6) / 1e6 / BLOCK) * BLOCK;
  const ev: { f: number; on: boolean; pitch: number; vel: number }[] = [];
  for (const n of notes) {
    ev.push({ f: q(n.start), on: true, pitch: n.pitch, vel: n.velocity ?? 0.9 });
    ev.push({ f: Math.max(q(n.start + n.duration), q(n.start) + BLOCK), on: false, pitch: n.pitch, vel: 0 });
  }
  ev.sort((a, b) => a.f - b.f || Number(a.on) - Number(b.on));
  const ch = [...changes].map((c) => ({ f: q(c.at), params: c.params })).sort((a, b) => a.f - b.f);
  const total = Math.ceil(seconds * SR / BLOCK) * BLOCK;
  const l = new Float32Array(total), r = new Float32Array(total), outs = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  let e = 0, c = 0;
  for (let f = 0; f < total; f += BLOCK) {
    while (c < ch.length && ch[c]!.f <= f) setP(ch[c++]!.params);
    while (e < ev.length && ev[e]!.f <= f) { const x = ev[e++]!; if (x.on) dsp.keyOn(0, x.pitch, Math.round(x.vel * 127)); else dsp.keyOff(0, x.pitch, 0); }
    dsp.compute([], outs);
    l.set(outs[0]!, f); r.set(outs[1] ?? outs[0]!, f);
  }
  dsp.stop();
  return [l, r];
}
