// The Synth song routes, mounted at /api/songs (so the access guard in index.ts covers them).
// All edits arrive as command envelopes and go through applyToSong, the one write path the CLI
// and MCP use too. This file never builds a file path: the store does, from a checked id.
import { projectRoutes } from "./song-project.ts";
import { renderJobs } from "./render-jobs.ts";
import { Envelope, FrozenState, freezeProblem, InvalidCommandError, StaleRevisionError, inspectRegion, type Problem } from "@creation-studio/synth";
import { appliedKeys, renderFit, branchSong, saveVersion, jobOutputDir, applyToSong, createSong, getSong, listSongs, listVersions, restoreVersion } from "@creation-studio/synth/node";
import fs from "node:fs";
import path from "node:path";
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
songRoutes.route("/", projectRoutes);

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

songRoutes.post("/:id/applied", async (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  if (!id.success || !("song" in load(id.data))) return notFound(c, "that");
  const body = z.object({ keys: z.array(z.string().min(8).max(120)).max(500) }).safeParse(await c.req.json().catch(() => undefined));
  if (!body.success) return c.json({ error: "Send at most 500 idempotency keys in {keys}." }, 422);
  return c.json({ applied: appliedKeys(id.data, body.data.keys) });
});

songRoutes.post("/:id/branch", async (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  if (!id.success || !("song" in load(id.data))) return notFound(c, "that");
  const body = z.object({ revision: z.number().int().min(0), title: z.string().trim().min(1).max(120).optional() }).safeParse(await c.req.json().catch(() => undefined));
  if (!body.success) return c.json({ error: "Send {revision, title?} to recover a song." }, 422);
  return c.json(branchSong(id.data, body.data.revision, body.data.title), 201);
});

songRoutes.post("/:id/versions", async (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  if (!id.success) return notFound(c, "that");
  const r = load(id.data);
  if (!("song" in r)) return notFound(c, id.data);
  const body = z.object({ label: z.string().trim().min(1).max(120) }).safeParse(await c.req.json().catch(() => undefined));
  if (!body.success) return c.json({ error: "Give the version a name (up to 120 characters)." }, 422);
  return c.json(saveVersion(r.song, body.data.label), 201);
});

songRoutes.get("/:id/versions", (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  if (!id.success) return notFound(c, "that");
  return "song" in load(id.data) ? c.json(listVersions(id.data)) : notFound(c, id.data);
});

songRoutes.post("/:id/versions/:revision/restore", async (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  const revision = Revision.safeParse(c.req.param("revision"));
  if (!id.success) return notFound(c, "that");
  if (!revision.success) return c.json({ error: "The revision must be a whole number." }, 422);
  if (!("song" in load(id.data))) return notFound(c, id.data);
  try {
    const body = z.object({ asNew: z.boolean().optional() }).safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: "Send {asNew?}." }, 422);
    const song = body.data.asNew ? branchSong(id.data, revision.data, undefined, true) : restoreVersion(id.data, revision.data);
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

// ---------- The kick and bass fit (INV-036) ----------
// POST renders one bar of the SAVED song's kick and bass in memory and answers with the measurement. It writes nothing and spends nothing.
const FitBody = z.object({ kick: z.string().max(80).optional(), bass: z.string().max(80).optional(), fromBeat: z.number().min(0).max(100000).optional() });
songRoutes.post("/:id/fit", async (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  if (!id.success) return notFound(c, "that");
  const body = FitBody.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: "Send {kick?, bass?, fromBeat?}.", problems: problemsOf(body.error) }, 422);
  const r = load(id.data);
  if (!("song" in r)) return notFound(c, id.data);
  const out = renderFit(r.song, body.data);
  return "error" in out ? c.json(out, 422) : c.json(out);
});

// ---------- Export (WAV 24 bit, MP3 320, stems, MIDI) ----------
// POST renders the SAVED song into <data>/renders/<song id>/ and answers with the files (name, kind, size, download url). It spends nothing.
// GET /:id/export/file?path= only serves a finished file of that folder; it never renders. Names are checked segment by segment.
const ExportBody = z.object({
  revision: z.number().int().min(0).optional(),
  wav: z.boolean().default(false),
  mp3: z.boolean().default(false),
  stems: z.boolean().default(false),
  stemMode: z.enum(["tracks", "groups", "reference"]).optional(),
  midi: z.boolean().default(false),
  fromBar: z.number().int().min(1).max(100000).optional(),
  toBar: z.number().int().min(1).max(100000).optional(),
  tailSeconds: z.number().min(0).max(30).optional(),
  format: z.enum(["s16", "s24", "f32"]).optional(),
  sampleRate: z.union([z.literal(44100), z.literal(48000)]).optional(),
  target: z.union([z.enum(["streaming", "club"]), z.object({ lufs: z.number().min(-24).max(-4), truePeakDb: z.number().min(-3).max(0) })]).optional(),
}).refine((b) => b.wav || b.mp3 || b.stems || b.midi, "Choose at least one of wav, mp3, stems, midi.")
  .refine((b) => b.fromBar === undefined || b.toBar === undefined || b.toBar >= b.fromBar, "toBar must not be before fromBar.");

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const MIME: Record<string, string> = { ".wav": "audio/wav", ".mp3": "audio/mpeg", ".mid": "audio/midi", ".json": "application/json", ".txt": "text/plain; charset=utf-8" };

