import { director, MAX_JOURNEYS } from "../../debug/director.ts";
import { cableJourney, noticeSnapshot, rememberNotice, rememberProblem, rememberRefusal } from "../../debug/reporters.ts";
// The Synth tab's state: one Song, plus its undo history and the command log. The song is applied
// here first (the page never waits for the server to hear a note change), and every committed edit
// is also queued in `pending` as a command envelope; sync.ts sends them to /api/songs in order.
//
// Every edit goes through applyEnvelope, the same path the CLI, MCP and AI proposals use. The
// result's `inverse` is kept for undo; undoing sends that inverse through applyEnvelope too, and
// what that returns is the redo. So there is one code path, one revision counter and one log.
//
// A drag is not many edits. While a control is being dragged the value goes to the engine only
// (the transport's parameter slot); ONE command is committed when the drag ends, so one gesture is
// one undo step. That is the contract of the actions below: call them once per gesture.
//
// The transitions are pure functions (commitEdit, undoStep, redoStep) over a plain EditorState, so
// tests drive them without a browser; createSynthStore wraps them in a zustand store.
import {
  applyEnvelope,
  type Command,
  type EnvelopeInput,
  type Primitive,
  type Song,
} from "@creation-studio/synth";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";
import { clamp } from "./controls/logic.ts";
import { VOLUME_DB, headNode } from "./params.ts";
import { psyTemplate } from "./template.ts";

/** Where an edit came from, for the Dev panel's log. On the wire, undo and redo are "ui" and an agent's edit is "agent". */
export type EditSource = "ui" | "undo" | "redo" | "agent";

/** A command envelope as it is queued for the server: everything applyEnvelope needs, source included. */
export type PendingEnvelope = EnvelopeInput & { baseRevision: number; idempotencyKey: string; label?: string; source: "ui" | "agent" };

/** What it takes to undo (or redo) one edit: the commands to send, and its label. */
export type HistoryEntry = { label: string; commands: Primitive[] };

/** One line of the command log. */
export type LogEntry = { seq: number; at: number; source: EditSource; label: string; changes: number; revision: number; key: string };

export type EditorState = {
  song: Song;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  /** The last LOG_LIMIT edits, oldest first. */
  log: LogEntry[];
  /** The revision last written to the server; null while the song only exists in memory. */
  savedRevision: number | null;
  /** A send is in flight. */
  saving: boolean;
  /** The last send failed (network or server error); it is retried with backoff. */
  saveFailed: boolean;
  /** "server": edits are queued for /api/songs. "memory": the song lives only in this page (no server, or it failed). */
  sync: "server" | "memory";
  /** Envelopes committed here that the server has not acknowledged yet, oldest first. */
  pending: PendingEnvelope[];
  /** A short plain sentence for the user: working offline, or the song was reloaded after a conflict. */
  notice: string | undefined;
  /** Plain-language reason the last edit was refused, if it was. */
  error: string | undefined;
  nextSeq: number;
};

export type Env = { now: () => number; uid: () => string };

export const LOG_LIMIT = 50;
export const HISTORY_LIMIT = 200;

