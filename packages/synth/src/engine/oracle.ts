// Oracle's engine unit (C2 foundation stub, 2026-10-14). Lane E (oracle-engine) fills it: one AudioPlayer sharing
// `program.samples`, one current cell per row, quantised launches (engine/launch.ts), stop, scenes, the keys mode and the
// stem switch, all fed by `core.updateOracle` (value-only, so a new cell never rebuilds the program). Until then the unit is silent.
// Plan: docs/synth/plans/oracle-2026-10-13.md, "Engine".

/** What the compiled program carries for an Oracle channel: its key and output buffer. Cells reach it through `updateOracle`, never through the program. */
export type OracleUnit = { kind: "oracle"; key: string; type: string; out: number };
