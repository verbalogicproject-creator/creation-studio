// The guided prompt designer's logic, without the DOM: a small store (answers, prompt, model, price, the run) driven by plain methods, so the tests
// can answer every question and press keys without a browser. The component (parts/PromptDesigner.tsx) only shows it.
//
// THE RULE: the only call that can spend is `api.generate`, and the only place it is called is `run()`, which `press()` reaches when no
// confirmation is needed and `confirm()` reaches after the user's second press. Answering a question, changing the model, editing the prompt,
// asking for the price (`/api/estimate` is free) and everything else never reach it.
import type { Command, Song } from "@creation-studio/synth";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { Asset, Estimate, JobEvent, Model } from "../../api.ts";
import type { SoundDraft } from "./sounds.ts";
import { check, defaultAnswers, design, lengthNote, soundType, type Answers, type Context, type SoundTypeId } from "./designer-lib.ts";

/** The calls the designer makes: the server's (api.ts), or a fake in a test. Only `generate` can spend. */
export type DesignerApi = {
  models: () => Promise<{ models: Model[]; discovery: { usable: string[] } | null }>;
  estimate: (model: string, takes: number) => Promise<Estimate>;
  /** The ONLY call that spends. */
  generate: (body: Record<string, unknown>) => Promise<{ job: string }>;
  follow: (job: string, on: (e: JobEvent) => void) => () => void;
};

export const DEFAULT_MODEL = "lyria-3-clip-preview";

export type DesignerState = {
  type: SoundTypeId | undefined;
  answers: Answers;
  models: Model[];
  model: string;
  /** The user's own text, once they edited the prompt; undefined while it follows the answers. */
  edited: string | undefined;
  estimate: Estimate | undefined;
  estimateError: string | undefined;
  /** A generation is waiting for the second press (the price is above the confirm limit). */
  confirming: boolean;
  phase: "idle" | "running" | "done" | "error";
  events: JobEvent[];
  results: Asset[];
  error: string | undefined;
};

const initial = (): DesignerState => ({ type: undefined, answers: {}, models: [], model: DEFAULT_MODEL, edited: undefined, estimate: undefined, estimateError: undefined, confirming: false, phase: "idle", events: [], results: [], error: undefined });

/** The song's tempo and key as the designer's context ("F minor"). */
export function contextOf(song: Song): Context {
  const k = song.key;
  return { bpm: song.tempo[0]?.bpm ?? 145, ...(k === undefined ? {} : { key: `${k.tonic} ${k.mode}` }) };
}

export type DesignerStore = StoreApi<DesignerState> & {
  init: () => Promise<void>;
  pick: (type: SoundTypeId | undefined) => void;
  answer: (id: string, value: Answers[string]) => void;
  setModel: (id: string) => void;
  editPrompt: (text: string) => void;
  rebuild: () => void;
  /** Ask the server for the price (free). The component calls it a moment after the last change. */
  refreshEstimate: () => Promise<void>;
  /** The Generate key. Runs a generation, or asks for confirmation first when the price is above the limit. */
  press: () => void;
  /** The confirm sheet's key. */
  confirm: () => void;
  cancelConfirm: () => void;
};

/** What the page shows, worked out from the state: the built prompt, the text that would be sent, the free checks, the length note, why Generate is off. */
export function viewOf(s: DesignerState, ctx: Context) {
  if (s.type === undefined) return undefined;
  const built = design(s.type, s.answers, s.model, ctx);
  const prompt = s.edited ?? built.prompt;
  const checks = s.edited === undefined ? { lint: built.lint, risk: built.risk } : check(prompt, s.model, built.spec);
  const info = s.models.find((m) => m.id === s.model);
  const blocking = checks.lint.some((l) => l.level === "error");
  const priced = s.estimate !== undefined;
  const why = s.phase === "running" ? "A generation is running." : blocking ? "Fix the error in the prompt first." : prompt.trim() === "" ? "The prompt is empty." : !priced ? "Waiting for the price." : undefined;
  return { spec: built.spec, built: built.prompt, prompt, lint: checks.lint, risk: checks.risk, lengthNote: info === undefined ? undefined : lengthNote(built.spec, { name: info.name, seconds: info.seconds }), canGenerate: why === undefined, why, title: soundType(s.type).label };
}

