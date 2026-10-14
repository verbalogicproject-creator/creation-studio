// The GPU service contract: tasks route to their model, helper events parse, and the idle broker refuses work.
import { describe, expect, it } from "vitest";
import { GpuTask, HelperEvent, HelperRequest, idleBroker, modelFor } from "../src/index.ts";

describe("gpu protocol", () => {
  it("routes each task to its model", () => {
    const t = (x: unknown) => modelFor(GpuTask.parse(x));
    expect(t({ task: "text2music", caption: "psy", seconds: 30, seed: 7 })).toBe("ace-turbo");
    expect(t({ task: "text2music", model: "ace-base", caption: "psy", seconds: 30, seed: 7 })).toBe("ace-base"); // an Oracle row may ask for base (2026-10-14)
    expect(t({ task: "cover", model: "ace-base", src: "a.wav", caption: "psy", seed: 7 })).toBe("ace-base");
    expect(t({ task: "repaint", src: "a.wav", start: 24, end: 32, caption: "breakdown", seed: 1 })).toBe("ace-turbo");
    expect(t({ task: "continue", src: "a.wav", caption: "next", seconds: 16, seed: 1 })).toBe("ace-base");
    expect(t({ task: "speech", lines: "Close your eyes.", voice: "whisper", seconds: 12, seed: 3 })).toBe("minimax");
    expect(t({ task: "stems", src: "a.wav" })).toBe("demucs");
  });

  it("refuses tasks out of range", () => {
    expect(GpuTask.safeParse({ task: "text2music", caption: "x", seconds: 0, seed: 1 }).success).toBe(false);
    expect(GpuTask.safeParse({ task: "text2music", caption: "x", seconds: 30, seed: -1 }).success).toBe(false);
    expect(GpuTask.safeParse({ task: "stems", src: "" }).success).toBe(false);
  });

  it("parses requests and events, one JSON object per line", () => {
    expect(HelperRequest.parse({ op: "run", id: "j1", task: { task: "stems", src: "a.wav" }, outDir: "/tmp/x" }).op).toBe("run");
    const done = HelperEvent.parse({ event: "done", id: "j1", files: [{ path: "/tmp/x/drums.wav", role: "drums", seconds: 31, sampleRate: 44100 }], meta: { gpuSeconds: 21.4 } });
    expect(done.event === "done" && done.files[0]!.role).toBe("drums");
    expect(HelperEvent.safeParse({ event: "done", id: "j1", files: [], meta: { gpuSeconds: 1 } }).success).toBe(false);
  });

  it("has an idle broker that fails every job with a plain reason", () => {
    const job = idleBroker().submit({ task: "stems", src: "a.wav" });
    expect(job).toMatchObject({ status: "failed", model: "demucs" });
    expect(job.error).toMatch(/isn't built yet/);
  });
});
