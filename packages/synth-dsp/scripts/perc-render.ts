// Sample-accurate auditions through the DAW's live/offline engine, no browser.
import { EngineCore, type EngineEvent, type ModuleCode, type Program } from "../../synth/src/engine/core.ts";
import { loadModuleCode } from "../../synth/src/node/faust.ts";
export const SR = 48000;
export type PercNote = { start: number; duration?: number; pitch?: number; velocity?: number; key?: string };
export function percProgram(params: Record<string, number> = {}, voices = 4, code = loadModuleCode("perc")): Program {
  return { modules: { perc: code }, buffers: 1, output: 0,
    units: [{ kind: "instrument", key: "i", type: "perc", voices, out: 0 }], params: { i: { bpm: 145, ...params } } };
}
export function noteEvents(notes: readonly PercNote[]): EngineEvent[] {
  return notes.flatMap((n) => [
    { frame: Math.round(n.start * SR), key: n.key ?? "i", midi: [0x90, n.pitch ?? 42, Math.round((n.velocity ?? 0.85) * 127)] },
    { frame: Math.round((n.start + (n.duration ?? 0.04)) * SR), key: n.key ?? "i", midi: [0x80, n.pitch ?? 42, 0] },
  ]);
}
export function renderProgram(program: Program, seconds: number, events: EngineEvent[], chunks: readonly number[] = [128]) {
  const core = new EngineCore(program, SR);
  core.push(events);
  const frames = Math.round(seconds * SR), audio = [new Float32Array(frames), new Float32Array(frames)];
  const block = [new Float32Array(128), new Float32Array(128)];
  for (let at = 0, step = 0; at < frames; step++) {
    const n = Math.min(chunks[step % chunks.length]!, frames - at);
    core.render(at, n, block);
    for (let c = 0; c < 2; c++) audio[c]!.set(block[c]!.subarray(0, n), at);
    at += n;
  }
  return audio;
}
export const renderPerc = (params: Record<string, number>, seconds: number, notes: readonly PercNote[], extra: EngineEvent[] = [], voices = 4, code?: ModuleCode) =>
  renderProgram(percProgram(params, voices, code), seconds, [...noteEvents(notes), ...extra]);
