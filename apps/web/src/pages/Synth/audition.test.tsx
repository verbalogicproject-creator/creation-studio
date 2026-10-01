// "Play a note" on a Sound's row: hear the row's Sound live under the track (nothing committed), or "Load to hear" when it brings a sample or is for another module.
import { Sound, applyEnvelope, type Command } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import drumRaw from "../../../public/wam/drumkit/descriptor.json?raw";
import rollingRaw from "../../../public/sounds/psybass/bass-rolling-link.json?raw";
import freeRaw from "../../../public/sounds/psybass/bass-v2-free.json?raw";
import starterRaw from "../../../public/sounds/drumkit/drums-psy-starter.json?raw";
import zapRaw from "../../../public/sounds/samplesynth/keys-zap.json?raw";
import { addTrackCommands } from "./addtrack.ts";
import { AUDITION_HOLD_MS, auditionLabel, auditionPlan } from "./audition.ts";
import { parseDescriptor, setModuleFacts } from "./modules.ts";
import { SoundContent } from "./parts/SoundSheet.tsx";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const bass = parseDescriptor("psybass", JSON.parse(bassRaw));
const drums = parseDescriptor("drumkit", JSON.parse(drumRaw));
setModuleFacts(bass);
setModuleFacts(drums);
const parse = (raw: string) => Sound.parse(JSON.parse(raw));
const rolling = parse(rollingRaw), free = parse(freeRaw), starter = parse(starterRaw), zap = parse(zapRaw);
const t = psyTemplate();
const apply = (song: Parameters<typeof applyEnvelope>[0], ...commands: Command[]) => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `aud-key-${Math.random().toString(36).slice(2, 12)}`, commands });

describe("auditioning a row's Sound", () => {
  it("plays live under the track with the values apply_sound would set, the module's defaults for the ones the Sound does not name", () => {
    const plan = auditionPlan(t, "bass", free, bass);
    expect(plan.mode).toBe("live");
    if (plan.mode !== "live") return;
    expect(plan.values.sync).toBe(0);
    for (const p of bass.parameters.filter((x) => x.type === "slider" && !["bpm", "retrig", "gate", "gain", "freq"].includes(x.name))) expect(plan.values[p.name], p.name).toBeDefined();
    expect(plan.values.cutoff).toBe(bass.parameters.find((p) => p.name === "cutoff")!.default); // the Sound names none: the default, not the track's 300
    expect(auditionLabel(plan)).toBe("Play a note");
    expect(plan.holdMs).toBe(AUDITION_HOLD_MS);
  });
  it("uses the Sound's own values over the defaults and keeps its release until the tail has gone", () => {
    const plan = auditionPlan(t, "bass", rolling, bass);
    if (plan.mode !== "live") throw new Error("live");
    expect(plan.values).toMatchObject({ cutoff: 250, sync: 1, sync_decay: 0.5, env_link: 1 });
    const slow = auditionPlan(t, "bass", { ...rolling, params: { ...rolling.params, release: 3 } }, bass);
    if (slow.mode !== "live") throw new Error("live");
    expect(slow.restoreMs).toBeGreaterThan(plan.restoreMs);
    expect(slow.restoreMs).toBeLessThanOrEqual(AUDITION_HOLD_MS + 2000 + 150);
    expect(plan.restoreMs).toBeGreaterThan(AUDITION_HOLD_MS);
  });
  it("changes nothing in the song: planning is a read, so the revision and undo stack stay put", () => {
    const s = createSynthStore(t);
    const before = s.getState().song;
    auditionPlan(s.getState().song, "bass", rolling, bass);
    expect(s.getState().song).toBe(before);
    expect(s.getState().undoStack).toHaveLength(0);
  });
  it("a Drum Kit Sound whose pads are the track's own plays live; one with other pads, or a Sound for another module, says Load to hear and why", () => {
    expect(auditionPlan(t, "drums", starter, drums).mode).toBe("live");
    const other = Sound.parse({ ...starter, id: "other", data: { pads: [{ asset: { id: "kit:psy-starter/zap" } }] } });
    const plan = auditionPlan(t, "drums", other, drums);
    expect(plan.mode).toBe("load");
    expect(auditionLabel(plan)).toBe("Load to hear");
    expect(plan.mode === "load" && plan.reason).toMatch(/own sample/);
    const wrong = auditionPlan(t, "bass", zap, undefined);
    expect(wrong).toMatchObject({ mode: "load" });
    expect(wrong.mode === "load" && wrong.reason).toMatch(/another instrument/);
    expect(auditionPlan(t, "nope", rolling, bass).mode).toBe("load");
  });
  it("a Sample Synth track plays a Sound with ITS sample live and loads one with another sample first", () => {
    const sampleChannel = addTrackCommands(t, "samplesynth", { sample: { id: "kit:psy-starter/zap", provider: "creation-studio", licence: "LicenseRef-Creation-Studio-Original" } })!;
    const s = apply(t, ...sampleChannel).song;
    const id = s.channels.at(-1)!.id;
    const same = Sound.parse({ ...zap, data: { sample: { id: "kit:psy-starter/zap", provider: "creation-studio", licence: "LicenseRef-Creation-Studio-Original", sensitive: false, retention: "keep" }, root: 60, loop: "off" } });
    expect(auditionPlan(s, id, same, undefined).mode).toBe("live");
    const rim = Sound.parse({ ...zap, data: { ...(zap.data as object), sample: { id: "kit:psy-starter/rim" } } });
    expect(auditionPlan(s, id, rim, undefined).mode).toBe("load");
  });
  it("the row's key says Play a note or Load to hear, with the reason as its explanation", () => {
    const m = renderToStaticMarkup(<SoundContent channelId="bass" moduleId="psybass" given={{ song: t, list: [rolling] }} />);
    expect(m).toMatch(/data-ctl="sound.row.bass-rolling-link.play"[^>]*><span class="cs-key__label">Play a note</);
    expect(m).toContain("puts the track&#x27;s own back");
    const other = renderToStaticMarkup(<SoundContent channelId="bass" moduleId="samplesynth" given={{ song: t, list: [zap] }} />);
    expect(other).toMatch(/data-ctl="sound.row.keys-zap.play"[^>]*><span class="cs-key__label">Load to hear</);
    expect(other).toContain("This Sound is for another instrument");
  });
});
