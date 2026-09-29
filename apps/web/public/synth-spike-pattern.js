// Spike pattern, shared by the page (look-ahead scheduler, offline) and the render-ahead workers.
export const BPM = 145;

/** Events in [fromBeat, toBeat): kick on the beat, rolling bass on the three 16ths after it. */
export function pattern(fromBeat, toBeat) {
  const ev = [];
  for (let s = Math.ceil(fromBeat * 4); s < toBeat * 4; s++) {
    const beat = s / 4;
    if (s % 4 === 0) ev.push({ to: "kick", beat, bytes: [0x90, 36, 110] }, { to: "kick", beat: beat + 0.2, bytes: [0x80, 36, 0] });
    else {
      const n = [33, 33, 45][(s % 4) - 1];
      ev.push({ to: "bass", beat, bytes: [0x90, n, 100] }, { to: "bass", beat: beat + 0.15, bytes: [0x80, n, 0] });
    }
  }
  return ev;
}