export function createDesigner(api: DesignerApi, ctx: () => Context, seed: Partial<DesignerState> = {}): DesignerStore {
  const store = createStore<DesignerState>()(() => ({ ...initial(), ...seed }));
  const set = store.setState;
  let stop: (() => void) | undefined;

  const run = async () => {
    const s = store.getState();
    const v = viewOf(s, ctx());
    if (v === undefined || !v.canGenerate) return;
    set({ phase: "running", events: [], results: [], error: undefined, confirming: false });
    try {
      // The press (or the confirmation) IS the user's click: `confirmed` is set here and nowhere else.
      const { job } = await api.generate({ model: s.model, takes: 1, prompt: v.prompt, title: v.spec.title, brief: v.title, confirmed: true });
      stop = api.follow(job, (e) => {
        set((x) => ({
          events: [...x.events, e],
          results: e.type === "take" && e.asset !== undefined ? [e.asset, ...x.results] : x.results,
          ...(e.type === "error" ? { error: e.message } : {}),
          ...(e.type === "done" ? { phase: x.error !== undefined && x.results.length === 0 ? ("error" as const) : ("done" as const) } : {}),
        }));
      });
    } catch (e) {
      set({ phase: "error", error: e instanceof Error ? e.message : String(e) });
    }
  };

  const api_: Omit<DesignerStore, keyof StoreApi<DesignerState>> = {
    init: async () => {
      try {
        const r = await api.models();
        const usable = (id: string) => r.discovery === null || r.discovery.usable.includes(id);
        const models = r.models.filter((m) => m.kind !== "realtime" && usable(m.id));
        set({ models, model: models.some((m) => m.id === DEFAULT_MODEL) ? DEFAULT_MODEL : (models[0]?.id ?? DEFAULT_MODEL) });
      } catch (e) {
        set({ error: `The models could not be read (${e instanceof Error ? e.message : String(e)}).` });
      }
    },
    pick: (type) => set({ type, answers: type === undefined ? {} : defaultAnswers(type, ctx()), edited: undefined, confirming: false, phase: "idle", events: [], results: [], error: undefined, estimate: store.getState().estimate }),
    answer: (id, value) => set((s) => ({ answers: { ...s.answers, [id]: value }, edited: s.edited })),
    setModel: (model) => set({ model, estimate: undefined, estimateError: undefined }),
    editPrompt: (text) => set({ edited: text }),
    rebuild: () => set({ edited: undefined }),
    refreshEstimate: async () => {
      const model = store.getState().model;
      try {
        const estimate = await api.estimate(model, 1);
        if (store.getState().model === model) set({ estimate, estimateError: undefined });
      } catch (e) {
        if (store.getState().model === model) set({ estimate: undefined, estimateError: e instanceof Error ? e.message : String(e) });
      }
    },
    press: () => {
      const s = store.getState();
      const v = viewOf(s, ctx());
      if (v === undefined || !v.canGenerate || s.estimate === undefined) return;
      if (s.estimate.needsConfirm) set({ confirming: true });
      else void run();
    },
    confirm: () => {
      if (store.getState().confirming) void run();
    },
    cancelConfirm: () => set({ confirming: false }),
  };
  return Object.assign(store, api_, { stopFollowing: () => stop?.() });
}

// ---------- the result ----------

/** "Measured: 145.2 BPM · F minor · −14.2 LUFS": what DSP found in the take. Says so when something was not measured. */
export function measuredLine(a: Pick<Asset, "bpm" | "key" | "loudness">): string {
  const parts = [a.bpm === null ? "tempo not measured" : `${a.bpm.toFixed(1)} BPM`, a.key === null ? "key not measured" : a.key, a.loudness === null ? "loudness not measured" : `${a.loudness.toFixed(1).replace("-", "−")} LUFS`];
  return `Measured: ${parts.join(" · ")}`;
}
export const MEASURED_NOTE = "These come from analysis of the audio, not from the model: Lyria drifts from the tempo and key it was asked for.";

/** Every audio take the song holds is decoded in the engine's Worker (a 30 s stereo take is about 11 MB), so there is a limit. */
export const MAX_AUDIO_TAKES = 16;

