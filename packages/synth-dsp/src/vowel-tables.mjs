// Csound manual Formant Values, bass and tenor A/E/I/O/U; numeric data.
// https://csound.com/manual/misc/formants/ (no third-party DSP code).
const row = (f1, f2, f3, l2, l3, b1, b2, b3) => ({ f1, f2, f3, level: [0, l2, l3], bw: [b1, b2, b3] });

export const VOWEL_TABLES = {
  bass: {
    a: row(600, 1040, 2250, -7, -9, 60, 70, 110),
    e: row(400, 1620, 2400, -12, -9, 40, 80, 100),
    i: row(250, 1750, 2600, -30, -16, 60, 90, 100),
    o: row(400, 750, 2400, -11, -21, 40, 80, 100),
    u: row(350, 600, 2400, -20, -32, 40, 80, 100),
  },
  tenor: {
    a: row(650, 1080, 2650, -6, -7, 80, 90, 120),
    e: row(400, 1700, 2600, -14, -12, 70, 80, 100),
    i: row(290, 1870, 2800, -15, -18, 40, 90, 100),
    o: row(400, 800, 2600, -10, -12, 70, 80, 100),
    u: row(350, 600, 2700, -20, -17, 40, 60, 100),
  },
};

export const VOWEL_LETTERS = ["a", "e", "i", "o", "u"];
