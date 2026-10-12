// The song's end in one place, so the page, the export and the offline render agree. `lengthBeats` (the end handle) wins when it is set; when it is absent the end follows the
// last block, as it always did.
import type { Song } from "./schema/index.ts";

/** The end of the last block in beats (0 when nothing is placed), muted blocks included: the arrangement as drawn. */
export const lastBlockEnd = (song: Pick<Song, "lanes">): number => Math.max(0, ...song.lanes.flatMap((l) => l.blocks.map((b) => b.start + b.length)));

/** The song's end in beats: `lengthBeats` when set, else the last block's end (0 when nothing is placed). */
export const songEndBeat = (song: Pick<Song, "lanes" | "lengthBeats">): number => song.lengthBeats ?? lastBlockEnd(song);
