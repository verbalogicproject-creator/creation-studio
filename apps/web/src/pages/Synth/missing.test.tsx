/// <reference types="node" />
// Samples the engine could not load: its own report replaces the page's probe while the audio runs; the Drum Kit's pad and the Sample Synth's sample block say so.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { engineMissing, retrySamplesVia } from "./audio.ts";
import { padStatus, kitPad } from "./drumkit.ts";
import { SampleLost } from "./parts/SampleBlock.tsx";
import { markMissing, pickMissing, useSamples } from "./samples.ts";

describe("which samples are missing", () => {
  it("is the engine's report while the audio runs, and the page's own probe before", () => {
    expect(pickMissing(true, ["a"], ["b"])).toEqual(["a"]);
    expect(pickMissing(false, ["a"], ["b"])).toEqual(["b"]);
    expect(pickMissing(true, [], ["b"])).toEqual([]); // the engine has them all: the page's old failed probe is not believed
    expect(pickMissing(false, [], [])).toEqual([]);
  });
  it("has no engine report while the audio is off", () => {
    expect(engineMissing()).toEqual([]);
  });
  it("the page's probe still marks an id, for before the audio starts", () => {
    markMissing("kit:psy-starter/gone");
    expect(useSamples.getState().missing).toContain("kit:psy-starter/gone");
    expect(pickMissing(false, [], useSamples.getState().missing)).toContain("kit:psy-starter/gone");
  });
  it("a Drum Kit pad whose sample is in the list reads missing, and not when the list is empty", () => {
    const pad = kitPad(0);
    expect(padStatus(pad, [pad.asset.id], false)).toBe("missing");
    expect(padStatus(pad, [], false)).toBe("ready");
  });
});

describe("Retry asks the engine again without restarting it", () => {
  it("calls transport.retrySamples with the ids (or none, for all) and resolves with what is still missing", async () => {
    const calls: (string[] | undefined)[] = [];
    const t = { retrySamples: async (ids?: string[]) => (calls.push(ids), ids === undefined ? ["b"] : []) };
    expect(await retrySamplesVia(t)).toEqual(["b"]);
    expect(await retrySamplesVia(t, ["a"])).toEqual([]);
    expect(calls).toEqual([undefined, ["a"]]);
  });
  it("a refusal, or no engine, leaves the ids missing instead of throwing", async () => {
    expect(await retrySamplesVia({ retrySamples: async () => Promise.reject(new Error("no")) }, ["a"])).toEqual(["a"]);
    expect(await retrySamplesVia(undefined, ["a"])).toEqual(["a"]);
  });
  it("the Drum Kit's panel says so and offers Retry when a pad's sample is gone", () => {
    expect(readFileSync(new URL("./parts/DrumKitPanel.tsx", import.meta.url), "utf8")).toMatch(/data-ctl="drums.lost"[^]*data-ctl="drums.retry"|ctl="drums.retry"/);
  });
  it("does not dispose the audio (no engine restart in the retry path)", () => {
    const src = readFileSync(new URL("./audio.ts", import.meta.url), "utf8");
    const body = src.slice(src.indexOf("export async function retryMissingSamples"), src.indexOf("export function sampleMeter"));
    expect(body).not.toContain("disposeAudio");
  });
});

describe("the Sample Synth's sample block", () => {
  it("says in plain words that the sample could not be loaded, with a Retry key", () => {
    const m = renderToStaticMarkup(<SampleLost channelId="keys" onRetry={() => undefined} />);
    expect(m).toContain('role="alert"');
    expect(m).toContain("This sample could not be loaded, so the track is silent.");
    expect(m).toMatch(/data-ctl="panel.keys.sample.retry"[^>]*aria-label="Ask for the sample again \(playing carries on\)"/);
    expect(m).toContain('data-ctl="panel.keys.sample.lost"');
  });
});
