// The Forge's state and what it does, without the DOM: the source take, the recipe over the WHOLE take (the magic steps), the processed preview decoded in
// the page (its waveform, its onsets, the audio the window loops over), the window (start, division), Random with a way Back, and the chunks grabbed so far.
// Every call to the server goes through `ForgeDeps`, so a test gives it fakes. Nothing here spends: the recipe and the grab are free derived assets.
import { decodeWav, rootOf } from "@creation-studio/synth";
import { createStore, type StoreApi } from "zustand/vanilla";
import { peaksOf } from "./drumkit.ts";
import { DIVISIONS, backPick, clampStart, detectOnsets, freshPicks, grabBody, nearestOnset, nudgeKey, randomPick, startFromMs, windowSeconds, type Chunk, type Division, type Picks } from "./forge.ts";
import { addStep, moveStep, removeStep, setControl, setFxName, type FxName, type StepControl, type StepName } from "./magic.ts";
import type { RecipeStepJson } from "./samplesApi.ts";

export type ForgeSource = { id: string; title: string; duration?: number | null; bpm?: number | null; key?: string | null; licence?: string };

export type Decoded = { channels: Float32Array[]; rate: number; seconds: number; peaks: number[]; onsets: number[] };

export type ForgeDeps = {
  /** `/api/samples/process`: a preview (a url to a WAV) or a saved asset. */
  process: (body: { source: string; recipe: RecipeStepJson[]; save: boolean; title?: string; meta?: Record<string, unknown> }) => Promise<{ url?: string; asset?: { id: string; title: string }; ref?: { licence?: string }; seconds: number }>;
  /** The bytes of a WAV: a preview's url, or a library asset's id. */
  bytes: (what: { url: string } | { asset: string }) => Promise<Uint8Array | undefined>;
  /** The song's tempo. */
  bpm: () => number;
};

export type ForgeState = {
  source: ForgeSource | undefined;
  recipe: RecipeStepJson[];
  status: "idle" | "working" | "error";
  message: string | undefined;
  previewUrl: string | undefined;
  decoded: Decoded | undefined;
  division: Division;
  start: number;
  picks: Picks;
  chunks: Chunk[];
  notice: string | undefined;
  /** While the take is being made ready: which of the three steps (the server bends it, the page fetches it, the page reads it), in words. */
  progress: { step: number; of: number; text: string } | undefined;
};

const initial = (): ForgeState => ({ source: undefined, recipe: [], status: "idle", message: undefined, previewUrl: undefined, decoded: undefined, division: "1/16", start: 0, picks: freshPicks(), chunks: [], notice: undefined, progress: undefined });

/** Decode a WAV into what the Forge needs: samples (kept as they are), a waveform, the transients. */
export function decode(bytes: Uint8Array): Decoded {
  const d = decodeWav(bytes);
  const mono = new Float32Array(d.channels[0]?.length ?? 0);
  for (const ch of d.channels) for (let i = 0; i < mono.length; i++) mono[i]! += (ch[i] ?? 0) / d.channels.length;
  return { channels: d.channels, rate: d.rate, seconds: mono.length / d.rate, peaks: peaksOf(d.channels, 240), onsets: detectOnsets(mono, d.rate) };
}

export type ForgeStore = StoreApi<ForgeState> & {
  open: (source: ForgeSource) => void;
  add: (name: StepName) => void;
  move: (i: number, dir: -1 | 1) => void;
  remove: (i: number) => void;
  control: (i: number, c: StepControl, v: number | boolean) => void;
  fx: (i: number, name: FxName) => void;
  /** Run the recipe on the whole take (an empty recipe just converts it) and decode the result. */
  preview: () => Promise<void>;
  setDivision: (d: Division) => void;
  setStart: (seconds: number) => void;
  setStartMs: (ms: number) => void;
  nudge: (key: string, shift: boolean) => boolean;
  random: () => void;
  back: () => void;
  snap: () => void;
  grab: () => Promise<Chunk | undefined>;
  windowLength: () => number;
};

