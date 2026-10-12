// The agent bridge's fixed list of verbs, written once and checked on BOTH sides: the server
// refuses anything else before it reaches the page, and the page refuses anything else before it
// touches the engine or the song. The list is the whole surface: there is no verb that generates,
// judges, describes, embeds, exports to a service or fetches a URL, so the bridge cannot spend
// money or reach beyond this device. Commands inside `song.apply` are checked against the synth
// package's Command schema, which has no such verb either.
//
// Pure TypeScript with zod only, so the server (Node) and the web app (browser) both import it.
import { Command } from "@creation-studio/synth";
import { z } from "zod";

export const BRIDGE_TIMEOUT_MS = 3000;

export const SAG_ACTION = z.discriminatedUnion("type", [
  z.object({ type: z.literal("click") }).strict(),
  z.object({ type: z.literal("set"), value: z.number().finite() }).strict(),
  z.object({ type: z.literal("menu"), item: z.string().min(1).max(240) }).strict(),
  ...(["press", "release"] as const).map((type) => z.object({ type: z.literal(type), key: z.string().min(1).max(40).optional(), note: z.number().int().min(0).max(127).optional(), velocity: z.number().int().min(1).max(127).optional() }).strict()),
]).refine((a) => a.type !== "press" && a.type !== "release" || (a.key !== undefined) !== (a.note !== undefined), "Supply either key or note").refine((a) => (a.type !== "press" && a.type !== "release") || a.velocity === undefined || (a.type === "press" && a.note !== undefined), "Velocity belongs to a note press");
export type SagAction = z.infer<typeof SAG_ACTION>;
const sagId = z.string().min(3).max(500).regex(/^(p:|s:|c:|w:|b:|src:)/);

export const SAG_ACT_ARGS = z.object({ id: sagId.optional(), words: z.string().min(1).max(240).optional(), action: SAG_ACTION }).strict();

const none = z.object({}).strict();

/** Each verb and the arguments it takes. Extra arguments are refused. */
export const BRIDGE_ARGS = {
  "transport.play": none,
  "transport.stop": none,
  "transport.seek": z.object({ beat: z.number().min(0).max(100_000) }).strict(),
  "transport.panic": none,
  "engine.stats": none,
  "engine.applied": z.object({ key: z.string().min(1).max(240), param: z.string().min(1).max(240) }).strict(),
  /** Measure what is actually sounding for `ms` milliseconds. */
  "engine.observe": z.object({ ms: z.number().int().min(100).max(2000) }).strict(),
  /** Snapshot only; never opens a microphone or starts analysis. */
  "listen.live": none,
  "song.get": none,
  "song.inspect": z.object({ from: z.number().min(0), to: z.number().positive() }).strict().refine((a) => a.to > a.from && a.to - a.from <= 4096, "to must be after from, at most 4096 beats apart"),
  /** Goes through the same store path as the UI, as source "agent": undoable and saved. */
  "song.apply": z.object({
    baseRevision: z.number().int().min(0),
    idempotencyKey: z.string().min(8).max(120),
    commands: z.array(Command).min(1).max(500),
    label: z.string().max(120).optional(),
  }).strict(),
  "song.undo": none,
  "song.redo": none,
  /** The `data-ctl` ids on the page and their current value text. */
  "ui.controls": none,
  "ui.surface": z.object({ filter: z.string().max(240).optional(), report: z.boolean().optional() }).strict(),
  "ui.find": z.object({ words: z.string().min(1).max(240) }).strict(),
  "ui.open": z.object({ id: sagId }).strict(),
  "ui.act": SAG_ACT_ARGS.refine((a) => (a.id !== undefined) !== (a.words !== undefined), "Supply either id or words"),
} as const;

export type BridgeVerb = keyof typeof BRIDGE_ARGS;

/** The frozen list. A test spells it out longhand, so adding a verb is a deliberate edit. */
export const BRIDGE_VERBS: readonly BridgeVerb[] = Object.freeze(Object.keys(BRIDGE_ARGS) as BridgeVerb[]);

export type VerbCheck =
  | { ok: true; verb: BridgeVerb; args: Record<string, unknown> }
  | { ok: false; code: "unknown-verb" | "bad-args"; error: string };

/** Is this a verb on the list, with arguments of the right shape? Anything else is refused. */
export function checkVerb(verb: unknown, args: unknown): VerbCheck {
  if (typeof verb !== "string" || !Object.prototype.hasOwnProperty.call(BRIDGE_ARGS, verb)) {
    return { ok: false, code: "unknown-verb", error: `"${String(verb).slice(0, 60)}" is not a bridge verb. The verbs are: ${BRIDGE_VERBS.join(", ")}.` };
  }
  const parsed = BRIDGE_ARGS[verb as BridgeVerb].safeParse(args ?? {});
  if (!parsed.success) {
    return { ok: false, code: "bad-args", error: `${verb}: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "arguments"} ${i.message}`).join("; ")}` };
  }
  return { ok: true, verb: verb as BridgeVerb, args: parsed.data as Record<string, unknown> };
}

/** The server sends this to the page. */
export type BridgeRequest = { id: string; verb: BridgeVerb; args: Record<string, unknown> };
/** The page answers with this, with the same id. */
export type BridgeReply = { id: string; ok: true; result: unknown } | { id: string; ok: false; error: string };
