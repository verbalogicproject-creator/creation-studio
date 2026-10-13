import { describe, expect, it } from "vitest";
import { chipText, pollInterval, type GpuStatusView } from "./gpuApi.ts";

const status = (p: Partial<GpuStatusView> = {}): GpuStatusView => ({ loaded: null, paused: false, foreign: [], queue: [], leases: [], ...p });

describe("the GPU chip", () => {
  it("words the status", () => {
    expect(chipText(undefined)).toBe("GPU unavailable");
    expect(chipText(status())).toBe("GPU idle");
    expect(chipText(status({ loaded: "demucs", paused: true, queue: [{ id: "a", model: "demucs", priority: "interactive", status: "queued" }] }))).toBe("GPU Demucs · paused · 1 queued");
  });
  it("polls every 2 s with the panel open, every 10 s otherwise, never hidden", () => {
    expect(pollInterval(true, false)).toBe(2000);
    expect(pollInterval(false, false)).toBe(10000);
    expect(pollInterval(true, true)).toBeUndefined();
  });
});
