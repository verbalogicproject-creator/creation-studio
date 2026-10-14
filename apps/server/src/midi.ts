import fs from "node:fs/promises";
import path from "node:path";
import { Hono } from "hono";
import { z } from "zod";
import { dataDir } from "@creation-studio/core";
import { SongMidi } from "@creation-studio/synth";

export const MidiSetup = SongMidi.extend({ devices: z.array(z.object({ name: z.string().min(1).max(120), displayName: z.string().min(1).max(120), role: z.enum(["notes", "controls", "both"]) }).strict()).max(256).default([]) }).strict().superRefine((s, ctx) => {
  for (const key of ["controls", "links", "devices"] as const) {
    const ids = s[key].map((r) => "id" in r ? r.id : r.name);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: `Duplicate MIDI ${key}` });
  }
  for (const link of s.links) if (!s.controls.some((c) => c.id === link.control)) ctx.addIssue({ code: "custom", message: `Unknown MIDI control ${link.control}` });
});
export function createMidiRoutes(directory = dataDir) {
  const routes = new Hono(), file = path.join(directory, "midi.json");
  let writes = Promise.resolve();
  routes.get("/", async (c) => {
    try { return c.json(MidiSetup.parse(JSON.parse(await fs.readFile(file, "utf8")))); }
    catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return c.json(MidiSetup.parse({})); throw e; }
  });
  routes.post("/", async (c) => {
    const result = MidiSetup.safeParse(await c.req.json().catch(() => null));
    if (!result.success) return c.json({ error: result.error.message }, 400);
    const write = writes.then(async () => {
      await fs.mkdir(directory, { recursive: true });
      const temporary = `${file}.tmp`;
      await fs.writeFile(temporary, `${JSON.stringify(result.data, null, 2)}\n`, "utf8");
      await fs.rename(temporary, file);
    });
    writes = write.catch(() => {});
    await write;
    return c.json(result.data);
  });
  return routes;
}
export const midiRoutes = createMidiRoutes();
