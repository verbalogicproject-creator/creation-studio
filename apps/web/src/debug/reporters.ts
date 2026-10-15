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

// ---- Refusals: every plain-word dead end the page told the user, kept by id ------------------------------------------------

/** A refusal the page said (`setNotice`): how often, when first and last, and the latest words. */
export type Refusal = { id: string; count: number; first: number; last: number; words: string };
export const MAX_REFUSALS = 50;
const refusals = new Map<string, Refusal>();

/** The words with the parts that vary folded away (digits, quoted names), so "Track 3 ..." and "Track 4 ..." are one refusal. */
export const normaliseRefusal = (text: string): string =>
  text.replace(/"[^"]*"|“[^”]*”|'[^']*'/g, "\"\"").replace(/\d+(?:\.\d+)?/g, "#").replace(/\s+/g, " ").trim().toLowerCase();
/** A stable id for refusal words: an FNV-1a hash of the normalised words. */
export function refusalId(text: string): string {
  let h = 0x811c9dc5;
  for (const ch of normaliseRefusal(text)) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; }
  return `r-${h.toString(16).padStart(8, "0")}`;
}
/** Count one refusal. A given `id` names it; without one the id comes from the words. The ring keeps the newest MAX_REFUSALS ids. */
export function rememberRefusal(text: string, id?: string, now: number = Date.now()): string {
  const key = id ?? refusalId(text);
  const old = refusals.get(key);
  refusals.set(key, { id: key, count: (old?.count ?? 0) + 1, first: old?.first ?? now, last: now, words: text });
  if (refusals.size > MAX_REFUSALS) {
    const oldest = [...refusals.values()].sort((a, b) => a.last - b.last)[0]!;
    refusals.delete(oldest.id);
  }
  return key;
}
/** Ranked by count, then by the latest first. */
export const refusalList = (): Refusal[] => [...refusals.values()].sort((a, b) => b.count - a.count || b.last - a.last);
export const clearRefusals = (): void => { refusals.clear(); };
// The report's State section carries the ring, so a pasted report shows which dead ends the user met and how often.
director.registerState("refusals", () => ({ ranked: refusalList().map((r) => ({ id: r.id, count: r.count, first: new Date(r.first).toISOString(), last: new Date(r.last).toISOString(), words: r.words })) }));
