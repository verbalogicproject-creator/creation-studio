// The Quick plates: declared in the layout maps, every parameter exists on its module, and the panels show them first.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PSY_BASS_PARAMS } from "./template.ts";
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import drumRaw from "../../../public/wam/drumkit/descriptor.json?raw";
import kickRaw from "../../../public/wam/kick/descriptor.json?raw";
import { KICK_LAYOUT, PSYBASS_LAYOUT, buildPanel, padFacts, padLayout } from "./layouts.ts";
import { parseDescriptor } from "./modules.ts";
import { DrumKitPanelView } from "./parts/DrumKitPanel.tsx";
import { InstrumentPanelView } from "./parts/InstrumentPanel.tsx";

const kick = parseDescriptor("kick", JSON.parse(kickRaw));
const bass = parseDescriptor("psybass", JSON.parse(bassRaw));
const drums = parseDescriptor("drumkit", JSON.parse(drumRaw));
const html = (n: React.ReactElement) => renderToStaticMarkup(n);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}

describe("the Quick lists", () => {
  it("are the ones in the brief, in order, with their labels", () => {
    expect(buildPanel(bass).quick.map((c) => [c.param, c.label])).toEqual([["cutoff", "Cutoff"], ["reso", "Resonance"], ["drive", "Drive"], ["hold", "Hold"], ["sync_decay", "Slope"], ["sub", "Sub"]]);
    expect(buildPanel(kick).quick.map((c) => c.label)).toEqual(["Tune", "Decay", "Click", "Drive"]);
    expect(buildPanel(padFacts(drums, 3), padLayout(3)).quick.map((c) => [c.param, c.label])).toEqual([["pad3/level", "Level"], ["pad3/tune", "Tune"], ["pad3/decay", "Decay"], ["pad3/cutoff", "Filter"]]);
  });
  it("name only parameters the module has (every pad too), so a Quick knob is never dropped", () => {
    for (const [facts, layout] of [[kick, KICK_LAYOUT], [bass, PSYBASS_LAYOUT]] as const) {
      const names = new Set(facts.parameters.map((p) => p.name));
      for (const q of layout.quick!) expect(names.has(q.param), `${facts.id}/${q.param}`).toBe(true);
      expect(buildPanel(facts).quick).toHaveLength(layout.quick!.length);
    }
    for (let pad = 1; pad <= 8; pad++) {
      const only = padFacts(drums, pad);
      const layout = padLayout(pad);
      const names = new Set(only.parameters.map((p) => p.name));
      for (const q of layout.quick!) expect(names.has(q.param), `pad${pad}/${q.param}`).toBe(true);
    }
  });
  it("use the same spec as the home knob (taper, unit, note handling), and do not take the parameter off its plate", () => {
    const panel = buildPanel(bass);
    const home = panel.plates.flatMap((p) => p.controls).find((c) => c.param === "cutoff")!;
    const quick = panel.quick.find((c) => c.param === "cutoff")!;
    expect(quick.spec).toEqual(home.spec);
    expect(quick.taper).toBe(home.taper);
    expect(panel.plates.flatMap((p) => p.controls).map((c) => c.param)).toContain("cutoff");
    expect(panel.hasMore).toBe(false);
  });
  it("a module without a quick list has none", () => {
    expect(buildPanel({ ...bass, id: "unknown" }).quick).toEqual([]);
  });
});

describe("the panels open with a Quick plate", () => {
  it("Psy Bass: six knobs with their own ids, before the Osc plate, and the home knobs are still there", () => {
    const m = html(<InstrumentPanelView channelId="bass" index={1} facts={bass} failed={undefined} onBack={() => undefined} />);
    for (const p of ["cutoff", "reso", "drive", "hold", "sync_decay", "sub"]) expect(tagOf(m, `panel.bass.quick.${p}`)).toContain('role="slider"');
    expect(tagOf(m, "panel.bass.quick.sync_decay")).toContain('aria-label="Slope"');
    expect(m.indexOf('data-ctl="panel.bass.quick.plate"')).toBeLessThan(m.indexOf('data-ctl="panel.bass.plate.osc"'));
    expect(tagOf(m, "panel.bass.cutoff")).toContain('role="slider"');
    expect(tagOf(m, "panel.bass.quick.cutoff")).toContain(`aria-valuetext="${PSY_BASS_PARAMS.cutoff} Hz"`);
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("Kick: four knobs", () => {
    const m = html(<InstrumentPanelView channelId="kick" index={0} facts={kick} failed={undefined} onBack={() => undefined} />);
    for (const p of ["tune", "decay", "click", "drive"]) expect(tagOf(m, `panel.kick.quick.${p}`)).toContain('role="slider"');
  });
  it("Drum Kit: the selected pad's Level, Tune, Decay and Filter", () => {
    const m = html(<DrumKitPanelView channelId="drums" index={2} facts={drums} />);
    for (const p of ["level", "tune", "decay", "cutoff"]) expect(tagOf(m, `drums.quick.${p}`)).toContain('role="slider"');
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