/** Why another take cannot be added as an audio track, in words, or undefined. */
export function audioTrackProblem(song: Song, assetId: string): string | undefined {
  const held = new Set(song.patterns.flatMap((p) => (p.kind === "audio" ? [p.asset.id] : [])));
  return held.has(assetId) || held.size < MAX_AUDIO_TAKES ? undefined : `The song already holds ${MAX_AUDIO_TAKES} audio takes, the most it can play (each 30 second take takes about 11 MB in the audio engine). Remove one from the playlist first.`;
}

/** The small note under "Use as audio track" when the take is conformed to the song's tempo. */
export const STRETCH_NOTE = "Tape-style stretch: the take is sped up or slowed down to the song's tempo, so its pitch follows the tempo.";

/** An audio track (a Lyria take, "Use as audio track") starts at -6 dB: a take is mastered loud (the kit sounds used as a stand-in peak near -2 dB), and the headroom rule leaves the limiter idle (apps/web/scripts/headroom.ts). */
export const AUDIO_TRACK_DB = -6;

/**
 * "Use as audio track": a new audio channel, an audio pattern for the take on a lane of its own, placed at the start. ONE envelope, so one undo. The
 * audio player plays it (WAV only in the engine: the page converts a take that is not WAV, see audio.ts). By default the take plays at its own speed and
 * the pattern is as many beats long as it lasts at the song's tempo; with `conform` and a measured tempo the pattern stretches (by rate, tape-style)
 * from the take's own tempo to the song's, and is as many beats long as the take has at its own tempo.
 */
export function audioTrackCommands(song: Song, asset: Pick<Asset, "id" | "title" | "model" | "duration"> & { bpm?: number | null }, name?: string, o: { conform?: boolean } = {}): Command[] {
  const free = (prefix: string, taken: readonly string[]) => {
    let n = 1;
    while (taken.includes(`${prefix}${n}`)) n++;
    return `${prefix}${n}`;
  };
  const channelId = free("lyria", song.channels.map((c) => c.id));
  const patternId = free("take", song.patterns.map((p) => p.id));
  const laneId = free("A", song.lanes.map((l) => l.id));
  const blockId = free("bk", song.lanes.flatMap((l) => l.blocks.map((b) => b.id)));
  const songBpm = song.tempo[0]?.bpm ?? 145;
  const conform = o.conform === true && typeof asset.bpm === "number" && asset.bpm > 0;
  const beats = Math.max(0.25, Math.round((((asset.duration ?? 8) * (conform ? asset.bpm! : songBpm)) / 60) * 960) / 960);
  const label = (name ?? asset.title).trim().slice(0, 40) || "Lyria take";
  return [
    { op: "add", coll: "channels", item: { id: channelId, name: label, kind: "audio", volDb: AUDIO_TRACK_DB } },
    { op: "add", coll: "patterns", item: { id: patternId, kind: "audio", name: label, lengthBeats: beats, asset: { id: asset.id, provider: "lyria", model: asset.model }, loop: false, ...(conform ? { stretch: { sourceBpm: asset.bpm!, semitones: 0 } } : {}), channel: channelId } },
    { op: "add", coll: "lanes", item: { id: laneId, name: label, blocks: [] } },
    { op: "add", coll: `lanes/${laneId}/blocks`, item: { id: blockId, pattern: patternId, start: 0, length: beats } },
  ];
}

/** "Save as Sound": a Sample Synth Sound with the take (as a WAV asset) as its sample and the root the tracker found (a guess is marked, not hidden). */
export function takeSoundDraft(o: { name: string; sample: { id: string; provider?: string; licence?: string }; root: { midi: number; confidence: number; pitched: boolean }; type?: string }): SoundDraft {
  return {
    name: o.name.trim().slice(0, 80) || "Lyria take",
    module: { id: "samplesynth", version: "0.1.0" },
    params: {},
    data: { sample: { id: o.sample.id, provider: o.sample.provider ?? "lyria", ...(o.sample.licence === undefined ? {} : { licence: o.sample.licence }), sensitive: false, retention: "keep" }, root: Math.max(0, Math.min(127, Math.round(o.root.midi))), rootConfidence: o.root.confidence, pitched: o.root.pitched, loop: "off" },
    tags: ["lyria", ...(o.type === undefined ? [] : [o.type])],
    description: "Made with the prompt designer from a Lyria take.",
  };
}
