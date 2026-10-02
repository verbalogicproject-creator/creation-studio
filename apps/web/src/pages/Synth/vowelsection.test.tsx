// The Vowel section of the Track FX sheet (markup, no browser) and its layout held to the contract's fixture descriptor.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { VOWEL_LAYOUT, buildPanel, panelParams, visibleParams } from "./layouts.ts";
import { synthStore } from "./store.ts";
import { VowelSection, SyllablePicker } from "./parts/VowelSection.tsx";
import { TrackFxContent } from "./parts/TrackFxSheet.tsx";
import { addVowelCommand } from "./vowel.ts";
import { VOWEL_FIXTURE } from "./vowelseam.ts";

const html = (n: React.ReactElement) => renderToStaticMarkup(n);
const tagOf = (markup: string, ctl: string): string => {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
};
const ctls = (m: string) => [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);

describe("the layout against the fixture descriptor", () => {
  const panel = buildPanel(VOWEL_FIXTURE, VOWEL_LAYOUT);
  it("places every port: nothing lands on a More plate", () => {
    expect(panel.hasMore).toBe(false);
    expect(panelParams(panel).sort()).toEqual(visibleParams(VOWEL_FIXTURE).map((p) => p.name).sort());
    expect(visibleParams(VOWEL_FIXTURE).map((p) => p.name).sort()).toEqual(["bite", "f1", "f2", "level", "mix", "mouth"]);
  });
  it("has the plates Formants (f1, f2), Mouth (mouth, bite), Output (mix, level) and the Quick row Mouth size, Bite, Mix", () => {
    expect(panel.plates.map((p) => [p.title, p.controls.map((c) => c.param)])).toEqual([["Formants", ["f1", "f2"]], ["Mouth", ["mouth", "bite"]], ["Output", ["mix", "level"]]]);
    expect(panel.quick.map((c) => [c.param, c.label])).toEqual([["mouth", "Mouth size"], ["bite", "Bite"], ["mix", "Mix"]]);
  });
  it("the formants run on a log track in Hz and Bite and Mix show as percent", () => {
    const by = Object.fromEntries(panel.plates.flatMap((p) => p.controls).map((c) => [c.param, c]));
    expect(by.f1!.taper).toBe("log");
    expect(by.f2!.taper).toBe("log");
    expect(by.bite!.scale).toBe(100);
    expect(by.mix!.scale).toBe(100);
  });
});

describe("the section", () => {
  it("offers nothing while the module is not installed (no descriptor)", () => {
    expect(html(<VowelSection channelId="bass" />)).toBe("");
    expect(html(<TrackFxContent channelId="bass" />)).not.toContain('data-ctl="vowel"');
  });
  it("offers Add Vowel when it is installed and the track has none; it sits in the Track FX sheet", () => {
    const m = html(<VowelSection channelId="bass" facts={VOWEL_FIXTURE} />);
    expect(tagOf(m, "vowel.add")).toContain("<button");
    expect(m).not.toContain('data-ctl="vowel.picker"');
    expect(html(<TrackFxContent channelId="bass" facts={{ vowel: VOWEL_FIXTURE } as never} />)).toContain('data-ctl="vowel.add"');
  });
  it("after the effect is added: the knobs, and the picker with every key the brief names, unique ids", () => {
    expect(synthStore.getState().edit("add", [addVowelCommand(synthStore.getState().song, "bass")!])).toBe(true);
    // Server-side rendering reads the store's INITIAL state (zustand's getServerSnapshot), so put the edited song there too.
    Object.assign(synthStore.getInitialState(), { song: synthStore.getState().song });
    const m = html(<VowelSection channelId="bass" facts={VOWEL_FIXTURE} />);
    for (const p of ["f1", "f2", "mouth", "bite", "mix", "level"]) expect(tagOf(m, `vowel.${p}`)).toContain('role="slider"');
    for (const id of ["vowel.start.w", "vowel.start.y", ...["a", "e", "i", "o", "u"].map((v) => `vowel.vowel.${v}`), "vowel.ending.none", "vowel.ending.w", "vowel.ending.y", "vowel.step.1/8", "vowel.step.1/16", "vowel.step.1/12", "vowel.word", "vowel.write", "vowel.bend", "vowel.remove"]) {
      expect(m).toContain(`data-ctl="${id}"`);
    }
    expect(m).toMatch(/data-ctl="vowel.word"[^>]*>yo</);
    expect(tagOf(m, "vowel.start.y")).toContain('aria-pressed="true"');
    expect(tagOf(m, "vowel.start.w")).toContain('aria-pressed="false"');
    expect(tagOf(m, "vowel.bend")).toContain("disabled");
    expect(tagOf(m, "vowel.remove")).toContain("disabled");
    expect(m).not.toContain('data-ctl="vowel.add"');
    expect(m).not.toContain('data-ctl="vowel.hint"');
    const ids = ctls(m);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("says so, in a hint, when the track has no notes", () => {
    const m = html(<SyllablePicker channelId="nobody" node="vowel" />);
    expect(m).toContain('data-ctl="vowel.hint"');
    expect(m).toContain("restarts with each note");
  });
});
