import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ahdsrLevel, attackFrom, decayStart, duckPoints, encodeWav, eventsInWindow, fork, formatValue, fromTrack, gainAt,
  hashSeed, logDecayCurve, midiToHz, noteName, psyPattern, rng, silentAfter, subdivisionLabel, swingDelay, toInt,
  toMidi, toTrack, type Ahdsr, type Timeline,
} from "@creation-studio/synth";

describe("notes", () => {
  it("converts names and numbers", () => {
    expect(toMidi("C4")).toBe(60);
    expect(toMidi("G1")).toBe(31);
    expect(toMidi("Bb2")).toBe(46);
    expect(toMidi("C#-1")).toBe(1);
    expect(noteName(61)).toBe("C#4");
    expect(midiToHz(69)).toBe(440);
    expect(() => toMidi("H2")).toThrow();
  });
});

describe("ahdsr", () => {
  const env: Ahdsr = { attack: 0.01, hold: 0.05, decay: 0.2, decayCurve: "exponential", sustain: 0.3, release: 0.1 };
  it("keeps SAG's stage arithmetic", () => {
    expect(silentAfter(env)).toBeCloseTo(0.26);
    expect(decayStart(0.01, 0.05)).toBeCloseTo(0.06);
    expect(attackFrom(0, 0.01)).toBe(0.01);
    expect(attackFrom(0.5, 0.01)).toBeCloseTo(0.005);
    const log = logDecayCurve(1, 0.3);
    expect(log[0]).toBe(1);
    expect(log.at(-1)).toBeCloseTo(0.3);
    expect(log.every((v, i) => i === 0 || v <= log[i - 1]!)).toBe(true);
  });
  it("evaluates every stage", () => {
    expect(ahdsrLevel(env, 0)).toBe(0);
    expect(ahdsrLevel(env, 0.005)).toBeCloseTo(0.5);
    expect(ahdsrLevel(env, 0.03)).toBe(1); // hold
    expect(ahdsrLevel(env, 0.06 + 0.2)).toBeCloseTo(0.3); // end of decay
    expect(ahdsrLevel(env, 1)).toBeCloseTo(0.3); // sustain
    expect(ahdsrLevel(env, 1.05, 1)).toBeLessThan(0.3); // releasing
    expect(ahdsrLevel(env, 1.2, 1)).toBe(0);
    for (const decayCurve of ["linear", "exponential", "logarithmic"] as const) {
      const e = { ...env, decayCurve };
      expect(ahdsrLevel(e, 0.06)).toBeCloseTo(1);
      expect(ahdsrLevel(e, 0.2599)).toBeCloseTo(0.3, 1);
    }
  });
  it("releases from the current level when released mid-attack", () => {
    const released = ahdsrLevel(env, 0.005 + 0.05, 0.005);
    expect(released).toBeGreaterThan(0);
    expect(released).toBeLessThan(0.5);
  });
});

describe("duck", () => {
  const cfg = { depthDb: 3, attackMs: 1, releaseMs: 60 };
  it("dips and recovers per kick", () => {
    const pts = duckPoints([0, 1], cfg);
    expect(pts.map((p) => p.kind)).toEqual(["set", "ramp", "ramp", "set", "ramp", "ramp"]);
    expect(gainAt(pts, 0.001)).toBeCloseTo(10 ** (-3 / 20));
    expect(gainAt(pts, 0.5)).toBe(1);
  });
  it("never steps or dips below the floor when hits overlap", () => {
    const hits = [0, 0.03, 0.035, 0.1];
    const pts = duckPoints(hits, cfg);
    const floor = 10 ** (-3 / 20);
    for (let t = 0; t < 0.2; t += 0.0005) expect(gainAt(pts, t)).toBeGreaterThanOrEqual(floor - 1e-9);
    // continuity: the value just before a hit equals its anchor
    for (const h of hits.slice(1)) expect(gainAt(pts, h - 1e-9)).toBeCloseTo(gainAt(pts, h), 6);
  });
});

