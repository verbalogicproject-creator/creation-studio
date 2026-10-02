// The Lite mixer and the monitoring keys: markup checks (server-side render) and the rule that MONO
// and DIM never touch the song.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import delayRaw from "../../../public/wam/delay/descriptor.json?raw";
import limiterRaw from "../../../public/wam/limiter/descriptor.json?raw";
import roomRaw from "../../../public/wam/room/descriptor.json?raw";
import spaceRaw from "../../../public/wam/space/descriptor.json?raw";
import zitaRaw from "../../../public/wam/zita/descriptor.json?raw";
import { REVERB_LAYOUTS, controlsFor } from "./fxlayouts.ts";
import { monitorGain, DIM_DB, setDim, setMono, useMonitor } from "./monitor.ts";
import { parseDescriptor } from "./modules.ts";
import { MixerView } from "./parts/MixerView.tsx";
import { synthStore } from "./store.ts";
import { BASS_DB } from "./template.ts";

const facts = { room: parseDescriptor("room", JSON.parse(roomRaw)), space: parseDescriptor("space", JSON.parse(spaceRaw)), zita: parseDescriptor("zita", JSON.parse(zitaRaw)), delay: parseDescriptor("delay", JSON.parse(delayRaw)), limiter: parseDescriptor("limiter", JSON.parse(limiterRaw)) };
const html = (id?: string) => renderToStaticMarkup(<MixerView initial={id} facts={facts} />);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}
const ctls = (m: string) => [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);

describe("the strip selector", () => {
  it("lists the channels, the two returns and the master, one of them pressed", () => {
    const m = html();
    for (const id of ["kick", "bass", "verb", "delay", "master"]) expect(m).toContain(`data-ctl="mixer.select.${id}"`);
    expect(tagOf(m, "mixer.select.kick")).toContain('aria-pressed="true"');
    expect(tagOf(m, "mixer.select.bass")).toContain('aria-pressed="false"');
  });
});

describe("a channel strip", () => {
  const m = html("bass");
  it("has volume, pan, mute, solo, FX and a level place that says —", () => {
    expect(tagOf(m, "mixer.volume")).toContain('role="slider"');
    expect(tagOf(m, "mixer.volume")).toContain(`aria-valuetext="−${Math.abs(BASS_DB).toFixed(1)} dB"`);
    expect(tagOf(m, "mixer.pan")).toContain('role="slider"');
    expect(tagOf(m, "mixer.mute")).toContain('aria-pressed="false"');
    expect(tagOf(m, "mixer.solo")).toContain('aria-label="Solo Bass"');
    expect(tagOf(m, "mixer.fx")).toContain("<button");
    expect(m).toMatch(/data-ctl="mixer.meter"[^>]*data-waiting="meter"/);
  });
  it("has unique ids", () => {
    const ids = ctls(m);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the return strips", () => {
  it("the reverb is Room: Decay, Size, Damping, Pre-delay, Low cut and Level, and hides wet", () => {
    const m = html("verb");
    for (const p of ["decay", "size", "damping", "predelay", "low_cut", "level"]) expect(tagOf(m, `mixer.reverb.${p}`)).toContain('role="slider"');
    expect(m).not.toContain("mixer.reverb.wet");
    expect(tagOf(m, "mixer.reverb.decay")).toContain('aria-label="Decay"');
    expect(tagOf(m, "mixer.mute")).toContain("<button");
  });
  it("a reverb type selector with Room, Zita and Space, the module that is there pressed", () => {
    const m = html("verb");
    expect(tagOf(m, "mixer.reverb.type.room")).toContain('aria-pressed="true"');
    expect(tagOf(m, "mixer.reverb.type.zita")).toContain('aria-pressed="false"');
    expect(tagOf(m, "mixer.reverb.type.space")).toContain('aria-pressed="false"');
  });
  it("the strip shows the knobs of the module that is there: Zita keeps its own (the page cannot swap the store under a static render, so the layout is checked)", () => {
    const names = (id: "room" | "zita" | "space", which: "main" | "more") => controlsFor(facts[id], REVERB_LAYOUTS[id][which]).map((c) => c.param);
    expect(names("zita", "main")).toEqual(["rt60_mid", "hf_damping", "predelay", "low_cut", "level"]);
    expect(names("zita", "more")).toEqual(["rt60_low", "crossover"]);
    expect(controlsFor(facts.zita, REVERB_LAYOUTS.zita.main)[0]!.label).toBe("Decay");
    expect(names("room", "main")).toEqual(["decay", "size", "damping", "predelay", "low_cut", "level"]);
    expect(names("space", "more")).toEqual(["diffusion", "hf_decay", "mod_depth"]);
    for (const id of ["room", "zita", "space"] as const) expect([...names(id, "main"), ...names(id, "more")]).not.toContain("wet");
  });
  it("delay shows the note value selector with names, Feedback, Ping-pong, both filters and Level; time only in free mode", () => {
    const m = html("delay");
    // The note value is a stepper (eleven keys wrapped over several lines at 360 px): a minus key, the name, a plus key.
    expect(m).toMatch(/data-ctl="mixer.delay.sync.value"[^>]*>1\/8 dotted</);
    expect(tagOf(m, "mixer.delay.sync.minus")).toContain("<button");
    expect(tagOf(m, "mixer.delay.sync.plus")).toContain("<button");
    expect(m).not.toContain("mixer.delay.sync.4");
    for (const p of ["feedback", "fb_lowpass", "fb_highpass", "level"]) expect(tagOf(m, `mixer.delay.${p}`)).toContain('role="slider"');
    expect(tagOf(m, "mixer.delay.pingpong")).toContain("aria-pressed");
    expect(m).not.toContain("mixer.delay.time_ms");
    expect(m).not.toContain("mixer.delay.bpm");
  });
});

describe("the master strip", () => {
  const m = html("master");
  it("has the limiter with a gain-reduction place, and MONO and DIM keys, both off", () => {
    expect(tagOf(m, "mixer.limiter.ceiling")).toContain('role="slider"');
    expect(tagOf(m, "mixer.limiter.release")).toContain('role="slider"');
    expect(m).toMatch(/data-ctl="mixer.limiter.reduction"[^>]*data-waiting="meter"/);
    expect(tagOf(m, "mixer.mono")).toContain('aria-pressed="false"');
    expect(tagOf(m, "mixer.dim")).toContain('aria-pressed="false"');
    expect(m).toContain("do not change the song or the export");
  });
});

describe("MONO and DIM are monitoring only", () => {
  it("do not touch the song, the history or the save queue", () => {
    const before = synthStore.getState();
    setMono(true);
    setDim(true);
    expect(useMonitor.getState()).toEqual({ mono: true, dim: true });
    const after = synthStore.getState();
    expect(after.song).toBe(before.song);
    expect(after.undoStack).toBe(before.undoStack);
    expect(after.pending).toBe(before.pending);
    expect(after.log).toBe(before.log);
    setMono(false);
    setDim(false);
  });
  it("dim is -20 dB on the transport's master gain and unity otherwise", () => {
    expect(DIM_DB).toBe(-20);
    expect(monitorGain(true)).toBeCloseTo(0.1, 6);
    expect(monitorGain(false)).toBe(1);
  });
});
