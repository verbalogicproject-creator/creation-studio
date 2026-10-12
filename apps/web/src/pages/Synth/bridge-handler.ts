// The page's side of the agent bridge: what to do with one message from the server. Pure: the
// things it touches (the transport, the song store, the DOM) come in as a `BridgeHost`, so it is
// tested in Node.
//
// The verb list is the one in packages/synth/src/bridge-verbs.ts (`@creation-studio/synth/bridge`), checked here again: the page never
// trusts the server to have filtered. A verb that is not on the list is refused before anything
// else happens, and nothing on the list can spend money or leave this device.
import type { Command } from "@creation-studio/synth";
import { BRIDGE_VERBS, checkVerb, type SagAction, type BridgeReply, type BridgeVerb } from "@creation-studio/synth/bridge";

export { BRIDGE_VERBS };

/** What `engine.observe` measured while it listened. */
export type Observation = {
  verdict: "sounding" | "silent";
  /** Loudest sample, in dBFS; null when the signal was silent (never -Infinity). */
  peakDb: number | null;
  rmsDb: number | null;
  underrunsBefore: number;
  underrunsAfter: number;
  positionBeat: number;
  playing: boolean;
  contextState: string | undefined;
  /** How long it listened, ms. */
  ms: number;
};

export type Applied = { ok: true; revision: number; changes: number } | { ok: false; error: string };

/** Everything the verbs act on. audio.ts, the song store and the DOM implement it in bridge-host.ts. */
export type BridgeHost = {
  play(): void;
  stop(): void;
  panic(): void;
  seek(beat: number): void;
  stats(): unknown;
  appliedValue(key: string, param: string): Promise<number | undefined>;
  observe(ms: number): Promise<Observation>;
  liveReadings?(): unknown;
  songGet(): unknown;
  songInspect(from: number, to: number): unknown;
  songApply(envelope: { baseRevision: number; idempotencyKey: string; commands: Command[]; label?: string }): Applied;
  songUndo(): Applied;
  songRedo(): Applied;
  surface?(filter?: string, report?: boolean): unknown;
  find?(words: string): unknown;
  open?(id: string): Promise<unknown>;
  act?(id: string, action: SagAction): Promise<unknown>;
  controls(): { id: string; value: string }[];
};

// ---------- measuring ----------

/** Below this peak (dBFS) the verdict is "silent". */
export const SILENT_DB = -60;

const toDb = (linear: number): number | null => (linear <= 1e-7 ? null : Math.round(20 * Math.log10(linear) * 10) / 10);

/** Peak and RMS of what was heard, and the verdict. Silence is null, never -Infinity. */
export function measureLevels(chunks: ArrayLike<number>[]): { peakDb: number | null; rmsDb: number | null; verdict: "sounding" | "silent" } {
  let peak = 0;
  let sum = 0;
  let n = 0;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      const v = chunk[i]!;
      const a = Math.abs(v);
      if (a > peak) peak = a;
      sum += v * v;
      n++;
    }
  }
  const peakDb = toDb(peak);
  const rmsDb = n === 0 ? null : toDb(Math.sqrt(sum / n));
  return { peakDb, rmsDb, verdict: peakDb !== null && peakDb > SILENT_DB ? "sounding" : "silent" };
}

// ---------- the handler ----------

const REMEMBER_KEYS = 50;

const failed = (a: Applied): never => {
  throw new Error(a.ok ? "" : a.error);
};

/** Turn one server message into a reply. Returns undefined for something that is not a request at all. */
export function createBridgeHandler(host: BridgeHost): (raw: unknown) => Promise<BridgeReply | undefined> {
  // The last song.apply results by idempotency key: an agent that retries gets the first answer, not a second edit.
  const applied = new Map<string, unknown>();

  async function run(verb: BridgeVerb, args: Record<string, unknown>): Promise<unknown> {
    switch (verb) {
      case "transport.play":
        host.play();
        return { ok: true };
      case "transport.stop":
        host.stop();
        return { ok: true };
      case "transport.seek":
        host.seek(args.beat as number);
        return { ok: true, beat: args.beat };
      case "transport.panic":
        host.panic();
        return { ok: true };
      case "engine.stats":
        return host.stats();
      case "engine.applied":
        return { value: await host.appliedValue(args.key as string, args.param as string) ?? null };
      case "engine.observe":
        return host.observe(args.ms as number);
      case "listen.live":
        if (!host.liveReadings) throw new Error("Live ears unavailable.");
        return host.liveReadings();
      case "song.get":
        return host.songGet();
      case "song.inspect":
        return host.songInspect(args.from as number, args.to as number);
      case "song.apply": {
        const key = args.idempotencyKey as string;
        const seen = applied.get(key);
        if (seen !== undefined) return { ...(seen as object), replayed: true };
        const r = host.songApply(args as Parameters<BridgeHost["songApply"]>[0]);
        if (!r.ok) return failed(r);
        const result = { revision: r.revision, changes: r.changes, replayed: false };
        applied.set(key, result);
        if (applied.size > REMEMBER_KEYS) applied.delete(applied.keys().next().value!);
        return result;
      }
      case "song.undo": {
        const r = host.songUndo();
        return r.ok ? { revision: r.revision } : failed(r);
      }
      case "song.redo": {
        const r = host.songRedo();
        return r.ok ? { revision: r.revision } : failed(r);
      }
      case "ui.surface":
        if (!host.surface) throw new Error("Desk surface unavailable.");
        return host.surface(args.filter as string | undefined, args.report as boolean | undefined);
      case "ui.find":
        if (!host.find) throw new Error("Desk surface unavailable.");
        return host.find(args.words as string);
      case "ui.open":
        if (!host.open) throw new Error("Desk surface unavailable.");
        return host.open(args.id as string);
      case "ui.act":
        if (!host.act) throw new Error("Desk surface unavailable.");
        return host.act((args.id ?? args.words) as string, args.action as SagAction);
      case "ui.controls":
        return host.controls();
      default: {
        const never: never = verb;
        throw new Error(`Unhandled verb ${String(never)}.`);
      }
    }
  }

  return async (raw) => {
    if (typeof raw !== "object" || raw === null) return undefined;
    const { id, verb, args } = raw as { id?: unknown; verb?: unknown; args?: unknown };
    if (typeof id !== "string") return undefined;
    const checked = checkVerb(verb, args);
    if (!checked.ok) return { id, ok: false, error: checked.error };
    try {
      return { id, ok: true, result: await run(checked.verb, checked.args) };
    } catch (e) {
      return { id, ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  };
}
