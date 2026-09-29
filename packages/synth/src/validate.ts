// Song-level checks that a schema can't express: references between parts of the document.
import { validatePatch } from "./schema/patch.ts";
import { Song } from "./schema/song.ts";

export type Problem = { severity: "error" | "warning"; path: string; message: string };

/** Parse and check a song. Errors make it invalid; warnings are shown but allowed. */
export function validateSong(input: unknown): { song: Song | null; problems: Problem[] } {
  const parsed = Song.safeParse(input);
  if (!parsed.success) {
    return { song: null, problems: parsed.error.issues.map((i) => ({ severity: "error" as const, path: i.path.join("."), message: i.message })) };
  }
  const song = parsed.data;
  const problems: Problem[] = [];
  const err = (path: string, message: string) => problems.push({ severity: "error", path, message });
  const warn = (path: string, message: string) => problems.push({ severity: "warning", path, message });

  const unique = (items: { id: string }[], what: string) => {
    const seen = new Set<string>();
    for (const x of items) {
      if (seen.has(x.id)) err(what, `Two ${what} are called ${x.id}.`);
      seen.add(x.id);
    }
    return seen;
  };
  const channels = unique(song.channels, "channels");
  const buses = unique(song.buses, "buses");
  const patterns = new Map(song.patterns.map((p) => [p.id, p]));
  unique(song.patterns, "patterns");
  unique(song.lanes, "lanes");
  unique(song.sections, "sections");
  unique(song.takes, "takes");
  unique(song.automation, "automation");
  unique(song.lanes.flatMap((l) => l.blocks), "blocks");

  for (const p of song.patterns) {
    if (p.kind === "midi") {
      for (const [ch, notes] of Object.entries(p.notes)) {
        if (!channels.has(ch)) err(`patterns.${p.id}.notes.${ch}`, `Pattern ${p.id} has notes for channel ${ch}, which doesn't exist.`);
        unique(notes, `notes in ${p.id}/${ch}`);
        for (const n of notes) if (n.start >= p.lengthBeats) warn(`patterns.${p.id}`, `Note ${n.id} starts after the end of pattern ${p.id}, so it never plays.`);
      }
    } else if (p.kind === "audio" && !channels.has(p.channel)) err(`patterns.${p.id}.channel`, `Audio pattern ${p.id} plays on channel ${p.channel}, which doesn't exist.`);
  }
  for (const lane of song.lanes) {
    for (const b of lane.blocks) if (!patterns.has(b.pattern)) err(`lanes.${lane.id}.blocks.${b.id}`, `Block ${b.id} uses pattern ${b.pattern}, which doesn't exist.`);
  }
  for (const ch of song.channels) {
    for (const s of ch.sends) if (!buses.has(s.bus)) err(`channels.${ch.id}.sends`, `Channel ${ch.id} sends to bus ${s.bus}, which doesn't exist.`);
    if (ch.output && !buses.has(ch.output)) err(`channels.${ch.id}.output`, `Channel ${ch.id} outputs to ${ch.output}, which isn't a bus.`);
    if (ch.duckFrom && !channels.has(ch.duckFrom.channel)) err(`channels.${ch.id}.duckFrom`, `Channel ${ch.id} ducks from ${ch.duckFrom.channel}, which doesn't exist.`);
    if (ch.sidechainFrom && !channels.has(ch.sidechainFrom)) err(`channels.${ch.id}.sidechainFrom`, `Channel ${ch.id} takes a sidechain from ${ch.sidechainFrom}, which doesn't exist.`);
    if (ch.kind === "instrument" && !ch.instrument) warn(`channels.${ch.id}`, `Instrument channel ${ch.id} has no instrument yet.`);
    for (const [where, patch] of [["instrument", ch.instrument], ["inserts", ch.inserts]] as const) {
      for (const p of patch ? validatePatch(patch) : []) err(`channels.${ch.id}.${where}`, p.message);
    }
  }
  // Group routing must not loop (a group feeding itself through another group).
  for (const bus of song.buses) {
    const seen = new Set<string>([bus.id]);
    for (let at = bus.output; at; at = song.buses.find((b) => b.id === at)?.output) {
      if (seen.has(at)) { err(`buses.${bus.id}.output`, `Bus routing loops back to ${at}.`); break; }
      seen.add(at);
    }
  }
  const nodeIds = new Set([...song.channels.flatMap((c) => [...(c.instrument?.nodes ?? []), ...c.inserts.nodes]), ...song.buses.flatMap((b) => b.inserts.nodes), ...song.master.inserts.nodes].map((n) => n.id));
  for (const a of song.automation) {
    if (!nodeIds.has(a.target.node)) err(`automation.${a.id}`, `Automation ${a.id} targets node ${a.target.node}, which isn't in the song.`);
    if (a.scope === "clip" && !(a.pattern && patterns.has(a.pattern))) err(`automation.${a.id}`, `Clip automation ${a.id} needs an existing pattern.`);
  }
  for (const m of song.macros) for (const t of m.targets) if (!nodeIds.has(t.target.node)) err(`macros.${m.id}`, `Macro ${m.name} targets node ${t.target.node}, which isn't in the song.`);
  if (song.loop.enabled && !(song.loop.end > song.loop.start)) err("loop", "The loop must end after it starts.");
  return { song: problems.some((p) => p.severity === "error") ? null : song, problems };
}