let counter = 0;
export const defaultUid = (): string => `ui-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${(counter++).toString(36)}`}`;
const defaultEnv: Env = { now: () => Date.now(), uid: defaultUid };

export function initialEditor(song: Song): EditorState {
  return { song, undoStack: [], redoStack: [], log: [], savedRevision: null, saving: false, saveFailed: false, sync: "memory", pending: [], notice: undefined, error: undefined, nextSeq: 1 };
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

type Applied = { state: EditorState; inverse: Primitive[] | undefined };

/** An outside envelope (an agent's) carries its own base revision and idempotency key. */
type Given = { baseRevision: number; idempotencyKey: string };

/** Apply one batch at the song's current revision and log it. On refusal the state is unchanged apart from `error`. */
function apply(state: EditorState, commands: Command[], label: string, source: EditSource, env: Env, given?: Given): Applied {
  const key = given?.idempotencyKey ?? env.uid();
  const envelope: PendingEnvelope = { baseRevision: given?.baseRevision ?? state.song.revision, idempotencyKey: key, commands, label, source: source === "agent" ? "agent" : "ui" };
  try {
    const result = applyEnvelope(state.song, envelope);
    const entry: LogEntry = { seq: state.nextSeq, at: env.now(), source, label, changes: result.changes.length, revision: result.revision, key };
    return {
      inverse: result.inverse,
      state: {
        ...state,
        song: result.song,
        error: undefined,
        nextSeq: state.nextSeq + 1,
        log: [...state.log, entry].slice(-LOG_LIMIT),
        pending: state.sync === "server" ? [...state.pending, envelope] : state.pending,
      },
    };
  } catch (e) {
    return { inverse: undefined, state: { ...state, error: messageOf(e) } };
  }
}

/** A new edit from the UI: pushes an undo step and clears the redo stack. */
export function commitEdit(state: EditorState, edit: { label: string; commands: Command[]; source?: EditSource } & Partial<Given>, env: Env = defaultEnv): EditorState {
  const given = edit.baseRevision !== undefined && edit.idempotencyKey !== undefined ? { baseRevision: edit.baseRevision, idempotencyKey: edit.idempotencyKey } : undefined;
  const { state: next, inverse } = apply(state, edit.commands, edit.label, edit.source ?? "ui", env, given);
  if (inverse === undefined) return next;
  return { ...next, undoStack: [...next.undoStack, { label: edit.label, commands: inverse }].slice(-HISTORY_LIMIT), redoStack: [] };
}

/**
 * A background result recorded in the song (Oracle cells arriving from the GPU): applied and queued for the server like any edit, source `agent`,
 * but NO undo step and the redo stack is left alone, so a later undo skips it and a knob's undo never deletes it.
 */
export function commitQuiet(state: EditorState, edit: { label: string; commands: Command[] }, env: Env = defaultEnv): EditorState {
  return apply(state, edit.commands, edit.label, "agent", env).state;
}

/** Undo the last edit: send its inverse; what comes back is the redo. */
export function undoStep(state: EditorState, env: Env = defaultEnv): EditorState {
  const entry = state.undoStack.at(-1);
  if (entry === undefined) return state;
  const { state: next, inverse } = apply(state, entry.commands, `Undo: ${entry.label}`, "undo", env);
  if (inverse === undefined) return next;
  return { ...next, undoStack: state.undoStack.slice(0, -1), redoStack: [...state.redoStack, { label: entry.label, commands: inverse }] };
}

/** Redo the last undone edit. */
export function redoStep(state: EditorState, env: Env = defaultEnv): EditorState {
  const entry = state.redoStack.at(-1);
  if (entry === undefined) return state;
  const { state: next, inverse } = apply(state, entry.commands, `Redo: ${entry.label}`, "redo", env);
  if (inverse === undefined) return next;
  return { ...next, redoStack: state.redoStack.slice(0, -1), undoStack: [...state.undoStack, { label: entry.label, commands: inverse }].slice(-HISTORY_LIMIT) };
}

// ---------- command builders ----------

const channelOf = (song: Song, id: string) => song.channels.find((c) => c.id === id);

/** A channel setting as one `update` command. */
export const channelUpdate = (id: string, patch: Record<string, unknown>): Command => ({ op: "update", coll: "channels", id, patch });

/**
 * Set instrument parameters: the instrument patch, copied with the values changed (the command set has no
 * path into a node). Any number of parameters in ONE command, so a gesture that moves several (an envelope
 * point, an A/B switch) is one undo step.
 */
export function instrumentParamsCommand(song: Song, channelId: string, values: Record<string, number>): Command | undefined {
  const channel = channelOf(song, channelId);
  const head = channel === undefined ? undefined : headNode(channel);
  if (channel?.instrument === undefined || head === undefined) return undefined;
  const instrument = structuredClone(channel.instrument);
  const node = instrument.nodes.find((n) => n.id === head.id)!;
  node.state = { ...node.state, params: { ...node.state.params, ...values } };
  return channelUpdate(channelId, { instrument });
}

/** Set one instrument parameter. */
export const instrumentParamCommand = (song: Song, channelId: string, param: string, value: number): Command | undefined =>
  instrumentParamsCommand(song, channelId, { [param]: value });

export const loopCommand = (song: Song, enabled: boolean): Command => ({ op: "set", field: "loop", value: { ...song.loop, enabled } });
export const tempoCommand = (bpm: number): Command => ({ op: "set", field: "tempo", value: [{ beat: 0, bpm }] });

// ---------- the save badge ----------

export type SaveBadge = { kind: "saved" | "unsaved" | "saving"; text: string };

/** `saved rN` when the server has the latest, `saving…` while a send is in flight, `unsaved` otherwise (including after a failed send, which is retried). */
export function saveBadge(s: Pick<EditorState, "song" | "savedRevision" | "saving" | "saveFailed">): SaveBadge {
  if (s.saveFailed) return { kind: "unsaved", text: `unsaved · r${s.song.revision} · retrying` };
  if (s.saving) return { kind: "saving", text: "saving…" };
  if (s.savedRevision === s.song.revision) return { kind: "saved", text: `saved r${s.song.revision}` };
  return { kind: "unsaved", text: `unsaved · r${s.song.revision}` };
}

// ---------- the store ----------

export type SynthActions = {
  /** Any edit. Returns true if it was applied. */
  edit: (label: string, commands: Command[], source?: EditSource) => boolean;
  setChannelVolume: (channelId: string, db: number) => boolean;
  setChannelMute: (channelId: string, mute: boolean) => boolean;
  setChannelSolo: (channelId: string, solo: boolean) => boolean;
  setChannelPan: (channelId: string, pan: number) => boolean;
  setInstrumentParam: (channelId: string, param: string, value: number) => boolean;
  /** Several parameters of one instrument as ONE edit (an envelope point, an A/B switch). `label` names the undo step. */
  setInstrumentParams: (channelId: string, values: Record<string, number>, label?: string) => boolean;
  setLoopEnabled: (enabled: boolean) => boolean;
  setTempo: (bpm: number) => boolean;
  /**
   * A change to how the song is STORED, not to what it is (old macro targets onto the table, a colour onto the track): applied and queued for
   * the server like any edit, but with no undo step (undoing it would only be made again) and with a plain notice.
   */
  migrate: (label: string, commands: Command[], notice: string) => boolean;
  /** A background result the page records in the song (a Chain Canvas's compiled program): applied and saved, no undo step, no notice. */
  quiet: (label: string, commands: Command[]) => boolean;
  /** Same as `quiet` (the Oracle lane's name for it): applied through `commitQuiet`, source `agent`, no undo step. */
  commitQuiet: (label: string, commands: Command[]) => boolean;
  undo: () => boolean;
  redo: () => boolean;
  clearError: () => void;
  /**
   * An envelope from outside the UI (an agent, through the bridge): applied here exactly as a UI edit is
   * (undoable, queued for the server), but with its own base revision and key. A stale base is refused.
   */
  commitEnvelope: (envelope: { baseRevision: number; idempotencyKey: string; commands: Command[]; label?: string }, source: "agent" | "ui") => { ok: true; revision: number; changes: number } | { ok: false; error: string };
  /** The server has this envelope: drop it from the queue and remember the revision. */
  acknowledge: (key: string, revision: number) => void;
  markSaved: (revision: number) => void;
  setSaving: (saving: boolean, failed?: boolean, reason?: string) => void;
  /** Replace the song with the server's copy (first load, or after a conflict). History and the queue start over. */
  loadSong: (song: Song, opts: { sync: "server" | "memory"; notice?: string }) => void;
  /** Stay on the in-memory song and say why. */
  goMemory: (notice: string) => void;
  /** Say a plain-word notice (undefined clears it). Each one is also counted as a refusal under `id`, or under a stable id of its words. */
  setNotice: (notice: string | undefined, id?: string) => void;
};
export type SynthState = EditorState & SynthActions;
export type SynthStore = StoreApi<SynthState>;

export function createSynthStore(initial: Song = psyTemplate(), env: Partial<Env> = {}): SynthStore {
  const e: Env = { ...defaultEnv, ...env };
  return createStore<SynthState>()((set, get) => {
    const savingJourneys = new Map<string, string>();
    const reportSave = (key: string, ok: boolean, detail: string) => {
      if (!ok) rememberProblem(detail);
      const id = savingJourneys.get(key);
      if (id) { director.stage(id, "save", ok, detail); director.end(id); savingJourneys.delete(key); }
    };
    const closePending = (reason: string) => { for (const key of savingJourneys.keys()) reportSave(key, false, reason); };
    const reportEdit = (before: SynthState, next: EditorState, label: string, commands: readonly EnvelopeInput["commands"][number][]) => {
      const id = director.begin("command", label);
      const ok = next.song !== before.song;
      director.stage(id, "apply", ok, `${label}: ${commands.map((c) => c.op).join(", ")}${ok ? `, revision ${next.song.revision}` : `: ${next.error ?? "No song change"}`}`);
      // Report the actual submitted envelope, covering menu, wiring, delete, undo and Copilot without probe noise.
      for (const command of commands) {
        if (!("coll" in command) || command.coll !== "connections") continue;
        const row = command.op === "add" ? command.item as unknown as Song["connections"][number] : "id" in command ? before.song.connections.find((c) => c.id === command.id) : undefined;
        cableJourney(row?.source ?? "unknown source", command.op === "update" && "target" in command.patch ? command.patch.target : row?.target ?? "unknown target", ok, ok ? `${command.op} accepted` : next.error ?? "Refused", next.song.revision);
      }
      if (ok) {
        // High-level edits (a Sound, source removal) can add/remove cables without a primitive connection command.
        const explicit = new Set(commands.flatMap((c) => "coll" in c && c.coll === "connections" ? [c.op === "add" ? c.item.id : "id" in c ? c.id : ""] : []));
        const beforeIds = new Set(before.song.connections.map((c) => c.id)), nextIds = new Set(next.song.connections.map((c) => c.id));
        for (const cable of next.song.connections) if (!beforeIds.has(cable.id) && !explicit.has(cable.id)) cableJourney(cable.source, cable.target, true, "add accepted", next.song.revision);
        for (const cable of before.song.connections) if (!nextIds.has(cable.id) && !explicit.has(cable.id)) cableJourney(cable.source, cable.target, true, "remove accepted", next.song.revision);
      }
      const envelope = ok ? next.log.at(-1) : undefined;
      if (ok && next.sync === "server" && envelope) {
        if (savingJourneys.size >= MAX_JOURNEYS) savingJourneys.delete(savingJourneys.keys().next().value!);
        savingJourneys.set(envelope.key, id);
      } else {
        if (ok) director.stage(id, "save", null, "Memory only: not saved to the server");
        director.end(id);
      }
    };
    /** Run a transition; true if the song changed. */
    const run = (transition: (s: EditorState) => EditorState): boolean => {
      const before = get();
      const next = transition(before);
      const entry = next.log.at(-1);
      if (entry && entry !== before.log.at(-1)) reportEdit(before, next, entry.label, next.pending.at(-1)?.commands ?? (entry.source === "undo" ? before.undoStack.at(-1)?.commands : entry.source === "redo" ? before.redoStack.at(-1)?.commands : []) ?? []);
      set(next);
      return next.song !== before.song;
    };
    const commit = (label: string, command: Command | undefined, source: EditSource = "ui") =>
      command === undefined ? refuse(`That can't be changed: ${label}.`) : get().edit(label, [command], source);
    const refuse = (message: string) => {
      set({ error: message });
      return false;
    };
    const named = (id: string) => channelOf(get().song, id)?.name ?? id;
    return {
      ...initialEditor(initial),
      edit: (label, commands, source) => {
        const before = get(), next = commitEdit(before, { label, commands, source }, e);
        reportEdit(before, next, label, commands);
        set(next); return next.song !== before.song;
      },
      setChannelVolume: (id, db) => {
        const channel = channelOf(get().song, id);
        if (channel === undefined) return refuse(`There is no channel ${id}.`);
        const value = clamp(db, VOLUME_DB.min, VOLUME_DB.max);
        return channel.volDb === value ? false : commit(`${channel.name} volume`, channelUpdate(id, { volDb: value }));
      },
      setChannelMute: (id, mute) => {
        const channel = channelOf(get().song, id);
        if (channel === undefined) return refuse(`There is no channel ${id}.`);
        return channel.mute === mute ? false : commit(`${channel.name} ${mute ? "mute" : "unmute"}`, channelUpdate(id, { mute }));
      },
      setChannelSolo: (id, solo) => {
        const channel = channelOf(get().song, id);
        if (channel === undefined) return refuse(`There is no channel ${id}.`);
        return channel.solo === solo ? false : commit(`${channel.name} ${solo ? "solo" : "unsolo"}`, channelUpdate(id, { solo }));
      },
      setChannelPan: (id, pan) => {
        const channel = channelOf(get().song, id);
        if (channel === undefined) return refuse(`There is no channel ${id}.`);
        const value = clamp(pan, -1, 1);
        return channel.pan === value ? false : commit(`${channel.name} pan`, channelUpdate(id, { pan: value }));
      },
      setInstrumentParam: (id, param, value) => {
        const command = instrumentParamCommand(get().song, id, param, value);
        if (command === undefined) return refuse(`${named(id)} has no instrument to edit.`);
        return commit(`${named(id)} ${param}`, command);
      },
      setInstrumentParams: (id, values, label) => {
        if (Object.keys(values).length === 0) return false;
        const command = instrumentParamsCommand(get().song, id, values);
        if (command === undefined) return refuse(`${named(id)} has no instrument to edit.`);
        return commit(label ?? `${named(id)} sound`, command);
      },
      setLoopEnabled: (enabled) => (get().song.loop.enabled === enabled ? false : commit(enabled ? "Loop on" : "Loop off", loopCommand(get().song, enabled))),
      setTempo: (bpm) => {
        const value = clamp(Math.round(bpm * 10) / 10, 20, 400);
        return get().song.tempo.length === 1 && get().song.tempo[0]!.bpm === value ? false : commit(`Tempo ${value}`, tempoCommand(value));
      },
      migrate: (label, commands, notice) => {
        const before = get();
        const { state: next } = apply(before, commands, label, "ui", e);
        reportEdit(before, next, label, commands);
        set(next.song === before.song ? next : { ...next, notice });
        return next.song !== before.song;
      },
      quiet: (label, commands) => {
        const before = get();
        const { state: next } = apply(before, commands, label, "agent", e);
        reportEdit(before, next, label, commands);
        set(next);
        return next.song !== before.song;
      },
      commitQuiet: (label, commands) => {
        const before = get(), next = commitQuiet(before, { label, commands }, e);
        reportEdit(before, next, label, commands);
        set(next);
        return next.song !== before.song;
      },
      undo: () => run((s) => undoStep(s, e)),
      redo: () => run((s) => redoStep(s, e)),
      clearError: () => set({ error: undefined }),
      commitEnvelope: (envelope, source) => {
        const before = get();
        const next = commitEdit(before, { label: envelope.label ?? "Agent edit", commands: envelope.commands, source, baseRevision: envelope.baseRevision, idempotencyKey: envelope.idempotencyKey }, e);
        reportEdit(before, next, envelope.label ?? "Agent edit", envelope.commands);
        set(next);
        if (next.song === before.song) return { ok: false, error: next.error ?? "The edit was refused." };
        return { ok: true, revision: next.song.revision, changes: next.log.at(-1)?.changes ?? 0 };
      },
      acknowledge: (key, revision) => {
        reportSave(key, true, `Server revision ${revision}`);
        set((s) => {
          const pending = s.pending[0]?.idempotencyKey === key ? s.pending.slice(1) : s.pending;
          return { pending, savedRevision: revision, saving: pending.length > 0 && s.saving, saveFailed: false };
        });
      },
      markSaved: (revision) => {
        for (const [key] of savingJourneys) if (get().log.some((entry) => entry.key === key && entry.revision <= revision)) reportSave(key, true, `Server revision ${revision}`);
        set({ savedRevision: revision, saving: false, saveFailed: false });
      },
      setSaving: (saving, failed = false, reason) => { if (failed) { const key = get().pending[0]?.idempotencyKey; if (key) reportSave(key, false, reason ?? "Server save failed; retry queued"); } set({ saving, saveFailed: failed }); },
      loadSong: (song, opts) => {
        closePending(opts.notice ?? "Song reloaded before save acknowledgement");
        set((s) => ({
          ...initialEditor(song),
          log: s.log,
          nextSeq: s.nextSeq,
          sync: opts.sync,
          savedRevision: opts.sync === "server" ? song.revision : null,
          notice: opts.notice,
        }));
      },
      goMemory: (notice) => { closePending(notice); set({ sync: "memory", pending: [], saving: false, saveFailed: false, savedRevision: null, notice }); },
      setNotice: (notice, id) => { if (notice) rememberRefusal(notice, id); set({ notice }); },
    };
  });
}

/** The app's one song store. */
export const synthStore: SynthStore = createSynthStore();
export function useSynth<T>(selector: (state: SynthState) => T): T {
  return useStore(synthStore, selector);
}

director.registerState("song", () => {
  const s = synthStore.getState();
  return { id: s.song.id, revision: s.song.revision, savedRevision: s.savedRevision, tracks: s.song.channels.map((c) => ({ id: c.id, name: c.name, module: headNode(c)?.module.id ?? null })), undo: s.undoStack.slice(-5).map((e) => e.label), redo: s.redoStack.slice(-5).map((e) => e.label) };
});
synthStore.subscribe((s, previous) => {
  if (s.error && s.error !== previous.error) rememberProblem(s.error);
  if (s.notice !== previous.notice) rememberNotice(s.notice);
});
director.registerState("notices", noticeSnapshot);
