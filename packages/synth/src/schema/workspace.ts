// The desk's workspace (DK1a, `docs/reviews/how-it-works-2026-10-11.md` §2 and §7.3): which windows
// are open, where, at which plugin scale, the saved layouts and the cable mode. It is a view of the
// song and never copies song data: a window holds ids only. It is saved into a `.csp` file as
// `workspace`; on import the song's ids may be remapped, and `remapWorkspace` follows them.
import { z } from "zod";
import { Id } from "./common.ts";
import { addressKey, NodeAddress, nodeAt, type OwnerRef } from "./address.ts";
import type { Song } from "./song.ts";

export const WORKSPACE_VERSION = 1 as const;

/** What a window shows. Most window types show the whole song and need no reference. */
export const WindowRef = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("song") }),
  z.object({ kind: z.literal("channel"), id: Id }),
  z.object({ kind: z.literal("node"), address: NodeAddress }),
  z.object({ kind: z.literal("pattern"), id: Id }),
  z.object({ kind: z.literal("shape"), id: Id }),
]);
export type WindowRef = z.infer<typeof WindowRef>;

export const PLUGIN_SCALES = [1, 1.25, 1.5, 2] as const;

export const WindowState = z.object({
  /** The window instance id (stable across saves). */
  id: Id,
  /** A window type from the desk's registry (`apps/web/src/desk/registry.ts`): "playlist", "plugin", "instrument"… */
  type: z.string().min(1).max(40),
  ref: WindowRef.default({ kind: "song" }),
  x: z.number(), y: z.number(),
  w: z.number().positive(), h: z.number().positive(),
  z: z.number().int().min(0).default(0),
  minimised: z.boolean().default(false),
  maximised: z.boolean().default(false),
  /** Plugin and instrument windows: the face's scale step. */
  scale: z.union([z.literal(1), z.literal(1.25), z.literal(1.5), z.literal(2)]).optional(),
  /** A window detached into its own browser window (spec §6 step 7). */
  detached: z.boolean().default(false),
});
export type WindowState = z.infer<typeof WindowState>;

export const CableMode = z.enum(["full", "dim", "focused", "off"]);

export const Workspace = z.object({
  version: z.literal(WORKSPACE_VERSION).default(WORKSPACE_VERSION),
  windows: z.array(WindowState).default([]),
  focused: Id.optional(),
  /** Named layouts: window geometry by window type and reference, applied over what is open. */
  layouts: z.array(z.object({ name: z.string().min(1).max(60), windows: z.array(WindowState) })).default([]),
  cableMode: CableMode.default("focused"),
  browserWidth: z.number().min(200).max(480).default(252),
  snap: z.boolean().default(true),
  /**
   * The selection bus (DAW Wave 1, design rule R3): the channel, pattern and lane the editors follow. A view, never song
   * data, so undo never moves it. Each part is optional and pruned when its subject is gone.
   */
  selection: z.object({
    channel: Id.optional(), pattern: Id.optional(), lane: Id.optional(),
    /** DAW Wave 2: the playlist's time selection in beats (a ruler drag or a section click); the loop mirrors it. */
    range: z.object({ start: z.number().min(0), end: z.number().min(0) }).refine((r) => r.end > r.start, "A range needs an end after its start.").optional(),
  }).default({}),
  /** Hotkey overrides by desk command id ("Ctrl+B"); a command not listed uses its default (the FL map, rule R2). "" unbinds. */
  keymap: z.record(z.string().max(40)).default({}),
});
export type Workspace = z.infer<typeof Workspace>;

/**
 * Old id → new id, per kind, as a `.csp` import or a duplicate produces them. Ids missing from a map are kept.
 * Node ids repeat across patches (every channel has an `inst`), so `nodes` is keyed by the OLD node's `addressKey`.
 */
export type IdMap = { channels?: Map<string, string>; buses?: Map<string, string>; nodes?: Map<string, string>; patterns?: Map<string, string>; shapes?: Map<string, string> };

const via = (m: Map<string, string> | undefined, id: string) => m?.get(id) ?? id;

function remapOwner(o: OwnerRef, ids: IdMap): OwnerRef {
  if (o.kind === "channel") return { kind: "channel", id: via(ids.channels, o.id) };
  if (o.kind === "bus") return { kind: "bus", id: via(ids.buses, o.id) };
  return o;
}

function remapRef(r: WindowRef, ids: IdMap): WindowRef {
  switch (r.kind) {
    case "song": return r;
    case "channel": return { kind: "channel", id: via(ids.channels, r.id) };
    case "pattern": return { kind: "pattern", id: via(ids.patterns, r.id) };
    case "shape": return { kind: "shape", id: via(ids.shapes, r.id) };
    case "node": return { kind: "node", address: { ...r.address, owner: remapOwner(r.address.owner, ids), node: ids.nodes?.get(addressKey(r.address)) ?? r.address.node } };
  }
}

/** The workspace with every window reference moved to the new ids. Pure. */
export function remapWorkspace(ws: Workspace, ids: IdMap): Workspace {
  const win = (w: WindowState): WindowState => ({ ...w, ref: remapRef(w.ref, ids) });
  const { channel, pattern, lane, range } = ws.selection;
  const selection = { ...(channel ? { channel: via(ids.channels, channel) } : {}), ...(pattern ? { pattern: via(ids.patterns, pattern) } : {}), ...(lane ? { lane } : {}), ...(range ? { range } : {}) };
  return { ...ws, windows: ws.windows.map(win), layouts: ws.layouts.map((l) => ({ ...l, windows: l.windows.map(win) })), selection };
}

/** Whether what a window shows still exists in the song. */
export function refExists(song: Song, r: WindowRef): boolean {
  switch (r.kind) {
    case "song": return true;
    case "channel": return song.channels.some((c) => c.id === r.id);
    case "pattern": return song.patterns.some((p) => p.id === r.id);
    case "shape": return song.shapes.some((s) => s.id === r.id);
    case "node": return nodeAt(song, r.address) !== undefined;
  }
}

/** The workspace without windows whose subject is gone (after a delete, an undo, a project switch). Layouts keep their entries: they apply only when the subject exists. */
export function pruneWorkspace(ws: Workspace, song: Song): Workspace {
  const windows = ws.windows.filter((w) => refExists(song, w.ref));
  const focused = ws.focused !== undefined && windows.some((w) => w.id === ws.focused) ? ws.focused : undefined;
  const { focused: _f, ...rest } = ws;
  const { channel, pattern, lane, range } = ws.selection;
  const selection = {
    ...(range ? { range } : {}), // time, not a song object: nothing to prune
    ...(channel && song.channels.some((c) => c.id === channel) ? { channel } : {}),
    ...(pattern && song.patterns.some((p) => p.id === pattern) ? { pattern } : {}),
    ...(lane && song.lanes.some((l) => l.id === lane) ? { lane } : {}),
  };
  return { ...rest, windows, selection, ...(focused === undefined ? {} : { focused }) };
}
