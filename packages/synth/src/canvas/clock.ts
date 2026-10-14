import type { Program } from "../engine/core.ts";

/** Clock controls retained by a tight loop. Shared by scheduled windows,
 * light-engine arm/update and seeks; installed effects use their usual hooks. */
export function canvasClockValues(program: Pick<Program, "units" | "params">, beat: number, bpm: number) {
  return program.units.flatMap((u) => u.kind === "effect" && u.type.startsWith("canvas:")
    ? Object.keys(program.params?.[u.key] ?? {}).filter((p) => p.endsWith("/bpm") || p.endsWith("/beat")).map((param) => ({ key: u.key, param, value: param.endsWith("/bpm") ? bpm : beat })) : []);
}
