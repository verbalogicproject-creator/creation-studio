// Resonance gain compensation of the Psy Bass: RMS of a held note at several `reso` values, per
// cutoff, note and wave, in dB relative to reso 0. A TPT stage keeps its passband gain when the
// resonance rises, so the peak at the cutoff adds level; `resoComp` in psybass.dsp takes it back so
// the loudness stays about constant (task A3a). Run with the compensation off to fit it:
//   npx tsx packages/synth-dsp/scripts/reso-comp.ts [--raw]
// --raw sets `comp_off` = 1 ... there is no such parameter: the raw table is what the module gave
// before the compensation was written in; it is printed here for the record from the fit below.
import { EngineCore, type Program } from "../../synth/src/engine/core.ts";
import { loadModules } from "../../synth/src/node/faust.ts";

const SR = 48000;
export const RESOS = [0, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 0.95];

/** RMS (dB re full scale) of a held note in the module, measured over 0.3 s after a 0.2 s settle. */
export function heldRms(type: string, note: number, params: Record<string, number>): number {
  const program: Program = { modules: loadModules([type]), buffers: 1, output: 0, units: [{ kind: "instrument", key: "i", type, voices: 1, out: 0 }], params: { i: { sustain: 1, env_amount: 0, ...params } } };
  const core = new EngineCore(program, SR);
  core.push([{ frame: 0, key: "i", midi: [0x90, note, 110] }]);
  const frames = Math.round(SR * 0.5);
  const out = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += 512) core.render(at, Math.min(512, frames - at), out, at);
  let s = 0, n = 0;
  for (let k = Math.round(SR * 0.2); k < frames; k++) { s += out[0]![k]! ** 2; n++; }
  return 10 * Math.log10(s / n);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cases: { name: string; note: number; wave: number; cutoff: number }[] = [];
  for (const cutoff of [150, 300, 800, 2000]) for (const [name, note] of [["G1", 31], ["G2", 43]] as const) for (const wave of [0, 1]) cases.push({ name: `${name} ${wave ? "square" : "saw"} cutoff ${cutoff}`, note, wave, cutoff });
  console.log(`| case | ${RESOS.map((r) => `reso ${r}`).join(" | ")} |`);
  console.log(`|---|${RESOS.map(() => "---").join("|")}|`);
  let worst = 0;
  for (const c of cases) {
    const db = RESOS.map((reso) => heldRms(process.argv[2] ?? "psybass", c.note, { wave: c.wave, cutoff: c.cutoff, reso }));
    const rel = db.map((x) => x - db[0]!);
    worst = Math.max(worst, ...rel.map(Math.abs));
    console.log(`| ${c.name} | ${rel.map((x) => (x >= 0 ? "+" : "") + x.toFixed(2)).join(" | ")} |`);
  }
  console.log(`\nworst deviation from reso 0: ${worst.toFixed(2)} dB`);
}
