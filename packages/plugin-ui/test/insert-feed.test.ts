import { describe, expect, it, vi } from "vitest";
import { openAnalysisFeeds } from "../src/kit/feed.ts";
import type { ParamBridge, AnalysisFeed } from "../src/bridge.ts";

const feed = (): AnalysisFeed => ({ read: () => new Float32Array([1]), stop: vi.fn() });
const bridge = (analysis?: ParamBridge["analysis"]) => ({ analysis } as ParamBridge);

describe("face analysis leases", () => {
  it("falls back to the legacy/master feed when the bridge has no taps", () => {
    const master = feed(), watch = vi.fn(() => master);
    const pair = openAnalysisFeeds(bridge({ watch }), true)!;
    expect(pair.pre).toBeUndefined();
    expect(pair.post).toBe(master);
    expect(watch).toHaveBeenCalledOnce();
    pair.stop(); expect(master.stop).toHaveBeenCalledOnce();
    expect(openAnalysisFeeds(bridge(), true)).toBeUndefined();
  });
  it("releases a partial pair before fallback and closes both successful taps", () => {
    const pre = feed(), post = feed(), master = feed();
    const watch = vi.fn(() => master), tap = vi.fn((side: string) => side === "pre" ? pre : undefined);
    const fallback = openAnalysisFeeds(bridge({ watch, tap }), true)!;
    expect(pre.stop).toHaveBeenCalledOnce();
    expect(fallback.post).toBe(master);
    fallback.stop();
    const pair = openAnalysisFeeds(bridge({ watch, tap: (side) => side === "pre" ? pre : post }), true)!;
    expect(pair.pre).toBe(pre); expect(pair.post).toBe(post);
    pair.stop();
    expect(pre.stop).toHaveBeenCalledTimes(2); expect(post.stop).toHaveBeenCalledOnce();
    expect(watch).toHaveBeenCalledOnce();
  });
});
