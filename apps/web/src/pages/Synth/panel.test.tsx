// Markup checks for the instrument panels and the Rack budget line (server-side render, no browser).
import bassRaw from "../../../public/wam/psybass/descriptor.json?raw";
import kickRaw from "../../../public/wam/kick/descriptor.json?raw";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PSY_BASS_PARAMS } from "./template.ts";
import { parseDescriptor } from "./modules.ts";
import { InstrumentPanelView } from "./parts/InstrumentPanel.tsx";
import { BudgetLine } from "./parts/RackView.tsx";

const read = (id: string) => parseDescriptor(id, JSON.parse(id === "kick" ? kickRaw : bassRaw));
const html = (node: React.ReactElement) => renderToStaticMarkup(node);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}
const ctls = (m: string) => [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);

const kick = read("kick");
const bass = read("psybass");

describe("the Kick panel", () => {
  const m = () => html(<InstrumentPanelView channelId="kick" index={0} onBack={() => undefined} facts={kick} failed={undefined} />);
  it("has the plates Pitch, Body, Click, Drive and Output and no More", () => {
    const out = m();
    for (const id of ["pitch", "body", "click", "drive", "output"]) expect(out).toContain(`data-ctl="panel.kick.plate.${id}"`);
    expect(out).not.toContain("plate.more");
    expect(out).toContain('data-ctl="panel.back"');
    expect(tagOf(out, "panel.cpu")).toBeDefined();
    expect(out).toMatch(/panel\.cpu">\d+ voices · [\d.]+ % of a core per voice/);
  });
  it("shows the note beside Hz on the tune knob, and times in ms", () => {
    const out = m();
    const tune = tagOf(out, "panel.kick.tune");
    expect(tune).toContain('role="slider"');
    expect(tune).toMatch(/aria-valuetext="\d+\.\d Hz · [A-G]#?\d( [+−]\d+c)?"/);
    expect(tagOf(out, "panel.kick.decay")).toContain('aria-valuetext="120 ms"');
    expect(tagOf(out, "panel.kick.click")).toContain('aria-valuetext="35 %"');
    expect(tagOf(out, "panel.kick.level")).toContain('aria-valuetext="−3.0 dB"');
  });
  it("has the A/B keys and a copy key, A on", () => {
    const out = m();
    expect(tagOf(out, "panel.ab.a")).toContain('aria-pressed="true"');
    expect(tagOf(out, "panel.ab.b")).toContain('aria-pressed="false"');
    expect(tagOf(out, "panel.ab.copy")).toContain("Copy A to B");
  });
});

describe("the Psy Bass panel", () => {
  const m = () => html(<InstrumentPanelView channelId="bass" index={1} onBack={() => undefined} facts={bass} failed={undefined} />);
  it("has Osc, Filter, Filter envelope, Amp envelope and Output", () => {
    const out = m();
    for (const id of ["osc", "filter", "filter-env", "amp", "drive", "output"]) expect(out).toContain(`data-ctl="panel.bass.plate.${id}"`);
    expect(tagOf(out, "panel.bass.cutoff")).toMatch(/aria-valuetext="\d+(\.\d+)? (k)?Hz"/);
    expect(out).toContain("cs-cap-yellow");
  });
  it("draws the envelope in tempo sync (the template's bass): A and H in ms, D and R as shares, the step labelled", () => {
    const out = m();
    expect(out).toContain('data-ctl="panel.bass.envelope"');
    expect(tagOf(out, "panel.bass.sync")).toContain('aria-pressed="true"');
    expect(out).toMatch(/data-ctl="panel.bass.env.step">1\/16 · 103 ms @ 145</);
    for (const p of ["attack", "hold", "sync_decay", "sync_release"]) expect(tagOf(out, `panel.bass.${p}`)).toContain('role="slider"');
    expect(out).not.toContain('data-ctl="panel.bass.decay"');
    expect(tagOf(out, "panel.bass.attack")).toMatch(/aria-valuetext="[\d.]+ ms"/);
    expect(tagOf(out, "panel.bass.hold")).toContain('aria-valuetext="25 ms"');
    expect(tagOf(out, "panel.bass.sync_decay")).toContain('aria-valuetext="50 %');
    expect(tagOf(out, "panel.bass.sync_release")).toContain(`aria-valuetext="${Math.round(PSY_BASS_PARAMS.sync_release * 100)} %"`);
    for (const p of ["attack", "hold", "sync_decay", "sustain", "sync_release"]) expect(tagOf(out, `panel.bass.${p}.value`)).toContain("<button");
    expect(out).toMatch(/data-ctl="panel.bass.sync_decay.value"[^>]*>[^<]*D 50 %/);
    expect(out).toMatch(new RegExp(`data-ctl="panel.bass.sync_release.value"[^>]*>[^<]*R ${Math.round(PSY_BASS_PARAMS.sync_release * 100)} %`));
    expect(tagOf(out, "panel.bass.sustain.value")).toContain("Tap to type a value");
  });
  it("the filter envelope follows the amp envelope in the template: one line, no A, H or D knobs, but the Link key and Amount", () => {
    const out = m();
    expect(tagOf(out, "panel.bass.env_link")).toContain('aria-pressed="true"');
    expect(out).toContain("follows the amp envelope");
    expect(out).toContain('data-ctl="panel.bass.env_amount"');
    for (const p of ["fenv_attack", "fenv_hold", "filter_decay"]) expect(out).not.toContain(`data-ctl="panel.bass.${p}"`);
  });
  it("has no More plate, and the Osc plate is full width with its name tape whole", () => {
    const out = m();
    expect(out).not.toContain("plate.more");
    expect(out).toMatch(/panel\.bass\.plate\.osc"[^>]*>|cs-pl cs-pl--wide[^>]*panel\.bass\.plate\.osc/);
    expect(out).not.toContain("cs-pl__hint");
  });
  it("gives every control one unique id", () => {
    const ids = ctls(m());
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the panel before its parameters arrive", () => {
  it("says so, and names the failure when the descriptor could not be read", () => {
    const wait = html(<InstrumentPanelView channelId="kick" index={0} onBack={() => undefined} facts={undefined} failed={undefined} />);
    expect(tagOf(wait, "panel.status")).toContain('role="status"');
    const bad = html(<InstrumentPanelView channelId="kick" index={0} onBack={() => undefined} facts={undefined} failed="HTTP 404" />);
    expect(tagOf(bad, "panel.status")).toContain('role="alert"');
    expect(bad).toContain("HTTP 404");
  });
});

describe("the budget line", () => {
  it("says honestly when no descriptor has loaded: an em dash, never an invented number", () => {
    const out = html(<BudgetLine />);
    expect(out).toContain('data-ctl="rack.budget"');
    expect(out).toContain("cost not measured");
    expect(tagOf(out, "rack.budget.total")).toContain("rack.budget.total");
    expect(out).toMatch(/data-ctl="rack.budget.total">—</);
  });
});
