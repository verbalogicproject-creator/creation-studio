import { afterEach, describe, expect, it, vi } from "vitest";
import { attachOutputTap, noteOutput, releaseOutputTap } from "./output.ts";
afterEach(() => { releaseOutputTap(); vi.useRealTimers(); });
function fixture() {
  const reads = vi.fn();
  const context = { createChannelSplitter: () => ({ connect: vi.fn(), disconnect: vi.fn() }), createAnalyser: () => ({ fftSize: 2048, disconnect: vi.fn(), getFloatTimeDomainData: (data: Float32Array) => { reads(); data.fill(0.5); } }) };
  const source = { context, connect: vi.fn(), disconnect: vi.fn() };
  return { reads, source };
}
describe("director output tap", () => {
  it("does no idle reads, samples a bounded 150 ms window and then stops reading", async () => {
    vi.useFakeTimers(); const f = fixture(); attachOutputTap(f.source as unknown as AudioNode);
    await vi.advanceTimersByTimeAsync(1000); expect(f.reads).not.toHaveBeenCalled();
    const report = noteOutput(); await vi.advanceTimersByTimeAsync(150);
    expect(await report).toContain("-6.0 dBFS (150 ms)");
    const count = f.reads.mock.calls.length;
    expect(count).toBe(12); await vi.advanceTimersByTimeAsync(1000); expect(f.reads).toHaveBeenCalledTimes(count);
    releaseOutputTap(); expect(f.source.disconnect).toHaveBeenCalledOnce();
  });
  it("reports an unavailable or replaced output without throwing", async () => {
    releaseOutputTap(); expect(await noteOutput()).toContain("unavailable");
    vi.useFakeTimers(); const f = fixture(); attachOutputTap(f.source as unknown as AudioNode);
    const observation = noteOutput(); releaseOutputTap(); await vi.advanceTimersByTimeAsync(150);
    expect(await observation).toContain("changed during observation");
  });
});