describe("psy patterns", () => {
  it("rolls twelve notes a bar, the first of each beat softer", () => {
    const p = psyPattern({ idPrefix: "t", bars: 2 });
    expect(p.length).toBe(8);
    expect(p.kick).toHaveLength(8);
    expect(p.bass).toHaveLength(24);
    expect(p.bass[0]).toEqual({ id: "t-b-0-1", start: 0.25, duration: 0.15, pitch: 31, velocity: 0.7 });
    expect(p.bass[1]!.velocity).toBe(1);
  });
  it("gallops with an empty 16th after the kick", () => {
    const p = psyPattern({ idPrefix: "g", style: "gallop", root: "F1" });
    expect(p.bass.map((n) => n.start)).toEqual([0.5, 0.75, 1.5, 1.75, 2.5, 2.75, 3.5, 3.75]);
    expect(p.bass[0]!.pitch).toBe(29);
  });
  it("nudges the first note late but keeps its end", () => {
    const p = psyPattern({ idPrefix: "n", firstNudge: 0.024 });
    const n = p.bass[0]!;
    expect(n.start).toBeCloseTo(0.274);
    expect(n.start + n.duration).toBeCloseTo(0.25 + 0.15);
    expect(psyPattern({ idPrefix: "n", firstNudge: 1 }).bass[0]!.duration).toBeGreaterThan(0);
  });
});

describe("schedule", () => {
  const p = psyPattern({ idPrefix: "p", bars: 1 });
  const timeline: Timeline = {
    tracks: [{ id: "kick", notes: p.kick.map((n) => ({ ...n, time: n.start })), drum: true }, { id: "bass", notes: p.bass.map((n) => ({ ...n, time: n.start })) }],
    loop: { enabled: true, start: 0, end: 4 },
    swing: 0,
    swingSubdivision: "16n",
  };
  const key = (e: { offset: number; kind: string; noteId: string }) => `${e.offset.toFixed(6)} ${e.kind} ${e.noteId}`;

  it("gives the same events whatever the window size (windows tile)", () => {
    // Like the render Worker: window k is [k·w, (k+1)·w) in playback time, so neighbours share
    // their end points exactly.
    const whole = eventsInWindow(timeline, 0, 12).map(key);
    for (const w of [0.001, 0.07, 0.25, 1 / 3, 1, 5]) {
      const parts: string[] = [];
      for (let k = 0; k * w < 12 - 1e-9; k++) {
        const at = k * w, len = Math.min((k + 1) * w, 12) - at;
        for (const e of eventsInWindow(timeline, at, len)) parts.push(key({ ...e, offset: e.offset + at }));
      }
      expect(parts).toEqual(whole);
    }
  });
  it("wraps the loop and orders off before on", () => {
    const ev = eventsInWindow(timeline, 3.5, 1); // crosses the loop end at 4
    expect(ev.some((e) => e.noteId === "p-k-0" && e.kind === "on" && Math.abs(e.offset - 0.5) < 1e-9)).toBe(true);
    const at = eventsInWindow({ ...timeline, tracks: [{ id: "x", notes: [
      { id: "a", time: 0, duration: 0.25, pitch: 31, velocity: 1 },
      { id: "b", time: 0.25, duration: 0.25, pitch: 31, velocity: 1 },
    ] }] }, 0, 1).filter((e) => Math.abs(e.offset - 0.25) < 1e-9);
    expect(at.map((e) => `${e.kind}:${e.noteId}`)).toEqual(["off:a", "on:b"]);
  });
  it("clips a note at the loop end so it cannot stick", () => {
    const tl: Timeline = { ...timeline, tracks: [{ id: "x", notes: [{ id: "long", time: 3.5, duration: 2, pitch: 40, velocity: 1 }] }] };
    const ev = eventsInWindow(tl, 3, 1);
    expect(ev.map((e) => e.kind)).toEqual(["on", "off"]);
    expect(ev[1]!.offset).toBeCloseTo(1);
    // and again on every later cycle
    expect(eventsInWindow(tl, 3 + 4 * 5, 1).map((e) => e.kind)).toEqual(["on", "off"]);
  });
  it("flags muted and non-solo tracks as inaudible but still reports them", () => {
    const ev = eventsInWindow({ ...timeline, tracks: [{ ...timeline.tracks[0]!, muted: true }, { ...timeline.tracks[1]!, solo: true }] }, 0, 1);
    expect(ev.filter((e) => e.trackId === "kick").every((e) => !e.audible)).toBe(true);
    expect(ev.filter((e) => e.trackId === "bass").every((e) => e.audible)).toBe(true);
  });
  it("swings off-beats only", () => {
    expect(swingDelay(0, 1, "16n")).toBe(0);
    expect(swingDelay(0.25, 1, "16n")).toBeCloseTo(0.5 / 3);
    expect(swingDelay(0.5, 1, "16n")).toBeCloseTo(0);
  });
});

