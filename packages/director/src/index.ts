// The console director: one invisible hub that every part of an app reports to (the user's design, first drawn for Background Studio in
// 2025 and its `3.html` debug console: sensors -> Console Director -> Debug Console with CLR / CPY / RPT). Reporters (the sensors) say
// what happened at their stage of a path; the director stitches the stages of one event into a JOURNEY, keeps the recent history, notices
// where a journey breaks, gathers live state from providers, and writes the collaborative report: plain text made to paste to the AI
// working on the app. A display (a debug window, a console panel) only reads it.
//
// No dependencies, no DOM: it runs in a browser page, a worker, Node or a test. Reporting never throws; nothing it does changes the app.
// Each app names its own journey kinds (a DAW: "note", "cable"; a story app: "narration", "image") through the type parameter.

/** One stage: `ok` true (passed), false (the break), or null (information, not a pass/fail step). `at` is ms since the journey began. */
export type Stage = { name: string; ok: boolean | null; detail?: string; at: number };
export type Journey<K extends string = string> = {
  id: string;
  kind: K;
  title: string;
  /** When it began, on the director's clock (ms). */
  started: number;
  stages: Stage[];
  /** The first stage that failed; set as soon as one does. */
  broken?: string;
  /** Closed: by `end`, or by the timeout. */
  done: boolean;
};
export type DirectorState<K extends string = string> = { journeys: Journey<K>[]; broken: number; sessionStart: number };

export type DirectorOptions = {
  /** How many journeys are kept (oldest dropped first). Default 200. */
  maxJourneys?: number;
  /** A journey not ended within this many ms is closed as broken ("a later stage never reported"). Default 3000; 0 turns it off. */
  timeoutMs?: number;
  /** The clock for stage times (ms). Default `performance.now()` where it exists, else `Date.now()`. */
  now?: () => number;
};

export type Director<K extends string = string> = {
  /** Start a journey; returns its id (pass it to every later stage). */
  begin(kind: K, title: string, options?: { timeoutMs?: number }): string;
  /** A stage of a journey. A false `ok` marks the journey broken at that stage (the first failure wins). Unknown ids are ignored. */
  stage(id: string, name: string, ok: boolean | null, detail?: string): void;
  /** Close a journey; a reason marks it broken if it was not already (the timeout gives one). */
  end(id: string, reason?: string): void;
  /** A one-stage event (a start, a switch, a notice): a closed journey of its own. Returns its id. */
  event(kind: K, title: string, ok: boolean | null, detail?: string): string;
  /** A part of the app that can describe its current state for the report. Returns a function that unregisters it. */
  registerState(name: string, provide: () => Record<string, unknown>): () => void;
  /** Every registered state; a provider that throws reports `{ error }` in its place. */
  state(): Record<string, Record<string, unknown>>;
  /** Forget the history (the session start and the providers stay). */
  clear(): void;
  getState(): DirectorState<K>;
  /** Called after every change; returns a function that unsubscribes. */
  subscribe(listener: () => void): () => void;
};

