// The template song: the first-run song, and the fallback the Synth tab shows when the server
// cannot be reached. The psy template from /synth-spike-transport.html: a kick, a rolling bass
// ducked by the kick, the Lite effects (see fx.ts), 145 BPM, a 16-bar loop.
import { applyCommands, Song, psyPattern, type Command } from "@creation-studio/synth";
import { drumsChannel, psyDrumNotes } from "./drumkit.ts";
import { withLiteEffects } from "./fx.ts";

export const inst = (type: string, params: Record<string, number> = {}, data: Record<string, unknown> = {}) => ({ nodes: [{ id: "inst", module: { id: type, version: "0.1.0" }, state: { params, data } }] });

/**
 * The template bass: the factory Sound "Rolling (link)" (the audition set: LABS §26, the B16 parity audit), tempo-locked (one 1/16 step long: attack 1 ms, a 25 ms
 * hold, then decay and release as shares of the rest) with the filter following the amp envelope. A test holds this equal to `public/sounds/psybass/bass-rolling-link.json`.
 * New songs only: songs made before this keep what they have (an older song's panel may show sync off).
 */
/**
 * The starter song's faders (with DRUMS_DB in drumkit.ts): chosen so the song peaks about 2 dB under the master limiter's ceiling BEFORE the limiter (apps/web/scripts/headroom.ts),
 * which then only catches accidents. Kick, bass and drums keep their balance; the whole song is 3 dB lower than it was. New songs only.
 */
export const KICK_DB = -3;
export const BASS_DB = -6;

export const PSY_BASS_PARAMS: Record<string, number> = { sync: 1, attack: 0.001, hold: 0.025, reso: 0.4, sync_decay: 0.5, sync_release: 0.25, sustain: 0.35, cutoff: 250, env_amount: 2200, env_link: 1 };

export function psyTemplate(now: () => string = () => new Date().toISOString()): Song {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  const stamp = now();
  const base = Song.parse({
    schemaVersion: 1,
    id: "sketch",
    title: "Psy Roll",
    created: stamp,
    updated: stamp,
    tempo: [{ beat: 0, bpm: 145 }],
    channels: [
      { id: "kick", name: "Kick", kind: "instrument", instrument: inst("kick", { decay: 0.12 }), volDb: KICK_DB },
      { id: "bass", name: "Bass", kind: "instrument", instrument: inst("psybass", PSY_BASS_PARAMS), volDb: BASS_DB, duckFrom: { channel: "kick", depthDb: 3 } },
      drumsChannel(),
    ],
    patterns: [{ id: "roll", kind: "midi", name: "Roll", lengthBeats: 4, notes: { kick: p.kick, bass: p.bass, drums: psyDrumNotes(4) } }],
    lanes: [{ id: "L1", blocks: [{ id: "b1", pattern: "roll", start: 0, length: 64 }] }],
    loop: { enabled: true, start: 0, end: 64 },
  });
  // Drums (the starter kit and a groove), reverb and delay returns, an EQ on every channel, a compressor on the bass, a limiter on the master.
  return withLiteEffects(base);
}

/**
 * The Psy template as a person's new song: the one multi-track "Roll" clip split by track, so Kick, Bass and Drums each sit on
 * their own named lane with their own clip, and the playlist shows what plays (the user, 2026-10-16). The sound is the same.
 * `psyTemplate()` stays the multi-track fixture the tests build on.
 */
export function psySong(now: () => string = () => new Date().toISOString()): Song {
  const base = psyTemplate(now);
  const split = applyCommands(base, [{ op: "split_pattern_by_channel", lane: "L1", block: "b1", idPrefix: "psy" }]).song;
  const used = new Set(split.lanes.flatMap((l) => l.blocks.map((b) => b.pattern)));
  return { ...split, revision: base.revision, patterns: split.patterns.filter((p) => used.has(p.id)), lanes: split.lanes.filter((l) => l.blocks.length > 0) };
}

/**
 * The commands that turn an EMPTY server song into the template (first run, when the server has
 * no song to open). The server's own psy template has no instruments in it, so the page builds
 * this one with plain commands: one envelope, one revision.
 */
export function templateCommands(song: Song = psyTemplate()): Command[] {
  return [
    { op: "set", field: "tempo", value: song.tempo },
    { op: "set", field: "loop", value: song.loop },
    { op: "set", field: "master", value: song.master },
    ...song.buses.map((item): Command => ({ op: "add", coll: "buses", item })),
    ...song.channels.map((item): Command => ({ op: "add", coll: "channels", item })),
    ...song.patterns.map((item): Command => ({ op: "add", coll: "patterns", item })),
    ...song.lanes.map((item): Command => ({ op: "add", coll: "lanes", item })),
  ];
}