describe("scale", () => {
  const cutoff = { min: 20, max: 20000, unit: "Hz" };
  it("puts frequencies on a log track", () => {
    expect(fromTrack(0.5, cutoff)).toBeCloseTo(Math.sqrt(20 * 20000));
    expect(toTrack(632.46, cutoff)).toBeCloseTo(0.5, 3);
    expect(fromTrack(0.4, { min: 0, max: 10, choices: [0, 5, 10] })).toBe(5);
  });
  it("formats by unit", () => {
    expect(formatValue(2800, cutoff)).toBe("2.80 kHz");
    expect(formatValue(0.004, { min: 0, max: 1, unit: "s" })).toBe("0.004 s");
    expect(subdivisionLabel("8n.")).toBe("1/8 dotted");
  });
});

describe("rng", () => {
  it("is deterministic, in range, and forks independently", () => {
    const a = rng(42), b = rng(42);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b()));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    expect(fork(1, "bass")()).not.toBe(fork(1, "kick")());
    expect(fork(1, "bass")()).toBe(fork(1, "bass")());
    expect(hashSeed("x")).toBe(hashSeed("x"));
  });
});

describe("wav", () => {
  const sine = Float32Array.from({ length: 4800 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48000));
  it("clamps and rounds symmetrically", () => {
    expect(toInt(2, 16)).toBe(32767);
    expect(toInt(-2, 16)).toBe(-32768);
    expect(Object.is(toInt(-0, 16), 0)).toBe(true);
    expect(toInt(1, 24)).toBe(8388607);
    expect(toInt(NaN, 24)).toBe(0);
  });
  it.each([
    ["s16", "pcm_s16le", "16"],
    ["s24", "pcm_s24le", "24"],
    ["f32", "pcm_f32le", "32"],
  ] as const)("writes %s that ffprobe reads as %s", (format, codec, bits) => {
    const file = path.join(os.tmpdir(), `synth-${format}-${process.pid}.wav`);
    fs.writeFileSync(file, encodeWav([sine, sine], 48000, { format, dither: format === "f32" ? undefined : rng(1) }));
    const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,sample_rate,channels,bits_per_sample,duration_ts", "-of", "default=nw=1", file], { encoding: "utf8" });
    expect(out).toContain(`codec_name=${codec}`);
    expect(out).toContain("sample_rate=48000");
    expect(out).toContain("channels=2");
    expect(out).toContain(`bits_per_sample=${bits}`);
    expect(out).toContain("duration_ts=4800");
    fs.unlinkSync(file);
  });
  it("dithers by at most one LSB and reproducibly", () => {
    const a = encodeWav([sine], 48000, { dither: rng(7) }), b = encodeWav([sine], 48000, { dither: rng(7) }), plain = encodeWav([sine], 48000);
    expect(a).toEqual(b);
    const va = new DataView(a.buffer), vp = new DataView(plain.buffer);
    let maxDiff = 0;
    for (let i = 44; i < a.length; i += 2) maxDiff = Math.max(maxDiff, Math.abs(va.getInt16(i, true) - vp.getInt16(i, true)));
    expect(maxDiff).toBeLessThanOrEqual(1);
  });
});
