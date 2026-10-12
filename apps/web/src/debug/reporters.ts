// Sensors shared by the page and desk. No view, song mutation or audio scheduling lives here.
import { director } from "./director.ts";

export type LiveSnapshot = { armed?: string | null; mode?: "light" | "shared"; workletArmed?: boolean; quanta?: number; monitoring?: boolean };
export function noteInput(detail: string, accepted = true, reason = "passes input and channel filters") {
  const id = director.begin("note", detail);
  director.stage(id, "input", true, detail);
  director.stage(id, "router", accepted, reason);
  if (!accepted) director.end(id);
  return id;
}
const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Called after noteOn, and deliberately not awaited by the player. */
export async function noteTail(id: string, before: LiveSnapshot, stats: () => LiveSnapshot, output: () => Promise<string>, expected?: { channel: string; mode: "light" | "shared" } | null) {
  try {
    // Start the 150 ms level window at noteOn, in parallel with the 100 ms worklet check.
    const level = Promise.resolve().then(output).catch((e: unknown) => `Output unavailable: ${String(e)}`);
    await later(100);
    try {
      const live = stats();
      if (expected === null || (!expected && before.armed === null)) {
        director.stage(id, "worklet", null, "Unarmed note used the render-ahead path");
      } else {
        const light = (expected?.mode ?? before.mode) === "light";
        const channel = expected?.channel ?? before.armed;
        const ok = live.armed === channel && live.mode === (expected?.mode ?? before.mode) && (light ? live.workletArmed === true && (live.quanta ?? 0) > (before.quanta ?? 0) : live.monitoring === true);
        if (!ok) rememberProblem(light ? `Worklet ${live.workletArmed ? "stalled" : "not armed"}, ${live.quanta ?? 0} quanta` : "Shared monitoring off");
        director.stage(id, "worklet", ok, light ? `${live.workletArmed ? "armed" : "not armed"}, ${live.quanta ?? 0} quanta (${(live.quanta ?? 0) - (before.quanta ?? 0)} new)` : `shared monitoring ${live.monitoring === true ? "on" : "off"}`);
      }
    } catch (e) { director.stage(id, "worklet", false, `Live stats unavailable: ${String(e)}`); }
    director.stage(id, "output", null, await level);
  } finally { director.end(id); }
}

const words = (value: unknown) => { try { return typeof value === "string" ? value : JSON.stringify(value); } catch { return "Endpoint could not be serialized"; } };
export function cableJourney(source: unknown, target: unknown, ok: boolean, detail: string, revision?: number) {
  if (!ok) rememberProblem(detail);
  const id = director.begin("cable", "Cable");
  director.stage(id, "source", null, words(source));
  director.stage(id, "target", null, words(target));
  director.stage(id, "legal", ok, detail);
  director.stage(id, "commit", ok, ok ? `revision ${revision}` : detail);
  director.end(id);
}

/** A take deliberately lasts longer than the director's lost-stage timeout. Capture facts during it and emit on stop. */
export function completeTake(take: { channel: string; arm: string; countIn: string; notes: number; started: number } | undefined, ok: boolean | null, detail: string) {
  if (!take) return;
  const id = director.begin("record", `Take on ${take.channel}`);
  director.stage(id, "arm", take.channel !== "none" ? true : ok === null ? null : false, take.arm);
  director.stage(id, "count-in", null, take.countIn);
  director.stage(id, "notes", null, `${take.notes} note-ons in ${Date.now() - take.started} ms`);
  director.stage(id, "write", ok, detail);
  director.end(id);
}

const problems: string[] = [];
let lastNotice: string | null = null;
export function rememberNotice(message: string | undefined) { if (message) lastNotice = message; }
export function rememberProblem(message: string) {
  if (problems.at(-1) !== message) problems.push(message);
  if (problems.length > 3) problems.shift();
}
export const noticeSnapshot = () => ({ last: lastNotice, problems: [...problems] });
