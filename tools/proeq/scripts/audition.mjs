import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { defaults, parameters, TYPES, SLOPES } from "../src/model.mjs";
import { testSignal, encodeWav } from "../src/analysis.mjs";

const checkout = resolve(process.env.PROEQ_DAW_PATH ?? fileURLToPath(new URL("../../../", import.meta.url)));
process.env.STUDIO_WAM_DIR = fileURLToPath(new URL("../dist/", import.meta.url));
const { EngineCore } = await import(pathToFileURL(`${checkout}/packages/synth/src/engine/core.ts`));
const { loadModules } = await import(pathToFileURL(`${checkout}/packages/synth/src/node/faust.ts`));
const modules = loadModules(["proeq"]), sr = 48000, frames = sr * 2;
const pink = testSignal("pink", sr, 2);
const mix = pink.map((channel, c) => Float32Array.from(channel, (noise, i) => {
  const t = i / sr, beat = t % .4, kick = .18 * Math.exp(-beat * 32) * Math.sin(2 * Math.PI * (55 * beat + 8 * (1 - Math.exp(-beat * 30))));
  const note = [110, 130.8128, 164.8138, 146.8324][Math.floor(t / .4) % 4];
  return noise * .12 + kick + .08 * Math.sin(2 * Math.PI * note * t) + .035 * Math.sin(2 * Math.PI * (c ? 880 : 660) * t);
}));
const directory = new URL("../artifacts/auditions/", import.meta.url); await mkdir(directory, { recursive: true });
const render = (input, band, sweep = false) => {
  const state = defaults(); Object.assign(state.bands[0], { used: true, on: true, ...band });
  const program = { modules, buffers: 2, units: [{ kind: "clear", buf: 0 }, { kind: "audio", key: "input", out: 0, stretch: "rate" },
    { kind: "effect", key: "master/proeq", type: "proeq", in: [0], out: 1 }], output: 1,
    params: { "master/proeq": parameters(state) }, samples: { audition: { rate: sr, channels: input } } };
  const engine = new EngineCore(program, sr), out = [new Float32Array(frames), new Float32Array(frames)];
  const events = [{ frame: 0, key: "input", audio: { id: "fixture", asset: "audition", startFrame: 0, endFrame: frames, src0: 0, rate: 1, srcIn: 0, loop: false, fadeIn: false, fadeOut: false } }];
  if (sweep) for (let frame = 0; frame < frames; frame += 128) events.push({ frame, key: "master/proeq", param: "b1_freq", value: 40 * (18000 / 40) ** (frame / frames) });
  events.sort((a, b) => a.frame - b.frame); engine.push(events); engine.render(0, frames, out); return out;
};
const manifest = [];
for (const [name, input] of [["pink", pink], ["synthetic-mix", mix]]) {
  for (let type = 0; type < 6; type++) {
    const out = render(input, { type, freq: 40, gain: 9, q: .8 }, true), file = `${name}-${TYPES[type].toLowerCase().replaceAll(" ", "-")}-sweep.wav`;
    await writeFile(new URL(file, directory), Buffer.from(encodeWav(...out, sr))); manifest.push({ file, duration: 2, description: "40 Hz–18 kHz centre sweep; +9 dB on gain shapes" });
  }
}
for (const type of [3, 4]) for (let slope = 0; slope < 6; slope++) {
  const out = render(pink, { type, slope, freq: 1000 }), file = `${TYPES[type].toLowerCase()}-${SLOPES[slope]}db.wav`;
  await writeFile(new URL(file, directory), Buffer.from(encodeWav(...out, sr))); manifest.push({ file, duration: 2, description: "1 kHz cut, neutral Butterworth Q" });
}
await writeFile(new URL("manifest.json", directory), JSON.stringify(manifest, null, 2));
console.log(`Rendered ${manifest.length} original audition WAVs through the existing DAW engine into ${fileURLToPath(directory)}.`);