export function createForge(deps: ForgeDeps, seed: Partial<ForgeState> = {}): ForgeStore {
  const store = createStore<ForgeState>()(() => ({ ...initial(), ...seed }));
  const set = store.setState;
  const get = store.getState;
  const total = () => get().decoded?.seconds ?? 0;
  const win = () => windowSeconds(deps.bpm(), get().division);
  const fail = (e: unknown) => set({ status: "error", message: e instanceof Error ? e.message : String(e) });
  const recipe = (f: (r: RecipeStepJson[]) => RecipeStepJson[]) => set((s) => ({ recipe: f(s.recipe) }));

  const api: Omit<ForgeStore, keyof StoreApi<ForgeState>> = {
    windowLength: win,
    open: (source) => set({ ...initial(), source }),
    add: (name) => recipe((r) => addStep(r, name, deps.bpm())),
    move: (i, dir) => recipe((r) => moveStep(r, i, dir)),
    remove: (i) => recipe((r) => removeStep(r, i)),
    control: (i, c, v) => recipe((r) => setControl(r, i, c, v)),
    fx: (i, name) => recipe((r) => setFxName(r, i, name)),
    preview: async () => {
      const s = get();
      if (s.source === undefined) return;
      set({ status: "working", message: undefined, progress: { step: 1, of: 3, text: s.recipe.length === 0 ? "The server is converting the take" : "The server is bending the take" } });
      try {
        const r = await deps.process({ source: s.source.id, recipe: s.recipe, save: false });
        if (r.url === undefined) throw new Error("The server did not return a preview.");
        set({ progress: { step: 2, of: 3, text: "Fetching the processed take" } });
        const bytes = await deps.bytes({ url: r.url });
        if (bytes === undefined) throw new Error("The preview could not be read. Preview again.");
        set({ progress: { step: 3, of: 3, text: "Reading it to draw the waveform" } });
        // Let the page paint that line before the (synchronous) decode of a long take.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        const decoded = decode(bytes);
        set({ status: "idle", progress: undefined, previewUrl: r.url, decoded, start: clampStart(get().start, win(), decoded.seconds), picks: freshPicks() });
      } catch (e) {
        set({ progress: undefined });
        fail(e);
      }
    },
    setDivision: (division) => set((s) => ({ division, start: clampStart(s.start, windowSeconds(deps.bpm(), division), total()) })),
    setStart: (seconds) => set({ start: clampStart(seconds, win(), total()) }),
    setStartMs: (ms) => set({ start: startFromMs(ms, win(), total()) }),
    nudge: (key, shift) => {
      const next = nudgeKey(get().start, key, shift, win(), total());
      if (next === undefined) return false;
      set({ start: next });
      return true;
    },
    random: () => {
      const s = get();
      if (s.source === undefined || total() <= 0) return;
      const r = randomPick(s.picks, s.source.id, s.start, win(), total());
      set({ start: r.start, picks: r.picks });
    },
    back: () => {
      const r = backPick(get().picks);
      if (r !== undefined) set({ start: r.start, picks: r.picks });
    },
    snap: () => {
      const s = get();
      const at = s.decoded === undefined ? undefined : nearestOnset(s.decoded.onsets, s.start);
      if (at === undefined) return set({ notice: "No clear transient was found in this take." });
      set({ start: clampStart(at, win(), total()), notice: undefined });
    },
    grab: async () => {
      const s = get();
      if (s.source === undefined || s.decoded === undefined) {
        set({ notice: "Preview the take first, so there is something to grab." });
        return undefined;
      }
      set({ status: "working", message: undefined, notice: undefined });
      try {
        const body = grabBody({ source: s.source.id, takeTitle: s.source.title, recipe: s.recipe, start: s.start, window: win(), total: s.decoded.seconds, division: s.division, bpm: deps.bpm() });
        const r = await deps.process(body);
        if (r.asset === undefined) throw new Error("The server did not return the chunk.");
        const bytes = await deps.bytes({ asset: r.asset.id });
        if (bytes === undefined) throw new Error("The chunk was saved but could not be read back to find its root.");
        const d = decode(bytes);
        const mono = new Float32Array(d.channels[0]?.length ?? 0);
        for (const ch of d.channels) for (let i = 0; i < mono.length; i++) mono[i]! += (ch[i] ?? 0) / d.channels.length;
        const root = rootOf(mono, d.rate);
        const n = get().chunks.length + 1;
        const chunk: Chunk = { n, name: `Chunk ${n}`, asset: r.asset, parent: s.source.id, start: body.meta.chunk.start, length: body.meta.chunk.length, division: s.division, recipe: body.recipe, root: { midi: root.midi, confidence: root.confidence, pitched: root.pitched }, ...(r.ref?.licence === undefined ? {} : { licence: r.ref.licence }) };
        set((x) => ({ status: "idle", chunks: [...x.chunks, chunk] }));
        return chunk;
      } catch (e) {
        fail(e);
        return undefined;
      }
    },
  };
  return Object.assign(store, api);
}

export { DIVISIONS };
