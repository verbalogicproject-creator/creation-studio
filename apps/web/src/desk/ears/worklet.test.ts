import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());
it("runs the real processor on generated PCM, emits readings, resets and transfers a bounded excerpt, and keeps output silent", async () => {
  const messages: { data: any; transfer?: unknown[] }[] = [];
  let Processor!: new () => { port: { onmessage: (event: unknown) => void }; process: (input: Float32Array[][], output: Float32Array[][]) => boolean };
  vi.stubGlobal("sampleRate", 48000);
  vi.stubGlobal("AudioWorkletProcessor", class { port = { onmessage: undefined, postMessage: (data: unknown, transfer?: unknown[]) => messages.push({ data, transfer }) }; });
  vi.stubGlobal("registerProcessor", (name: string, implementation: typeof Processor) => { expect(name).toBe("al3-ears"); Processor = implementation; });
  await import("./worklet.ts");
  const processor = new Processor(), output = new Float32Array(128).fill(1);
  expect(messages[0].data).toEqual({ type: "ready" });
  for (let b = 0; b < 190; b++) {
    const tone = Float32Array.from({ length: 128 }, (_, i) => 0.1 * Math.sin(2 * Math.PI * 440 * (b * 128 + i) / 48000));
    expect(processor.process([[tone]], [[output]])).toBe(true);
  }
  expect(output.every((v) => v === 0)).toBe(true);
  const readings = messages.filter((m) => m.data.type === "readings");
  expect(readings.length).toBeGreaterThan(5); expect(readings.at(-1)!.data.readings.pitch.note).toBe("A4");
  processor.port.onmessage({ data: { type: "reset" } });
  for (let b = 0; b < 20; b++) processor.process([[new Float32Array(128)]], [[output]]);
  expect(messages.filter((m) => m.data.type === "readings").at(-1)!.data.readings.loudness.integratedLufs).toBeNull();
  processor.port.onmessage({ data: { type: "excerpt", id: 7 } });
  const excerpt = messages.at(-1)!;
  expect(excerpt.data.id).toBe(7); expect(excerpt.data.pcm.length).toBe(210 * 128);
  expect(excerpt.transfer).toEqual([excerpt.data.pcm.buffer]);
  processor.port.onmessage({ data: { type: "stop" } });
  expect(processor.process([[new Float32Array(128)]], [[output]])).toBe(false);
});
