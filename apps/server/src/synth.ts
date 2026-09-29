// The Synth song routes, mounted at /api/songs (so the access guard in index.ts covers them).
// All edits arrive as command envelopes and go through applyToSong, the one write path the CLI
// and MCP use too. This file never builds a file path: the store does, from a checked id.
import { Envelope, InvalidCommandError, StaleRevisionError, inspectRegion, type Problem } from "@creation-studio/synth";
import { applyToSong, createSong, getSong, listSongs, listVersions, restoreVersion } from "@creation-studio/synth/node";
import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";

/** Ids the store makes are `song-<hex>`; anything that could climb out of the folder is refused here. */
const SongId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/, "That is not a song id.");

const NewSong = z.object({
  title: z.string().trim().min(1).max(120),
  bpm: z.number().min(20).max(400).optional(),
  template: z.enum(["empty", "psy"]).optional(),
});

const Region = z.object({
  from: z.coerce.number().min(0).default(0),
  to: z.coerce.number().positive().default(16),
}).refine((r) => r.to > r.from && r.to - r.from <= 4096, "to must be after from, at most 4096 beats apart");

const Revision = z.coerce.number().int().min(0);

const problemsOf = (e: ZodError): Problem[] => e.issues.map((i) => ({ severity: "error", path: i.path.join("."), message: i.message }));

/** The songs API. Errors are answered in plain words, with the right status. */
export const songRoutes = new Hono();

const notFound = (c: Context, id: string) => c.json({ error: `There is no song ${id}.` }, 404);
const isMissing = (e: unknown) => e instanceof Error && /^No song /.test(e.message);

/** Read a song, or answer 404. */
function load(id: string): { song: ReturnType<typeof getSong> } | { missing: true } {
  try {
    return { song: getSong(id) };
  } catch (e) {
    if (isMissing(e)) return { missing: true };
    throw e;
  }
}

songRoutes.get("/", (c) => c.json(listSongs()));

songRoutes.post("/", async (c) => {
  const body = NewSong.safeParse(await c.req.json().catch(() => undefined));
  if (!body.success) return c.json({ error: "Send {title, bpm?, template?}.", problems: problemsOf(body.error) }, 422);
  return c.json(createSong(body.data.title, { bpm: body.data.bpm, template: body.data.template }), 201);
});

songRoutes.get("/:id", (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  if (!id.success) return notFound(c, "that");
  const r = load(id.data);
  return "song" in r ? c.json(r.song) : notFound(c, id.data);
});

songRoutes.post("/:id/commands", async (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  if (!id.success) return notFound(c, "that");
  const envelope = Envelope.safeParse(await c.req.json().catch(() => undefined));
  if (!envelope.success) return c.json({ error: "That is not a command envelope.", problems: problemsOf(envelope.error) }, 422);
  try {
    const r = await applyToSong(id.data, envelope.data);
    return c.json({ revision: r.revision, changes: r.changes, inverse: r.inverse, problems: r.problems, replayed: r.replayed === true });
  } catch (e) {
    if (e instanceof StaleRevisionError) return c.json({ error: e.message, current: e.current }, 409);
    if (e instanceof InvalidCommandError) return c.json({ error: e.message, problems: e.problems }, 422);
    if (e instanceof ZodError) return c.json({ error: "A command is not valid.", problems: problemsOf(e) }, 422);
    if (isMissing(e)) return notFound(c, id.data);
    throw e;
  }
});

songRoutes.get("/:id/versions", (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  if (!id.success) return notFound(c, "that");
  return "song" in load(id.data) ? c.json(listVersions(id.data)) : notFound(c, id.data);
});

songRoutes.post("/:id/versions/:revision/restore", (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  const revision = Revision.safeParse(c.req.param("revision"));
  if (!id.success) return notFound(c, "that");
  if (!revision.success) return c.json({ error: "The revision must be a whole number." }, 422);
  if (!("song" in load(id.data))) return notFound(c, id.data);
  try {
    const song = restoreVersion(id.data, revision.data);
    return c.json({ revision: song.revision, song });
  } catch (e) {
    if (e instanceof Error && /has no version/.test(e.message)) return c.json({ error: e.message }, 404);
    throw e;
  }
});

songRoutes.get("/:id/inspect", (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  if (!id.success) return notFound(c, "that");
  const region = Region.safeParse({ from: c.req.query("from") ?? undefined, to: c.req.query("to") ?? undefined });
  if (!region.success) return c.json({ error: "Give ?from= and ?to= in beats (to after from).", problems: problemsOf(region.error) }, 422);
  const r = load(id.data);
  return "song" in r ? c.json(inspectRegion(r.song, region.data.from, region.data.to)) : notFound(c, id.data);
});
