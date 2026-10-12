// Markup checks for the Track FX sheet (server-side render, no browser). The sheet's content is
// rendered without the sheet frame (which is a portal).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import compRaw from "../../../public/wam/comp/descriptor.json?raw";
import eqRaw from "../../../public/wam/eq3/descriptor.json?raw";
import { isKeyedComp } from "./fx.ts";
import { parseDescriptor } from "./modules.ts";
import { AddLiteEffects, TrackFxContent } from "./parts/TrackFxSheet.tsx";

const facts = { eq3: parseDescriptor("eq3", JSON.parse(eqRaw)), comp: parseDescriptor("comp", JSON.parse(compRaw)) };
const html = (n: React.ReactElement) => renderToStaticMarkup(n);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}
const ctls = (m: string) => [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);

describe("the duck's reduction place follows a keyed compressor (P3.7)", () => {
  it("is the plain waiting place without a keyed comp, and the compressor's reduction place with one", () => {
    expect(html(<TrackFxContent channelId="bass" facts={facts} />)).toMatch(/data-ctl="fx.duck.reduction"[^>]*data-waiting="meter"/);
    const keyed = { id: "comp", module: { id: "comp", version: "0.1.0" }, state: { params: { key_on: 1 }, data: {} }, bypass: false };
    expect(isKeyedComp(keyed as never)).toBe(true);
    expect(isKeyedComp({ ...keyed, state: { params: {}, data: {} } } as never)).toBe(false);
    expect(isKeyedComp({ ...keyed, state: { params: {}, data: {} }, key: { from: { kind: "channel", id: "kick" }, tap: "pre" } } as never)).toBe(true);
    expect(isKeyedComp({ ...keyed, module: { id: "eq3", version: "0.1.0" } } as never)).toBe(false);
  });
});

describe("the Track FX sheet for the bass", () => {
  const m = html(<TrackFxContent channelId="bass" facts={facts} />);
  it("has the EQ curve and Low, Mid and High knobs; the frequencies wait behind Freq", () => {
    expect(tagOf(m, "fx.eq.curve")).toContain('role="img"');
    for (const p of ["low_gain", "mid_gain", "high_gain"]) expect(tagOf(m, `fx.eq.${p}`)).toContain('role="slider"');
    expect(tagOf(m, "fx.eq.low_gain")).toContain('aria-valuetext="0.0 dB"');
    expect(tagOf(m, "fx.eq.freq")).toContain('aria-expanded="false"');
    expect(m).not.toContain('data-ctl="fx.eq.low_freq"');
  });
  it("has Reverb and Delay sends, each with an on/off key that starts off and a level knob", () => {
    for (const b of ["reverb", "delay"]) {
      expect(tagOf(m, `fx.send.${b}.on`)).toContain('aria-pressed="false"');
      expect(tagOf(m, `fx.send.${b}.level`)).toContain('aria-valuetext="−12.0 dB"');
    }
  });
  it("has the duck with its text and a reduction place that says —", () => {
    expect(tagOf(m, "fx.duck.on")).toContain('aria-pressed="true"');
    expect(m).toMatch(/data-ctl="fx.duck.text">Ducked by Kick</);
    expect(m).toMatch(/data-ctl="fx.duck.reduction"[^>]*data-waiting="meter"/);
    expect(tagOf(m, "fx.duck.amount")).toContain('role="slider"');
  });
  it("has the compressor off, four knobs, the rest behind More, and a reduction place", () => {
    expect(tagOf(m, "fx.comp.on")).toContain('aria-pressed="false"');
    for (const p of ["threshold", "ratio", "mix", "makeup"]) expect(tagOf(m, `fx.comp.${p}`)).toContain('role="slider"');
    expect(tagOf(m, "fx.comp.mix")).toContain('aria-valuetext="100 %"');
    expect(m).not.toContain('data-ctl="fx.comp.attack"');
    expect(m).not.toContain('data-ctl="fx.comp.reduction.knob"');
    expect(m).toContain('data-ctl="fx.comp.reduction"');
  });
  it("never offers a meter as a knob, says the full mixer is on PC, and has unique ids", () => {
    expect(m).not.toContain("fx.comp.reduction\" role=\"slider\"");
    expect(m).toContain('data-ctl="fx.onpc"');
    expect(m).toContain("Full version");
    expect(m).not.toContain('data-ctl="fx.lite.add"');
    const ids = ctls(m);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the Track FX sheet for the kick", () => {
  it("has no compressor and no duck", () => {
    const m = html(<TrackFxContent channelId="kick" facts={facts} />);
    expect(m).toContain('data-ctl="fx.eq"');
    expect(m).not.toContain('data-ctl="fx.comp"');
    expect(m).not.toContain('data-ctl="fx.duck"');
  });
});

describe("Add the Lite effects", () => {
  it("is offered, with words, when the song lacks the effects, and is absent otherwise", () => {
    const m = html(<AddLiteEffects ctl="fx.lite" missing />);
    expect(tagOf(m, "fx.lite")).toContain('role="status"');
    expect(m).toContain("one step you can undo");
    expect(tagOf(m, "fx.lite.add")).toContain("<button");
    expect(html(<AddLiteEffects ctl="fx.lite" missing={false} />)).toBe("");
  });
});
