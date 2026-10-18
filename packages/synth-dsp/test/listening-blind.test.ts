import { describe, expect, it } from "vitest";
import { matchGains, shuffled, MATCH_TOLERANCE_LU, TRUE_PEAK_CEILING_DB } from "../scripts/listening-blind.ts";

describe("listening-blind matcher", () => {
  it("brings renders of different level within the tolerance, never boosting", () => {
    const items = [{ lufs: -9.3, truePeakDb: -2 }, { lufs: -14.8, truePeakDb: -6 }, { lufs: -11.1, truePeakDb: -3.4 }];
    const { gains } = matchGains(items);
    const after = items.map((m, i) => m.lufs + gains[i]!);
    expect(Math.max(...after) - Math.min(...after)).toBeLessThanOrEqual(MATCH_TOLERANCE_LU);
    for (const g of gains) expect(g).toBeLessThanOrEqual(0);
  });

  it("goes below the quietest when its own peak would pass the ceiling", () => {
    const items = [{ lufs: -20, truePeakDb: 1.5 }, { lufs: -8, truePeakDb: -3 }];
    const { gains } = matchGains(items);
    items.forEach((m, i) => expect(m.truePeakDb + gains[i]!).toBeLessThanOrEqual(TRUE_PEAK_CEILING_DB + 1e-9));
    const after = items.map((m, i) => m.lufs + gains[i]!);
    expect(Math.abs(after[0]! - after[1]!)).toBeLessThanOrEqual(MATCH_TOLERANCE_LU);
  });

  it("refuses an unmeasurable render and shuffles without losing any", () => {
    expect(() => matchGains([{ lufs: -Infinity, truePeakDb: -3 }])).toThrow();
    const xs = [1, 2, 3, 4, 5, 6];
    expect([...shuffled(xs)].sort()).toEqual(xs);
  });
});
