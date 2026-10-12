import { freezeStatus } from "../freeze.ts";
// The live program (task A3d): the song reduced to the ONE channel being played, for the small engine that runs on the
// audio thread beside the render-ahead ring (host/live.ts). Hand-played notes sound from it at once; the song's own notes
// still come from the render Worker.
//
// What the live path keeps and drops (the decision):
//   kept     the channel's instrument, its inserts and its strip (fader, pan), and the cables whose targets are on this channel
//            (a velocity or accent cable on the instrument, a modulator, a note-clock shape: they run per played note).
//   dropped  sends and the buses they feed (a shared reverb or delay lives in the Worker, behind the render-ahead buffer, so a
//            played note is DRY while you play it; the same note comes back wet from the Worker the next time the playhead
//            passes it), the duck and the sidechain (their sources play in the Worker), the master's inserts (the limiter
//            guards the Worker's mix; a played note is not limited), mute and solo (the point of arming is hearing the track).
//   master   the strip goes straight to the master's fader level (`master.volDb`), like the Worker's mix.
import type { Song } from "../schema/song.ts";

/** True when the cable's target belongs to channel `id` (its instrument, an insert, its strip's fader or pan). */
const ownTarget = (c: Song["connections"][number], id: string) => {
  const t = c.target;
  // A cable into a control or a macro stays too (A16): the control's own cables to this channel's parameters are evaluated by the live engine as in the Worker. Rows
  // to the nodes of channels that are not here compile to nothing.
  return (t.kind === "instrument" && t.channel === id) || (t.kind === "insert" && t.owner === id) || (t.kind === "strip" && t.owner === id && t.param !== "sendLevel") || t.kind === "control" || t.kind === "macro";
};

/** The one-channel song for channel `id`, or undefined when it is not an instrument channel with an instrument. */
export function liveSong(song: Song, id: string): Song | undefined {
  if (freezeStatus(song, id) === "frozen") return undefined;
  const c = song.channels.find((x) => x.id === id);
  if (!c || c.kind !== "instrument" || !c.instrument?.nodes.length) return undefined;
  const { duckFrom: _d, sidechainFrom: _s, output: _o, ...rest } = c;
  void _d; void _s; void _o;
  return {
    ...song,
    channels: [{ ...rest, sends: [], mute: false, solo: false }],
    buses: [], patterns: [], lanes: [], sections: [], macros: [], surface: song.surface,
    loop: { ...song.loop, enabled: false },
    master: { inserts: { nodes: [], edges: [], macros: [] }, volDb: song.master.volDb, pan: 0, mute: false },
    connections: song.connections.filter((x) => ownTarget(x, id)),
  };
}
