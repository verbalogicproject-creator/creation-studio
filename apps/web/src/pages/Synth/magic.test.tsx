// The magic: recipe editing (pure), the commands that apply and revert it, and the sheet's markup.
import { applyEnvelope, Song } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { padsOf } from "./drumkit.ts";
import { STEP_NAMES, addStep, applyMagicCommand, describeStep, moveStep, newStep, originalOf, removeStep, revertMagicCommand, setControl, setFxName, stepControls, valueOf } from "./magic.ts";
import { MagicView, type MagicViewProps } from "./parts/MagicSheet.tsx";
import type { RecipeStepJson } from "./samplesApi.ts";
import { psyTemplate } from "./template.ts";

const apply = (song: Song, cmd: NonNullable<ReturnType<typeof applyMagicCommand>>, key = "magic-key-0001") => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: key, commands: [cmd] });
const html = (n: React.ReactElement) => renderToStaticMarkup(n);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}
const control = (step: RecipeStepJson, key: string) => stepControls(step).find((c) => c.key === key)!;

describe("editing a recipe", () => {
  it("a new step has the values that change nothing", () => {
    expect(newStep("trim")).toEqual({ step: "trim", start: 0, end: 1 });
    expect(newStep("pitch")).toEqual({ step: "pitch", semitones: 0 });
    expect(newStep("stretch")).toEqual({ step: "stretch", ratio: 1 });
    expect(newStep("fade")).toEqual({ step: "fade", inMs: 0, outMs: 0 });
    expect(newStep("filter")).toEqual({ step: "filter" });
    expect(newStep("fx", 150)).toEqual({ step: "fx", name: "trancegate", params: {}, bpm: 150 });
    expect(STEP_NAMES).toEqual(["trim", "reverse", "pitch", "stretch", "fade", "filter", "normalize", "fx"]);
  });
  it("adds, removes and moves steps in order, and leaves the original list alone", () => {
    const one = addStep([], "reverse");
    const two = addStep(one, "pitch");
    expect(two.map((s) => s.step)).toEqual(["reverse", "pitch"]);
    expect(one).toHaveLength(1);
    expect(moveStep(two, 1, -1).map((s) => s.step)).toEqual(["pitch", "reverse"]);
    expect(moveStep(two, 0, -1)).toBe(two);
    expect(moveStep(two, 1, 1)).toBe(two);
    expect(removeStep(two, 0).map((s) => s.step)).toEqual(["pitch"]);
  });
  it("sets a control, reads it back, and keeps a filter's open ends out of the recipe", () => {
    let r = addStep([], "pitch");
    r = setControl(r, 0, control(r[0]!, "semitones"), 7);
    r = setControl(r, 0, control(r[0]!, "keepLength"), true);
    expect(r[0]).toEqual({ step: "pitch", semitones: 7, keepLength: true });
    expect(valueOf(r[0]!, control(r[0]!, "semitones"))).toBe(7);
    expect(valueOf(r[0]!, control(r[0]!, "keepLength"))).toBe(true);
    let f = addStep([], "filter");
    f = setControl(f, 0, control(f[0]!, "lowpassHz"), 5000);
    expect(f[0]).toEqual({ step: "filter", lowpassHz: 5000 });
    f = setControl(f, 0, control(f[0]!, "lowpassHz"), 20000);
    expect(f[0]).toEqual({ step: "filter" });
  });
  it("an effect step keeps the effect's own parameters and starts them over when the effect changes", () => {
    let r = addStep([], "fx", 145);
    r = setControl(r, 0, control(r[0]!, "division"), 16);
    expect(r[0]).toMatchObject({ step: "fx", name: "trancegate", params: { division: 16 }, bpm: 145 });
    r = setFxName(r, 0, "reverb");
    expect(r[0]).toMatchObject({ name: "reverb", params: {} });
    r = setControl(r, 0, control(r[0]!, "hall"), true);
    expect(r[0]!.params).toEqual({ size: "hall" });
    r = setFxName(r, 0, "sweep");
    expect(r[0]!.params).toEqual({ mode: "lowpass", from: 8000, to: 400 });
    r = setControl(r, 0, control(r[0]!, "highpass"), true);
    expect((r[0]!.params as { mode: string }).mode).toBe("highpass");
    expect(describeStep({ step: "pitch", semitones: 7 })).toBe("Pitch +7 st");
    expect(describeStep(r[0]!)).toBe("Effect: Filter sweep");
  });
});

