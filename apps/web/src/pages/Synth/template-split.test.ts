// The user's new songs show what plays (2026-10-16): Kick, Bass and Drums each on their own named lane with their own clip,
// no multi-track "Roll" clip; the sound is the same as the multi-track template.
import { expect, it } from "vitest";
import { unroll } from "@creation-studio/synth";
import { psySong, psyTemplate } from "./template.ts";

it("psySong puts each track on its own lane with its own clip, and plays exactly what the template plays", () => {
  const song = psySong(() => "2026-10-16T00:00:00.000Z"), base = psyTemplate(() => "2026-10-16T00:00:00.000Z");
  const tracks = song.lanes.map((l) => l.channel);
  for (const id of ["kick", "bass", "drums"]) expect(tracks).toContain(id);
  for (const lane of song.lanes) for (const b of lane.blocks) {
    const p = song.patterns.find((x) => x.id === b.pattern)!;
    expect(p.kind === "midi" && Object.keys(p.notes).filter((k) => (p.notes[k]?.length ?? 0) > 0)).toHaveLength(1);
  }
  expect(song.patterns.some((p) => p.id === "roll")).toBe(false);
  const played = (s: typeof song) => unroll(s).timeline.tracks.flatMap((t) => t.notes.map((n) => `${t.id}|${n.pitch}|${n.time}|${n.duration}|${n.velocity}`)).sort();
  expect(played(song)).toEqual(played(base));
});
