import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { ProjectError, Workspace } from "@creation-studio/synth";
import { getSong, missingProjectMedia, openProjectBytes, projectForSong, relinkSong } from "@creation-studio/synth/node";

export const projectRoutes = new Hono();
const SongId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/).refine((s) => !s.includes(".."));
/** A filename the OS accepts, from a song title (the same rule as the web app's `safeFileName`). */
export function safeFileName(title: string): string {
  const cleaned = title.replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "").replace(/[. ]+$/, "").slice(0, 80).trim();
  return cleaned || "project";
}
/** `Content-Disposition` for a download named by the title: an ASCII fallback plus the UTF-8 name. */
export function attachment(title: string, format: string): string {
  const name = `${safeFileName(title)}.${format}`;
  return `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
export const MAX_IMPORT_BYTES = 256 * 1024 * 1024;
projectRoutes.use("/import", bodyLimit({ maxSize: MAX_IMPORT_BYTES, onError: (c) => c.json({ error: "The project is over 256 MB. Save a smaller archive or use a .csp with media already in the library." }, 413) }));
projectRoutes.post("/import", async (c) => {
  const type = c.req.header("content-type")?.split(";")[0];
  if (type !== "application/json" && type !== "application/zip") return c.json({ error: "Send a .csp as application/json or a .cspz as application/zip." }, 422);
  const result = await openProjectBytes(new Uint8Array(await c.req.arrayBuffer()), type === "application/zip");
  return c.json(result, 201);
});
projectRoutes.post("/:id/project", async (c) => {
  const id = SongId.parse(c.req.param("id"));
  const body = z.object({ format: z.enum(["csp", "cspz"]), workspace: Workspace.optional(), includeUser: z.boolean().optional() }).safeParse(await c.req.json().catch(() => undefined));
  if (!body.success) return c.json({ error: "Send {format: csp or cspz, workspace?, includeUser?}." }, 422);
  const result = await projectForSong(id, { collect: body.data.format === "cspz", workspace: body.data.workspace, includeUser: body.data.includeUser });
  return new Response(new Uint8Array(result.bytes), { headers: { "Content-Type": body.data.format === "cspz" ? "application/zip" : "application/json", "Content-Disposition": attachment(getSong(id).title, body.data.format), "Content-Length": String(result.bytes.length) } });
});
projectRoutes.post("/:id/relink", async (c) => {
  const id = SongId.parse(c.req.param("id"));
  const body = z.object({ from: z.string().min(1).max(200), to: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/) }).safeParse(await c.req.json().catch(() => undefined));
  if (!body.success) return c.json({ error: "Choose the missing sample and an available library sample in {from, to}." }, 422);
  const song = relinkSong(id, body.data.from, body.data.to);
  return c.json({ song, revision: song.revision });
});
projectRoutes.get("/:id/missing", (c) => {
  return c.json({ missing: missingProjectMedia(SongId.parse(c.req.param("id"))) });
});
projectRoutes.onError((e, c) => {
  if (e instanceof ProjectError) return c.json({ error: e.message }, 422);
  if (e instanceof z.ZodError) return c.json({ error: "The project request is not valid. Check the song id and file options." }, 422);
  if (/^No song /.test(e.message)) return c.json({ error: e.message }, 404);
  throw e;
});
