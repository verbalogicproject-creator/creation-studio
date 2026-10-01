// "Play a note" on a Sound's row: one note of a temporary instrument through transport.audition. The call's shape (module, every parameter, data, note, length),
// that it touches nothing in the song, that a Sound with its own sample or for another module is heard at once, and the row's key.
import { Sound } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import drumRaw from "../../../public/wam/drumkit/descriptor.json?raw";
import rollingRaw from "../../../public/sounds/psybass/bass-rolling-link.json?raw";
import freeRaw from "../../../public/sounds/psybass/bass-v2-free.json?raw";
import starterRaw from "../../../public/sounds/drumkit/drums-psy-starter.json?raw";
import zapRaw from "../../../public/sounds/samplesynth/keys-zap.json?raw";
import { AUDITION_HOLD_MS, auditionCall } from "./audition.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { SoundContent } from "./parts/SoundSheet.tsx";
import { previewNote } from "./sounds.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const bass = parseDescriptor("psybass", JSON.parse(bassRaw));
const drums = parseDescriptor("drumkit", JSON.parse(drumRaw));
setModuleFacts(bass);
setModuleFacts(drums);
const parse = (raw: string) => Sound.parse(JSON.parse(raw));
const rolling = parse(rollingRaw), free = parse(freeRaw), starter = parse(starterRaw), zap = parse(zapRaw);
const t = psyTemplate();

describe("the call that plays a row's Sound", () => {
  it("names the module, gives every parameter (the Sound's own over the module's defaults), a note, a velocity and a length", () => {
    const c = auditionCall(free, bass);
    expect(c.module).toBe("psybass");
    expect(c.note).toBe(previewNote("psybass"));
    expect(c.velocity).toBe(100);
    expect(c.ms).toBe(AUDITION_HOLD_MS);
    expect(c.params.sync).toBe(0);
    expect(c.params.cutoff).toBe(bass.parameters.find((p) => p.name === "cutoff")!.default); // the Sound names none: the default
    for (const p of bass.parameters.filter((x) => x.type === "slider" && !["bpm", "retrig", "gate", "gain", "freq"].includes(x.name))) expect(c.params[p.name], p.name).toBeDefined();
    expect("data" in c).toBe(false); // a synth has no data
  });
  it("uses the Sound's own values over the defaults", () => {
    expect(auditionCall(rolling, bass).params).toMatchObject({ cutoff: 250, sync: 1, sync_decay: 0.5, env_link: 1 });
  });
  it("a Sound with its own data (the Drum Kit's pads, a sample) carries it, so it plays at once with no loading", () => {
    const d = auditionCall(starter, drums);
    expect(d.module).toBe("drumkit");
    expect(d.data?.pads).toHaveLength(8);
    const z = auditionCall(zap, undefined);
    expect(z.module).toBe("samplesynth");
    expect((z.data as { sample?: { id: string } }).sample?.id).toBe("kit:psy-starter/zap");
  });
  it("a Sound for another module than the track's is played all the same: the call does not look at the track", () => {
    expect(auditionCall(zap, undefined).module).toBe("samplesynth");
  });
  it("the call is a copy: changing it does not change the Sound", () => {
    const d = auditionCall(starter, drums);
    (d.data!.pads as unknown[]).length = 0;
    expect((starter.data as { pads: unknown[] }).pads).toHaveLength(8);
  });
  it("changes nothing in the song: building the call is a read", () => {
    const s = createSynthStore(t);
    const before = s.getState().song;
    auditionCall(rolling, bass);
    expect(s.getState().song).toBe(before);
    expect(s.getState().undoStack).toHaveLength(0);
  });
});

describe("the row's key", () => {
  it("says Play a note for every Sound, whatever it carries or which module it is for", () => {
    const m = renderToStaticMarkup(<SoundContent channelId="bass" moduleId="psybass" given={{ song: t, list: [rolling] }} />);
    expect(m).toMatch(/data-ctl="sound.row.bass-rolling-link.play"[^>]*><span class="cs-key__label">Play a note</);
    expect(m).toContain("is not changed");
    const other = renderToStaticMarkup(<SoundContent channelId="bass" moduleId="samplesynth" given={{ song: t, list: [zap] }} />);
    expect(other).toMatch(/data-ctl="sound.row.keys-zap.play"[^>]*><span class="cs-key__label">Play a note</);
    expect(other).not.toContain("Load to hear");
  });
});
