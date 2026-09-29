import { describe, expect, it } from "vitest";
import { formatBpm, formatClock, formatMs, formatPosition } from "./format.ts";
import { probeBridge, bridgeStore } from "./bridge-client.ts";
import { checkSupport, explainAudioError, type SupportEnv } from "./support.ts";

const CAPABLE: SupportEnv = {
  crossOriginIsolated: true,
  SharedArrayBuffer: class {},
  AudioContext: class {},
  AudioWorkletNode: class {},
  WebAssembly: {},
  Worker: class {},
  Atomics: { waitAsync: () => undefined },
};

describe("what the browser must have", () => {
  it("is happy when everything is there", () => {
    expect(checkSupport(CAPABLE)).toEqual([]);
  });

  it("says the page is not isolated, and how to fix it", () => {
    const missing = checkSupport({ ...CAPABLE, crossOriginIsolated: false });
    expect(missing.map((m) => m.id)).toEqual(["isolation"]);
    expect(missing[0]!.fix).toMatch(/studio server/i);
    expect(missing[0]!.fix).toMatch(/reload/i);
    expect(checkSupport({ ...CAPABLE, crossOriginIsolated: undefined }).map((m) => m.id)).toEqual(["isolation"]);
  });

  it("names each missing piece", () => {
    const none = checkSupport({});
    expect(none.map((m) => m.id)).toEqual(["isolation", "sharedarraybuffer", "audioworklet", "wasm", "worker", "atomics"]);
    for (const m of none) {
      expect(m.what.length).toBeGreaterThan(10);
      expect(m.fix.length).toBeGreaterThan(10);
    }
    expect(checkSupport({ ...CAPABLE, AudioWorkletNode: undefined }).map((m) => m.id)).toEqual(["audioworklet"]);
    expect(checkSupport({ ...CAPABLE, SharedArrayBuffer: undefined }).map((m) => m.id)).toEqual(["sharedarraybuffer"]);
    expect(checkSupport({ ...CAPABLE, Atomics: {} }).map((m) => m.id)).toEqual(["atomics"]);
  });
});

describe("why the engine didn't start", () => {
  it("explains isolation, a blocked autoplay, a timeout, a missing module and files that didn't load", () => {
    expect(explainAudioError(new Error("The synth engine needs cross-origin isolation (COOP/COEP headers).")).title).toMatch(/isolated/i);
    expect(explainAudioError(Object.assign(new Error("play() failed"), { name: "NotAllowedError" })).title).toMatch(/kept the sound off/i);
    expect(explainAudioError(new Error("Timed out: starting the sound engine took longer than 20 s.")).title).toMatch(/too long/i);
    expect(explainAudioError(new Error("Module zita isn't installed.")).title).toMatch(/module/i);
    expect(explainAudioError(new TypeError("Failed to fetch")).title).toMatch(/files did not load/i);
    expect(explainAudioError(new Error("Unable to load a worklet's module.")).fix.length).toBeGreaterThan(20);
  });

  it("always gives a title, a fix and the original message", () => {
    for (const e of [new Error("boom"), "a string", 42, undefined]) {
      const issue = explainAudioError(e);
      expect(issue.title.length).toBeGreaterThan(5);
      expect(issue.fix.length).toBeGreaterThan(10);
      expect(typeof issue.detail).toBe("string");
    }
    expect(explainAudioError(new Error("boom")).detail).toBe("boom");
  });
});

describe("transport text", () => {
  it("bar:beat:hundredths, one-based like a DAW", () => {
    expect(formatPosition(0)).toBe("001:1:00");
    expect(formatPosition(1)).toBe("001:2:00");
    expect(formatPosition(3.5)).toBe("001:4:50");
    expect(formatPosition(4)).toBe("002:1:00");
    expect(formatPosition(4 * 11 + 2.04)).toBe("012:3:04");
    expect(formatPosition(63.999)).toBe("016:4:99");
    expect(formatPosition(64)).toBe("017:1:00");
  });

  it("follows the meter, and survives a negative or missing position", () => {
    expect(formatPosition(3, 3)).toBe("002:1:00");
    expect(formatPosition(7, 7)).toBe("002:1:00");
    expect(formatPosition(-0.02)).toBe("001:1:00");
    expect(formatPosition(Number.NaN)).toBe("001:1:00");
    expect(formatPosition(5, 0)).toBe("002:2:00");
  });

  it("tempo, clock and milliseconds", () => {
    expect(formatBpm(145)).toBe("145.0");
    expect(formatBpm(Number.NaN)).toBe("—");
    expect(formatClock(new Date(2026, 8, 29, 14, 3, 9).getTime())).toBe("14:03:09");
    expect(formatMs(212.4)).toBe("212 ms");
    expect(formatMs(undefined)).toBe("—");
  });
});

describe("probeBridge", () => {
  it("reads 200 {enabled:false} as off, 200 {enabled:true} as on, and an old 404 as off", async () => {
    const answer = (ok: boolean, body: unknown) => async () => ({ ok, json: async () => body });
    expect(await probeBridge(answer(true, { enabled: false }))).toBe(false);
    expect(bridgeStore.getState().available).toBe("no");
    expect(await probeBridge(answer(true, { enabled: true, connected: false }))).toBe(true);
    expect(bridgeStore.getState().available).toBe("yes");
    expect(await probeBridge(answer(false, { enabled: false }))).toBe(false);
  });
});
