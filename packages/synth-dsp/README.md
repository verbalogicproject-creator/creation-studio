# @creation-studio/synth-dsp

The DSP modules: Faust sources compiled to WebAssembly, with a descriptor of measured facts per module.

| Path | What |
|---|---|
| `dsp/*.dsp` | One module each (instruments and effects, e.g. `kick`, `psybass`, `acid`, `fm`, `psyfx`, `perc`, `proeq`, `profilter`, `procomp`, `drive`, `space3d`, the utilities `blend`, `utility`, `crossover`, `mix`) |
| `dsp/*.lib` | Our shared DSP libraries (`fm.lib`, `vowel.lib`, `modfx.lib`, `mfilter.lib`). The build inlines them, because this Faust has no cross-file import |
| `scripts/build.ts` | Compiles `dsp/<id>.dsp` to `apps/web/public/wam/<id>/`, then records each module's facts in `descriptor.json`: JS imports (the build fails on one not on the allow-list in `facts.ts`), parameters, latency, licence. Ports are explicit in `scripts/facts.ts` `PORTS` |
| `scripts/measure.ts` | CPU measurement. Descriptors store **phone-core units**: `new_pc × 4.335 / proeq_pc`, against the Pro EQ 0.1.0 reference build (`test/fixtures/proeq-v0.1.0.dsp`) |
| `scripts/licence.ts` | Licence scanner: shipped code stays permissive; GPL only in `packages/*-gpl/` |
| `scripts/audition-*.ts` | Offline renders for the user's ear (they go to `~/Downloads/`) |
| `src/*.mjs` | Equation and vowel tables shared by the DSP generator, the faces and the tests |
| `spikes/` | Measured experiments kept outside the build |

**Gotcha:** `x*x` compiles to a JS `powf` call per sample; use `sq()`.

## Commands

`npm -w packages/synth-dsp run build -- <id>` builds one module. Afterwards, restore the other modules' descriptors if the build touched them, and log PC numbers in `LABS.md`.

## Tests

`npx vitest run packages/synth-dsp`. Never pin a measured `cpu` or level.
