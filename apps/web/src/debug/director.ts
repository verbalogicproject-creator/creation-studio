// The console director (the user's design, Background Studio's `3.html`, 2026-10-12): one invisible hub that every part of the studio
// reports to. Reporters (the sensors) say what happened at their stage of a signal's path; the director stitches the stages of one event
// into a JOURNEY (a note from the MIDI input to the speaker, a knob turn from the gesture to the engine, a cable from the drop to the
// modulated value), keeps the recent history, notices where a journey breaks, and writes the collaborative report: a plain-text state of the
// studio and its last journeys, made to be pasted to the AI working on it. The Journey window (the debug console) only displays this.
//
// Rules: reporting is cheap and never throws; nothing here changes the song or the sound; the history is capped; a journey that does not end
// is closed after JOURNEY_TIMEOUT_MS so a lost stage shows as a break instead of hanging forever.
import { create } from "zustand";

export type JourneyKind = "note" | "cc" | "gesture" | "command" | "cable" | "arm" | "engine" | "system" | "record";
/** One stage of a journey: `ok` true (passed), false (the break), or null (informational, not a pass/fail step). */
export type Stage = { name: string; ok: boolean | null; detail?: string; at: number };
export type Journey = {
  id: string;
  kind: JourneyKind;
  title: string;
  started: number;
  stages: Stage[];
  /** The first stage that failed; set as soon as one does. */
  broken?: string;
  /** Closed: by `end`, or by the timeout. */
  done: boolean;
};

export const MAX_JOURNEYS = 200;
export const JOURNEY_TIMEOUT_MS = 3000;

type DirectorState = { journeys: Journey[]; broken: number; sessionStart: number };
/** The director's history, for the Journey window (selectors must return primitives or stable references). */
export const useDirector = create<DirectorState>()(() => ({ journeys: [], broken: 0, sessionStart: Date.now() }));

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
let seq = 0;
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const stateProviders = new Map<string, () => Record<string, unknown>>();

function update(id: string, fn: (j: Journey) => Journey) {
  const s = useDirector.getState();
  const i = s.journeys.findIndex((j) => j.id === id);
  if (i < 0) return;
  const before = s.journeys[i]!, after = fn(before);
  const journeys = s.journeys.slice(); journeys[i] = after;
  useDirector.setState({ journeys, broken: s.broken + (before.broken === undefined && after.broken !== undefined ? 1 : 0) });
}

export const director = {
  /** Start a journey; returns its id (pass it to every later stage). */
  begin(kind: JourneyKind, title: string): string {
    try {
      const id = `j${++seq}`;
      const j: Journey = { id, kind, title, started: now(), stages: [], done: false };
      const s = useDirector.getState();
      const dropped = s.journeys.length >= MAX_JOURNEYS ? s.journeys[0] : undefined;
      if (dropped) { clearTimeout(timers.get(dropped.id)); timers.delete(dropped.id); }
      useDirector.setState({ journeys: [...s.journeys, j].slice(-MAX_JOURNEYS), broken: s.broken - (dropped?.broken !== undefined ? 1 : 0) });
      timers.set(id, setTimeout(() => director.end(id, "timed out: a later stage never reported"), JOURNEY_TIMEOUT_MS));
      return id;
    } catch { return ""; }
  },
  /** A stage of a journey. A false `ok` marks the journey broken at that stage (the first failure wins). */
  stage(id: string, name: string, ok: boolean | null, detail?: string) {
    try {
      update(id, (j) => j.done ? j : ({ ...j, stages: [...j.stages, { name, ok, ...(detail === undefined ? {} : { detail }), at: now() - j.started }], ...(ok === false && j.broken === undefined ? { broken: name } : {}) }));
    } catch { /* reporting never throws */ }
  },
  /** Close a journey; a reason marks it broken if it was not already (for example the timeout). */
  end(id: string, reason?: string) {
    try {
      clearTimeout(timers.get(id)); timers.delete(id);
      update(id, (j) => (j.done ? j : { ...j, done: true, ...(reason !== undefined && j.broken === undefined ? { broken: "end", stages: [...j.stages, { name: "end", ok: false, detail: reason, at: now() - j.started }] } : {}) }));
    } catch { /* reporting never throws */ }
  },
  /** A one-stage event (an engine start, an arm switch, a notice): a closed journey of its own. */
  event(kind: JourneyKind, title: string, ok: boolean | null, detail?: string) {
    const id = director.begin(kind, title);
    director.stage(id, title, ok, detail);
    director.end(id);
    return id;
  },
  /** A part of the studio that can describe its current state for the report (the armed track, the worklet, the MIDI inputs…). */
  registerState(name: string, provide: () => Record<string, unknown>) {
    stateProviders.set(name, provide);
    return () => { if (stateProviders.get(name) === provide) stateProviders.delete(name); };
  },
  clear() {
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    useDirector.setState({ journeys: [], broken: 0 });
  },
  /** Every registered state, each provider's failure reported in place of its state. */
  state(): Record<string, Record<string, unknown>> {
    const out: Record<string, Record<string, unknown>> = {};
    for (const [name, provide] of stateProviders) {
      try { out[name] = provide(); } catch (e) { out[name] = { error: e instanceof Error ? e.message : String(e) }; }
    }
    return out;
  },
};

/** One journey as text: a title line, then one line per stage with ✓, ✗ or –, its time and detail. */
export function journeyText(j: Journey): string {
  const mark = (ok: boolean | null) => (ok === true ? "✓" : ok === false ? "✗" : "–");
  const head = `${j.broken !== undefined ? "✗" : j.done ? "✓" : "…"} ${j.kind} ${j.title}${j.broken !== undefined ? `  (broke at ${j.broken})` : ""}`;
  return [head, ...j.stages.map((s) => `   ${mark(s.ok)} ${s.name.padEnd(12)} ${s.at.toFixed(0).padStart(5)} ms${s.detail ? `  ${s.detail}` : ""}`)].join("\n");
}

/**
 * The collaborative report (`RPT`): the studio's state and its recent journeys, broken ones first, as plain text to paste to the AI
 * working on the studio. `last` caps how many journeys are included.
 */
export function collaborativeReport(opts: { last?: number; when?: Date; where?: string } = {}): string {
  const s = useDirector.getState(), last = opts.last ?? 30;
  const broken = s.journeys.filter((j) => j.broken !== undefined).slice(-10);
  const recent = s.journeys.slice(-last);
  const state = director.state();
  const lines = [
    "# Creation Studio journey report",
    `When: ${(opts.when ?? new Date()).toISOString()}${opts.where ? `  Where: ${opts.where}` : ""}`,
    `Session: ${Math.round((Date.now() - s.sessionStart) / 1000)} s, ${s.journeys.length} journeys kept, ${s.broken} broken`,
    "",
    "## State",
    ...Object.entries(state).map(([name, v]) => `${name}: ${stateText(v)}`),
    "",
    `## Broken journeys (${broken.length})`,
    ...(broken.length ? broken.map(journeyText) : ["none"]),
    "",
    `## Last ${recent.length} journeys`,
    ...recent.map(journeyText),
  ];
  return lines.join("\n");
}

function stateText(value: unknown): string {
  try { return JSON.stringify(value); } catch { return "State could not be serialized"; }
}
