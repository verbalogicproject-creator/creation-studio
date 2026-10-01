// Note repeat (task A13): the grid arithmetic shared by the audio thread (live.ts re-triggers a held note on it) and the recorder (record.ts
// writes the repeats as notes), so the two agree on where every repeat lands. Beats are PLAYBACK beats (they keep counting through a loop),
// and the grid is the song's own: multiples of the step from beat 0, so repeats land on the 1/16 lines of the song, not relative to the press.

/** Repeat rates as ticks of a 960-per-beat grid: straight and triplet 1/8, 1/16 and 1/32. */
export const REPEAT_TICKS = { "1/8": 480, "1/8t": 320, "1/16": 240, "1/16t": 160, "1/32": 120, "1/32t": 80 } as const;
export type RepeatRate = keyof typeof REPEAT_TICKS;
/** A repeated note sounds for this share of its step (the rest is the gap before the next one). */
export const REPEAT_GATE = 0.5;

/** The grid beats g with `from <= g < to` for a step of `ticks` (960 per beat). Empty when ticks is 0. */
export function repeatGrid(from: number, to: number, ticks: number): number[] {
  if (!(ticks > 0) || !(to > from)) return [];
  const step = ticks / 960, out: number[] = [];
  for (let k = Math.ceil(from / step - 1e-9); k * step < to - 1e-9; k++) out.push(Math.round(k * ticks) / 960);
  return out;
}

/** The ticks of a rate name or of "off" (0); undefined for anything else. */
export function repeatTicks(rate: RepeatRate | "off"): number | undefined {
  return rate === "off" ? 0 : REPEAT_TICKS[rate];
}
