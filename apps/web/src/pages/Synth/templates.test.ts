import { describe, expect, it, vi } from "vitest";
import { Song, validateSong } from "@creation-studio/synth";
import { BUILT_IN_TEMPLATES, createFromTemplate, psyStarter, saveSongAsTemplate, songAsTemplate, templateEnvelopeCommands, userTemplates, withoutAssets } from "./templates.ts";
import { psyTemplate } from "./template.ts";
import type { SongApi } from "./songApi.ts";

describe("the built-in templates", () => {
  it("each builds a valid song", () => {
    expect(BUILT_IN_TEMPLATES.map((t) => t.id)).toEqual(["psy", "empty", "psy-starter"]);
    for (const t of BUILT_IN_TEMPLATES) {
      const checked = validateSong(t.build());
      expect(checked.problems.filter((p) => p.severity === "error"), t.id).toEqual([]);
    }
  });
  it("Empty has no tracks", () => {
    const song = BUILT_IN_TEMPLATES.find((t) => t.id === "empty")!.build();
    expect(song.channels).toEqual([]);
    expect(song.tempo[0]!.bpm).toBe(145);
  });
  it("the Psy starter has Kick and Psy Bass, each with a home lane and a starter clip, Sync on, 145 BPM", () => {
    const song = psyStarter();
    expect(song.channels.map((c) => c.instrument?.nodes[0]?.module.id)).toEqual(["kick", "psybass"]);
    expect(song.tempo[0]!.bpm).toBe(145);
    for (const c of song.channels) {
      const lane = song.lanes.find((l) => l.channel === c.id);
      expect(lane, c.id).toBeDefined();
      expect(lane!.blocks.length).toBeGreaterThan(0);
      const pattern = song.patterns.find((p) => p.id === lane!.blocks[0]!.pattern);
      expect(pattern?.kind === "midi" && (pattern.notes[c.id]?.length ?? 0) > 0).toBe(true);
    }
    expect(song.channels[1]!.instrument!.nodes[0]!.state.params.sync).toBe(1);
  });
  it("the envelope that makes a song from a template carries its tracks, lanes and sections", () => {
    const song = Song.parse({ ...psyStarter(), sections: [{ id: "s1", name: "Intro", role: "intro", start: 0, length: 8 }] });
    const ops = templateEnvelopeCommands(song);
    expect(ops.some((c) => c.op === "add" && c.coll === "sections")).toBe(true);
    expect(ops.filter((c) => c.op === "add" && c.coll === "channels")).toHaveLength(2);
  });
});

describe("From this song", () => {
  const withAudio = () => {
    const base = psyTemplate();
    const asset = { id: "asset-1", provider: "freesound", sensitive: false, retention: "keep" as const };
    return Song.parse({
      ...base,
      channels: [...base.channels, { id: "audch", name: "Audio", kind: "audio" }],
      sections: [{ id: "s1", name: "Drop", role: "drop", start: 0, length: 16 }],
      patterns: [...base.patterns, { id: "aud", kind: "audio", name: "Loop", lengthBeats: 4, asset, channel: "audch" }],
      lanes: [...base.lanes, { id: "L2", blocks: [{ id: "ba", pattern: "aud", start: 0, length: 4 }] }],
      takes: [{ id: "t1", kind: "audio", asset, clockOrigin: { beat: 0, epoch: 0 }, created: "2026-10-15T00:00:00Z" }],
    });
  };
  it("keeps tracks, Sounds and sections, and carries no notes, no audio patterns, no assets", () => {
    const source = withAudio();
    const t = songAsTemplate(source, "My psy");
    expect(t.title).toBe("My psy");
    expect(t.channels.map((c) => c.id)).toEqual(source.channels.filter((c) => c.kind === "instrument").map((c) => c.id));
    expect(t.channels.map((c) => c.instrument)).toEqual(source.channels.filter((c) => c.kind === "instrument").map((c) => withoutAssets(c.instrument)));
    expect(t.sections.map((s) => s.name)).toEqual(["Drop"]);
    expect(t.buses.length).toBe(source.buses.length);
    for (const p of t.patterns) { expect(p.kind).toBe("midi"); if (p.kind === "midi") expect(Object.values(p.notes).flat()).toEqual([]); }
    expect(t.takes).toEqual([]);
    expect(JSON.stringify(t)).not.toContain("asset-1");
    expect(t.lanes.flatMap((l) => l.blocks).every((b) => t.patterns.some((p) => p.id === b.pattern))).toBe(true);
    expect(validateSong(t).problems.filter((p) => p.severity === "error")).toEqual([]);
  });
  it("saves to the data folder through the route and comes back as a template", async () => {
    const calls: { url: string; init?: { method?: string; body?: string } }[] = [];
    const fetcher = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      calls.push({ url, init });
      if (init?.method === "POST") return { ok: true, status: 201, json: async () => ({ template: { id: "user-x", name: "My psy", created: "t", song: JSON.parse(init.body!).song } }) };
      return { ok: true, status: 200, json: async () => ({ templates: [{ id: "user-x", name: "My psy", created: "t", song: songAsTemplate(psyTemplate(), "My psy") }] }) };
    });
    await saveSongAsTemplate(psyTemplate(), " My psy ", fetcher);
    expect(calls[0]!.url).toBe("/api/templates");
    expect(JSON.parse(calls[0]!.init!.body!).name).toBe("My psy");
    const list = await userTemplates(fetcher);
    expect(list[0]).toMatchObject({ id: "user-x", label: "My psy", user: true });
    expect(list[0]!.build().channels.length).toBeGreaterThan(0);
    await expect(saveSongAsTemplate(psyTemplate(), "  ", fetcher)).rejects.toThrow("Give the template a name.");
  });
});

describe("a new song from a template", () => {
  it("is created empty on the server and filled by one envelope, titled after the template", async () => {
    const created: unknown[] = [], applied: { id: string; commands: unknown[]; label?: string; baseRevision: number }[] = [];
    const api = {
      create: async (input: { title: string; bpm?: number; template?: string }) => { created.push(input); return Song.parse({ schemaVersion: 2, id: "song-new", title: input.title, created: "t", updated: "t", revision: 0 }); },
      apply: async (id: string, e: { commands: unknown[]; label?: string; baseRevision: number }) => { applied.push({ id, ...e }); return { revision: 1, changes: [], inverse: [], problems: [], replayed: false }; },
    } as unknown as SongApi;
    const id = await createFromTemplate(BUILT_IN_TEMPLATES[2]!, { api, uid: () => "k1" });
    expect(id).toBe("song-new");
    expect(created).toEqual([{ title: "Psy starter", bpm: 145, template: "empty" }]);
    expect(applied).toHaveLength(1);
    expect(applied[0]).toMatchObject({ id: "song-new", baseRevision: 0, label: "Psy starter template" });
    expect(applied[0]!.commands.length).toBeGreaterThan(3);
  });
});