describe("applying and reverting", () => {
  const t = psyTemplate();
  const recipe: RecipeStepJson[] = [{ step: "reverse" }, { step: "pitch", semitones: -5 }];
  it("Apply is ONE command: the pad gets the new asset, the recipe and the ORIGINAL as its parent", () => {
    const cmd = applyMagicCommand(t, "drums", 1, { id: "magic-1", provider: "magic", licence: "LicenseRef-Creation-Studio-Original" }, recipe)!;
    const r = apply(t, cmd);
    const pad = padsOf(r.song, "drums")[0]!;
    expect(pad).toMatchObject({ name: "Snare", recipe, asset: { id: "magic-1", provider: "magic", parentAsset: "kit:psy-starter/snare" } });
    expect(originalOf(pad)).toBe("kit:psy-starter/snare");
    expect(padsOf(r.song, "drums")[1]!.name).toBe("Clap");
    expect(r.changes).toHaveLength(1);
    const undone = applyEnvelope(r.song, { baseRevision: r.song.revision, idempotencyKey: "magic-key-0002", commands: r.inverse });
    expect(padsOf(undone.song, "drums")).toEqual(padsOf(t, "drums"));
  });
  it("applying again from a changed recipe starts from the original, not the processed file", () => {
    const first = apply(t, applyMagicCommand(t, "drums", 1, { id: "magic-1", provider: "magic" }, recipe)!).song;
    const pad = padsOf(first, "drums")[0]!;
    expect(originalOf(pad)).toBe("kit:psy-starter/snare");
    const again = apply(first, applyMagicCommand(first, "drums", 1, { id: "magic-2", provider: "magic" }, [{ step: "reverse" }])!, "magic-key-0003").song;
    expect(padsOf(again, "drums")[0]!.asset).toMatchObject({ id: "magic-2", parentAsset: "kit:psy-starter/snare" });
  });
  it("a slice's or a copy's parent is its take, not something to process from", () => {
    expect(originalOf({ asset: { id: "slice1", provider: "slice", parentAsset: "take1" } })).toBe("slice1");
    expect(originalOf({ asset: { id: "m", provider: "magic", parentAsset: "slice1" }, recipe: [] })).toBe("slice1");
  });
  it("Revert puts the original back with no recipe; an unprocessed pad has nothing to revert", () => {
    const processed = apply(t, applyMagicCommand(t, "drums", 1, { id: "magic-1", provider: "magic" }, recipe)!).song;
    const back = apply(processed, revertMagicCommand(processed, "drums", 1)!, "magic-key-0004").song;
    expect(padsOf(back, "drums")[0]).toEqual({ asset: { id: "kit:psy-starter/snare", provider: "kit", licence: "LicenseRef-Creation-Studio-Original" }, name: "Snare" });
    expect(revertMagicCommand(t, "drums", 1)).toBeUndefined();
    expect(applyMagicCommand(psyTemplate(), "drums", 1, { id: "x" }, [])).toBeDefined();
    const empty = apply(t, { op: "update", coll: "channels", id: "drums", patch: {} }).song;
    expect(applyMagicCommand(empty, "kick", 1, { id: "x" }, [])).toBeUndefined();
  });
});

describe("the magic sheet", () => {
  const base: MagicViewProps = { pad: 2, name: "Clap", recipe: [], processed: false, status: "idle", onAdd: () => undefined, onMove: () => undefined, onRemove: () => undefined, onControl: () => undefined, onFx: () => undefined, onPreview: () => undefined, onApply: () => undefined, onRevert: () => undefined, onClose: () => undefined };
  it("starts empty with the add menu, Preview and Apply, and Revert disabled with its reason", () => {
    const m = html(<MagicView {...base} />);
    expect(m).toContain('data-ctl="magic.empty"');
    for (const n of STEP_NAMES) expect(tagOf(m, `magic.add.${n}`)).toContain("<button");
    expect(tagOf(m, "magic.preview")).toContain("<button");
    expect(m).toContain("Apply to pad 2");
    expect(tagOf(m, "magic.revert")).toContain("disabled");
    expect(tagOf(m, "magic.revert")).toContain("not been processed");
  });
  it("shows each step with its controls and the move and remove keys; the first cannot move up", () => {
    const recipe: RecipeStepJson[] = [{ step: "pitch", semitones: 7 }, { step: "fx", name: "bitcrush", params: { bits: 6 }, bpm: 145 }];
    const m = html(<MagicView {...base} recipe={recipe} processed />);
    expect(m).toContain("1. Pitch +7 st");
    expect(tagOf(m, "magic.step.1.semitones")).toContain('aria-valuetext="7 st"');
    expect(tagOf(m, "magic.step.1.keepLength")).toContain('aria-pressed="false"');
    expect(tagOf(m, "magic.up.1")).toContain("disabled");
    expect(tagOf(m, "magic.down.2")).toContain("disabled");
    expect(tagOf(m, "magic.remove.2")).toContain('aria-label="Remove step 2"');
    expect(tagOf(m, "magic.step.2.fx.bitcrush")).toContain('aria-pressed="true"');
    expect(tagOf(m, "magic.step.2.bits")).toContain('role="slider"');
    expect(tagOf(m, "magic.revert")).not.toContain("disabled");
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("says what went wrong, shows the preview player, and disables the keys while working", () => {
    const err = html(<MagicView {...base} status="error" message="The studio server did not answer." />);
    expect(tagOf(err, "magic.error")).toContain('role="alert"');
    expect(html(<MagicView {...base} previewUrl="/api/samples/preview/preview-0123456789abcdef.wav" />)).toContain('data-ctl="magic.audio"');
    const busy = html(<MagicView {...base} status="working" />);
    expect(tagOf(busy, "magic.preview")).toContain("disabled");
    expect(tagOf(busy, "magic.apply")).toContain("disabled");
  });
});
