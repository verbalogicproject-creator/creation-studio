// The Psy Bass face (IF): it renders on mockBridge, every control is a real parameter, the glass shows the beat, and the
// handles' maths and gestures make one undo step each.
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { moduleSpec } from "@creation-studio/synth";
import { mockBridge } from "../src/index.ts";
import { PsyBassFace } from "../src/instruments/psybass/index.ts";
import { handleParams, handlePlaces, levelAt, moveHandle, sixteenth, stages, cutoffAt, filterNorm, envelopeWords, waveChoiceOf, waveChoiceWrites, type Amp, type Filter } from "../src/instruments/psybass/model.ts";

const spec = moduleSpec("psybass", JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../apps/web/public/wam/psybass/descriptor.json"), "utf8")));
const limits = (p: string) => { const s = spec.params.find((x) => x.name === p)!; return [s.min, s.max] as const; };
const amp = (o: Partial<Amp> = {}): Amp => ({ attack: 0.001, hold: 0.02, decay: 0.12, sustain: 0.35, release: 0.03, sync: false, syncDecay: 0.5, syncRelease: 0.25, ...o });

describe("the Psy Bass face", () => {
  it("renders with no select, no middle dot and no all-caps legends", () => {
    const html = renderToStaticMarkup(<PsyBassFace bridge={mockBridge(spec).bridge} />);
    expect(html).toContain('data-face="psybass"');
    expect(html).not.toContain("<select");
    expect(html).not.toContain("·");
    expect(html.match(/>([A-Z][A-Z ]{2,})</g) ?? []).toEqual([]);
    for (const w of ["Kick (ducks the bass)", "Lock to beat", "Follows amp", "Saw to pulse", "Pulse width", "Filter, 40 Hz to 8 kHz"]) expect(html).toContain(w);
  });
  it("puts every control on a real parameter, and none on the host's or the note's", () => {
    const html = renderToStaticMarkup(<PsyBassFace bridge={mockBridge(spec, { address: "a" }).bridge} />);
    const ports = [...html.matchAll(/data-port="a#([^"]+)"/g)].map((m) => m[1]!);
    expect(ports.length).toBeGreaterThan(10);
    const names = new Set(spec.params.map((p) => p.name));
    for (const p of ports) expect(names.has(p)).toBe(true);
    for (const hidden of ["bpm", "retrig", "gate", "gain", "freq"]) expect(ports).not.toContain(hidden);
  });
  it("draws four handles on the glass, three echoes of the beat, and the tempo chip", () => {
    const html = renderToStaticMarkup(<PsyBassFace bridge={mockBridge(spec).bridge} />);
    expect(html.match(/data-handle="/g)?.length).toBe(4);
    expect(html.match(/pf-beat-echo"/g)?.length).toBe(2);
    expect(html).toContain("Free: times in seconds");
  });
  it("says 'Decay 50 %, release 25 %' and the sixteenth's length when locked to the beat", async () => {
    const m = mockBridge(spec);
    await m.bridge.set("sync", 1);
    await m.bridge.set("sync_decay", 0.5);
    await m.bridge.set("sync_release", 0.25);
    const html = renderToStaticMarkup(<PsyBassFace bridge={m.bridge} />);
    expect(html).toContain("Decay 50 %, release 25 %");
    expect(html).toContain("One sixteenth at 145 BPM is 103 ms");
  });
  it("shows set and applied in the readout when a cable moves the decay", async () => {
    const m = mockBridge(spec);
    m.moveApplied("decay", 0.5);
    const html = renderToStaticMarkup(<PsyBassFace bridge={m.bridge} />);
    expect(html).toContain("pf-applied");
    expect(html).toMatch(/Set Decay 0.12 s/);
    expect(html).toMatch(/applied Decay 0.5 s/);
  });
  it("dims the filter envelope's own knobs while it follows the amp", async () => {
    const m = mockBridge(spec);
    await m.bridge.set("env_link", 1);
    const html = renderToStaticMarkup(<PsyBassFace bridge={m.bridge} />);
    const filterEnv = html.slice(html.indexOf('aria-label="Filter envelope"'), html.indexOf('aria-label="Amp and output"'));
    expect(filterEnv.match(/pf-knob is-S is-disabled/g)?.length).toBe(3);
  });
});

describe("the waveform choice and Voice 2 (0.4.0)", () => {
  it("lights the segment an old song's wave means, and none for a blend", () => {
    expect(waveChoiceOf(0, 0.5, 0)).toBe(0);
    expect(waveChoiceOf(1, 0.5, 0)).toBe(1);
    expect(waveChoiceOf(1, 0.2, 0)).toBe(-1);
    expect(waveChoiceOf(0.5, 0.5, 0)).toBe(-1);
    expect(waveChoiceOf(0.3, 0.5, 1)).toBe(2);
    for (const i of [0, 1, 2]) { const w = { wave: 0.5, pulse_width: 0.5, supersaw: 0, ...waveChoiceWrites(i) }; expect(waveChoiceOf(w.wave, w.pulse_width, w.supersaw)).toBe(i); }
  });
  it("renders the waveform segments and a dimmed Voice 2 plate with every control a real parameter", () => {
    const html = renderToStaticMarkup(<PsyBassFace bridge={mockBridge(spec, { address: "a" }).bridge} />);
    for (const w of ["Waveform", "Super-saw", "Detune", "Voices", "Voice 2", "Semitones", "Env amount"]) expect(html).toContain(w);
    const v2 = html.slice(html.indexOf('aria-label="Voice 2"'), html.indexOf('aria-label="Filter"'));
    expect(v2).toContain('data-off="true"');
    const ports = [...html.matchAll(/data-port="a#([^"]+)"/g)].map((m) => m[1]!);
    for (const p of ["v2_on", "v2_wave", "v2_semi", "v2_fine", "v2_level", "v2_cutoff", "v2_reso", "v2_env_amount", "v2_drive", "supersaw", "super_detune", "super_voices"]) expect(ports).toContain(p);
  });
  it("one waveform pick is one gesture over wave, pulse width and super-saw", async () => {
    const m = mockBridge(spec);
    const g = m.bridge.begin(Object.keys(waveChoiceWrites(1)));
    for (const [k, v] of Object.entries(waveChoiceWrites(1))) g.set(k, v);
    await g.commit();
    expect([m.bridge.get("wave").base, m.bridge.get("pulse_width").base, m.bridge.get("supersaw").base]).toEqual([1, 0.5, 0]);
  });
  it("undims the plate when Voice 2 is on", async () => {
    const m = mockBridge(spec);
    await m.bridge.set("v2_on", 1);
    const html = renderToStaticMarkup(<PsyBassFace bridge={m.bridge} />);
    expect(html.slice(html.indexOf('aria-label="Voice 2"'), html.indexOf('aria-label="Filter"'))).not.toContain('data-off="true"');
  });
});

describe("the beat's maths", () => {
  it("is one sixteenth at 145 BPM, 103 ms", () => expect(Math.round(sixteenth(145) * 1000)).toBe(103));
  it("rises to 1 over the attack, holds, decays toward the sustain and releases to 0", () => {
    const st = stages(amp(), 0.1);
    expect(levelAt(0.0005, st)).toBeCloseTo(0.5, 1);
    expect(levelAt(0.01, st)).toBe(1);
    expect(levelAt(st.gate - 1e-4, st)).toBeLessThan(0.6);
    expect(levelAt(st.gate + st.r, st)).toBe(0);
  });
  it("shares what attack and hold leave when locked", () => {
    const st = stages(amp({ sync: true }), 0.1);
    expect(st.d).toBeCloseTo(0.5 * (0.1 - 0.021), 6);
    expect(st.gate + st.r).toBeCloseTo(0.1, 6);
  });
  it("puts the filter line on a log axis between 40 Hz and 8 kHz", () => {
    expect(filterNorm(40)).toBe(0);
    expect(filterNorm(8000)).toBe(1);
    expect(filterNorm(Math.sqrt(40 * 8000))).toBeCloseTo(0.5, 6);
    const f: Filter = { cutoff: 300, amount: 1800, link: true, attack: 0, hold: 0, decay: 0.09 };
    const st = stages(amp(), 0.1);
    expect(cutoffAt(0.01, f, st)).toBeCloseTo(2100, 3);
    expect(cutoffAt(0.01, { ...f, amount: 99999 }, st)).toBe(8000);
  });
  it("words the envelope as shares when locked and times when free", () => {
    expect(envelopeWords(amp({ sync: true }), String)).toBe("Decay 50 %, release 25 %");
    expect(envelopeWords(amp(), (s) => `${s} s`)).toBe("Decay 0.12 s, release 0.03 s");
  });
});

describe("the handles", () => {
  it("open the locked shares or the times, and sustain with decay", () => {
    expect(handleParams("decay", true)).toEqual(["sync_decay", "sustain"]);
    expect(handleParams("decay", false)).toEqual(["decay", "sustain"]);
    expect(handleParams("release", true)).toEqual(["sync_release"]);
    expect(handleParams("attack", false)).toEqual(["attack"]);
  });
  it("move to the time and level they are dragged to, clamped to the parameter's range", () => {
    expect(moveHandle("attack", 0.5, 1, amp(), 0.1, limits).attack).toBe(0.5);
    expect(moveHandle("attack", -1, 1, amp(), 0.1, limits).attack).toBe(0.0005);
    expect(moveHandle("hold", 0.03, 1, amp(), 0.1, limits).hold).toBeCloseTo(0.029, 6);
    const d = moveHandle("decay", 0.05, 0.4, amp(), 0.1, limits);
    expect(d.decay).toBeCloseTo(0.05 - 0.021, 6);
    expect(d.sustain).toBe(0.4);
    const s = moveHandle("decay", 0.06, 0.2, amp({ sync: true }), 0.1, limits);
    expect(s.sync_decay).toBeCloseTo((0.06 - 0.021) / (0.1 - 0.021), 6);
    expect(moveHandle("release", 0.08, 0, amp({ sync: true }), 0.1, limits).sync_release).toBeCloseTo(0.02 / 0.079, 6);
    expect(moveHandle("release", 5, 0, amp(), 0.1, limits).release).toBe(2);
  });
  it("move a tenth of the way when fine", () => {
    const from = amp({ attack: 0.1 });
    expect(moveHandle("attack", 0.2, 1, from, 0.1, limits, 0.1, from).attack).toBeCloseTo(0.11, 6);
  });
  it("sit inside the sixteenth", () => {
    const p = handlePlaces(amp({ decay: 2 }), 0.1);
    expect(p.decay.t).toBeLessThanOrEqual(0.1);
    expect(p.release.level).toBe(0);
  });
  it("make one undo step for a drag of many moves, and none for a cancelled one", async () => {
    const m = mockBridge(spec);
    const g = m.bridge.begin(handleParams("decay", false));
    for (const t of [0.04, 0.05, 0.06, 0.07]) for (const [k, v] of Object.entries(moveHandle("decay", t, 0.3, amp(), 0.1, limits))) g.set(k, v);
    await g.commit();
    expect(m.undoSteps()).toBe(1);
    expect(m.bridge.get("sustain").base).toBe(0.3);
    const c = m.bridge.begin(handleParams("attack", false));
    c.set("attack", 0.2); c.cancel();
    expect(m.undoSteps()).toBe(1);
  });
});