/** The absolute path of a finished export file given as `name` or `stems/name`, or undefined when it is not one. */
function exportFilePath(id: string, jobId: string, rel: string): string | undefined {
  const parts = rel.split("/");
  if (parts.length > 2 || !parts.every((p) => SAFE_SEGMENT.test(p) && !p.includes(".."))) return undefined;
  if (parts.length === 2 && parts[0] !== "stems") return undefined;
  if (!(path.extname(parts[parts.length - 1]!).toLowerCase() in MIME)) return undefined;
  const job = renderJobs.get(jobId);
  if (!job || job.songId !== id || job.status !== "done" || !job.files.some((f) => f.name === rel)) return undefined;
  const dir = jobOutputDir(job), file = path.join(dir, ...parts);
  try {
    const real = fs.realpathSync(file);
    if (!real.startsWith(fs.realpathSync(dir) + path.sep) || !fs.statSync(real).isFile()) return undefined;
    return real;
  } catch {
    return undefined;
  }
}

songRoutes.post("/:id/export", async (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  if (!id.success) return notFound(c, "that");
  const body = ExportBody.safeParse(await c.req.json().catch(() => undefined));
  if (!body.success) return c.json({ error: "Send {wav?, mp3?, stems?, stemMode? (tracks, groups, reference), midi?, fromBar?, toBar?, tailSeconds?, format? (s16, s24, f32), sampleRate? (44100, 48000), target? (streaming, club or {lufs -24..-4, truePeakDb -3..0})} with at least one format.", problems: problemsOf(body.error) }, 422);
  const r = load(id.data);
  if (!("song" in r)) return notFound(c, id.data);
  const o = body.data;
  if (o.revision !== undefined && o.revision !== r.song.revision) {
    return c.json({ error: "stale", saved: r.song.revision, sent: o.revision }, 409);
  }
  return c.json(renderJobs.enqueue(r.song, o), 202);
});

const FreezeBody = z.object({ channel: SongId, revision: z.number().int().min(0) });
songRoutes.post("/:id/freeze", async (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  if (!id.success) return notFound(c, "that");
  const body = FreezeBody.safeParse(await c.req.json().catch(() => undefined));
  if (!body.success) return c.json({ error: "Send the track and saved song revision." }, 422);
  const r = load(id.data);
  if (!("song" in r)) return notFound(c, id.data);
  if (body.data.revision !== r.song.revision) return c.json({ error: "The song changed. Save, then freeze again." }, 409);
  const problem = freezeProblem(r.song, body.data.channel);
  if (problem) return c.json({ error: problem }, 422);
  return c.json(renderJobs.enqueue(r.song, { freezeChannel: body.data.channel }), 202);
});

songRoutes.get("/:id/freeze/:job", (c) => {
  const job = renderJobs.get(c.req.param("job"));
  if (!job || job.songId !== c.req.param("id") || job.kind !== "freeze" || job.status !== "done") return c.json({ error: "There is no finished freeze for this song." }, 404);
  try {
    return c.json(FrozenState.parse(JSON.parse(fs.readFileSync(path.join(jobOutputDir(job), "freeze.json"), "utf8"))));
  } catch { return c.json({ error: "The freeze result could not be read. Freeze the track again." }, 422); }
});

songRoutes.get("/:id/export/file", (c) => {
  const id = SongId.safeParse(c.req.param("id"));
  const rel = c.req.query("path") ?? "";
  const abs = id.success ? exportFilePath(id.data, c.req.query("job") ?? "", rel) : undefined;
  if (abs === undefined) return c.json({ error: "There is no such exported file." }, 404);
  // Read whole (an export is tens of MB at most): a streamed body crashed the server once when the client closed early.
  const bytes = fs.readFileSync(abs);
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": MIME[path.extname(abs).toLowerCase()]!, "Content-Length": String(bytes.length), "Content-Disposition": `attachment; filename="${path.basename(abs)}"` },
  });
});