export function createDirector<K extends string = string>(opts: DirectorOptions = {}): Director<K> {
  const max = opts.maxJourneys ?? 200, timeoutMs = opts.timeoutMs ?? 3000;
  if (!Number.isSafeInteger(max) || max < 1) throw new Error("maxJourneys must be a positive safe integer.");
  const now = opts.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  let state: DirectorState<K> = { journeys: [], broken: 0, sessionStart: Date.now() };
  let seq = 0;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const providers = new Map<string, () => Record<string, unknown>>();
  const listeners = new Set<() => void>();
  const set = (next: DirectorState<K>) => { state = next; for (const l of listeners) { try { l(); } catch { /* a listener never breaks reporting */ } } };
  const update = (id: string, fn: (j: Journey<K>) => Journey<K>) => {
    const i = state.journeys.findIndex((j) => j.id === id);
    if (i < 0) return;
    const before = state.journeys[i]!, after = fn(before);
    const journeys = state.journeys.slice(); journeys[i] = after;
    set({ ...state, journeys, broken: state.broken + (before.broken === undefined && after.broken !== undefined ? 1 : 0) });
  };
  const d: Director<K> = {
    begin(kind, title, options) {
      try {
        const id = `j${++seq}`;
        // The oldest journey leaves the history: its timer goes with it, and it no longer counts as broken.
        const dropped = state.journeys.length >= max ? state.journeys[0] : undefined;
        if (dropped) { clearTimeout(timers.get(dropped.id)); timers.delete(dropped.id); }
        set({ ...state, journeys: [...state.journeys, { id, kind, title, started: now(), stages: [], done: false }].slice(-max), broken: state.broken - (dropped?.broken !== undefined ? 1 : 0) });
        const deadline = options?.timeoutMs ?? timeoutMs;
        if (deadline > 0 && state.journeys.some((j) => j.id === id && !j.done)) timers.set(id, setTimeout(() => d.end(id, "timed out: a later stage never reported"), deadline));
        return id;
      } catch { return ""; }
    },
    stage(id, name, ok, detail) {
      try {
        // A stage after the journey closed (a late report) is ignored.
        update(id, (j) => j.done ? j : ({ ...j, stages: [...j.stages, { name, ok, ...(detail === undefined ? {} : { detail }), at: now() - j.started }], ...(ok === false && j.broken === undefined ? { broken: name } : {}) }));
      } catch { /* reporting never throws */ }
    },
    end(id, reason) {
      try {
        clearTimeout(timers.get(id)); timers.delete(id);
        update(id, (j) => (j.done ? j : { ...j, done: true, ...(reason !== undefined && j.broken === undefined ? { broken: "end", stages: [...j.stages, { name: "end", ok: false, detail: reason, at: now() - j.started }] } : {}) }));
      } catch { /* reporting never throws */ }
    },
    event(kind, title, ok, detail) {
      const id = d.begin(kind, title);
      d.stage(id, title, ok, detail);
      d.end(id);
      return id;
    },
    registerState(name, provide) {
      providers.set(name, provide);
      return () => { if (providers.get(name) === provide) providers.delete(name); };
    },
    state() {
      const out: Record<string, Record<string, unknown>> = {};
      for (const [name, provide] of providers) {
        try { out[name] = provide(); } catch (e) { out[name] = { error: e instanceof Error ? e.message : String(e) }; }
      }
      return out;
    },
    clear() {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      set({ ...state, journeys: [], broken: 0 });
    },
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
  return d;
}

/** One journey as text: a title line, then one line per stage with ✓, ✗ or –, its time and detail. */
export function journeyText(j: Journey): string {
  const mark = (ok: boolean | null) => (ok === true ? "✓" : ok === false ? "✗" : "–");
  const head = `${j.broken !== undefined ? "✗" : j.done ? "✓" : "…"} ${j.kind} ${j.title}${j.broken !== undefined ? `  (broke at ${j.broken})` : ""}`;
  return [head, ...j.stages.map((s) => `   ${mark(s.ok)} ${s.name.padEnd(12)} ${s.at.toFixed(0).padStart(5)} ms${s.detail ? `  ${s.detail}` : ""}`)].join("\n");
}

/**
 * The collaborative report (RPT): the app's state and its recent journeys, broken ones first, as plain text to paste to the AI working on
 * the app. `title` names the app; `last` caps the recent journeys (default 30); broken ones are capped at 10.
 */
export function collaborativeReport(d: Director, opts: { title?: string; last?: number; when?: Date; where?: string } = {}): string {
  const s = d.getState(), last = opts.last ?? 30;
  const broken = s.journeys.filter((j) => j.broken !== undefined).slice(-10);
  const recent = s.journeys.slice(-last);
  return [
    `# ${opts.title ?? "App"} journey report`,
    `When: ${(opts.when ?? new Date()).toISOString()}${opts.where ? `  Where: ${opts.where}` : ""}`,
    `Session: ${Math.round((Date.now() - s.sessionStart) / 1000)} s, ${s.journeys.length} journeys kept, ${s.broken} broken`,
    "",
    "## State",
    ...Object.entries(d.state()).map(([name, v]) => `${name}: ${stateText(v)}`),
    "",
    `## Broken journeys (${broken.length})`,
    ...(broken.length ? broken.map(journeyText) : ["none"]),
    "",
    `## Last ${recent.length} journeys`,
    ...recent.map(journeyText),
  ].join("\n");
}

/** A provider's state as JSON; a state that cannot be serialised (a cycle, a BigInt) says so instead of breaking the report. */
function stateText(value: unknown): string {
  try { return JSON.stringify(value); } catch { return "State could not be serialized"; }
}
