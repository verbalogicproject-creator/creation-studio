// Markup checks for the four primitives, rendered on the server side of react-dom (no browser, no
// DOM library): roles, ARIA values, data-ctl ids and every state the spec lists. What a finger does
// is tested in logic.test.ts.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Fader } from "./Fader.tsx";
import { Key } from "./Key.tsx";
import { Knob } from "./Knob.tsx";
import type { ParamSpec } from "./logic.ts";
import { Tape } from "./Tape.tsx";

const CUTOFF: ParamSpec = { min: 40, max: 8000, unit: "Hz", default: 300 };
const DB: ParamSpec = { min: -96, max: 6, unit: "dB", default: 0, step: 0.5, fineStep: 0.1, pageStep: 3 };

const html = (node: React.ReactElement) => renderToStaticMarkup(node);
/** The attribute values of the first element with data-ctl="ctl". */
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}" in ${markup}`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}

describe("Key", () => {
  it("renders every state: default, on with a lamp, disabled, danger, amber", () => {
    const plain = html(<Key ctl="k.plain" label="Go" />);
    expect(tagOf(plain, "k.plain")).toContain("cs-key--default");
    expect(plain).not.toContain("cs-key__lamp");
    expect(tagOf(plain, "k.plain")).not.toContain("aria-pressed");

    const off = html(<Key ctl="k.toggle" toggle on={false} label="Loop" />);
    expect(tagOf(off, "k.toggle")).toContain('aria-pressed="false"');
    expect(off).toContain("cs-key__lamp");
    expect(tagOf(off, "k.toggle")).not.toContain("is-on");

    const on = html(<Key ctl="k.toggle" toggle on label="Loop" />);
    expect(tagOf(on, "k.toggle")).toContain('aria-pressed="true"');
    expect(tagOf(on, "k.toggle")).toContain("is-on");

    const disabled = html(<Key ctl="k.off" disabled title="Arrives later" label="Rec" />);
    expect(tagOf(disabled, "k.off")).toContain("disabled");
    expect(tagOf(disabled, "k.off")).toContain('title="Arrives later"');

    expect(tagOf(html(<Key ctl="k.panic" variant="danger" label="Panic" />), "k.panic")).toContain("cs-key--danger");
    expect(tagOf(html(<Key ctl="k.lost" variant="amber" label="Lost" />), "k.lost")).toContain("cs-key--amber");
    expect(tagOf(html(<Key ctl="k.rec" toggle lamp="tally" on label="Rec" />), "k.rec")).toContain("cs-key--rec");
    expect(tagOf(html(<Key ctl="k.m" toggle tone="yellow" on square label="M" />), "k.m")).toContain('data-tone="yellow"');
  });

  it("an icon key needs its aria-label", () => {
    expect(tagOf(html(<Key ctl="k.icon" square ariaLabel="Undo" icon={<svg />} />), "k.icon")).toContain('aria-label="Undo"');
  });
});

describe("Tape", () => {
  it("has three sizes and a button form", () => {
    expect(html(<Tape size="s">a</Tape>)).toContain("cs-tape--s");
    expect(html(<Tape size="m">a</Tape>)).toContain("cs-tape--m");
    expect(html(<Tape size="l">a</Tape>)).toContain("cs-tape--l");
    const button = html(<Tape ctl="t.value" onClick={() => undefined} ariaLabel="Cutoff 1.20 kHz">1.20 kHz</Tape>);
    expect(button.startsWith("<button")).toBe(true);
    expect(tagOf(button, "t.value")).toContain("data-tape");
    expect(html(<Tape>plain</Tape>).startsWith("<span")).toBe(true);
  });
});

describe("Knob", () => {
  it("is a slider with range, value and the tape's text", () => {
    const m = html(<Knob ctl="channel.bass.cutoff" label="Cutoff" value={1200} spec={CUTOFF} />);
    const slider = tagOf(m, "channel.bass.cutoff");
    expect(slider).toContain('role="slider"');
    expect(slider).toContain('aria-valuemin="40"');
    expect(slider).toContain('aria-valuemax="8000"');
    expect(slider).toContain('aria-valuenow="1200"');
    expect(slider).toContain('aria-valuetext="1.20 kHz"');
    expect(slider).toContain('aria-label="Cutoff"');
    expect(slider).toContain('tabindex="0"');
    // The value tape is a button with its own id and a text alternative.
    const tape = tagOf(m, "channel.bass.cutoff.value");
    expect(tape).toContain("<button");
    expect(tape).toContain("Tap to type a value");
    expect(m).toContain("1.20 kHz");
  });

  it("draws the modulation ring and the automation dot from props", () => {
    const plain = html(<Knob ctl="k" label="Cutoff" value={300} spec={CUTOFF} />);
    expect(plain).not.toContain("cs-knob__mod");
    expect(plain).not.toContain("cs-auto-dot");
    const modulated = html(<Knob ctl="k" label="Cutoff" value={300} spec={CUTOFF} modulation={{ min: 500, max: 3000, live: 1800 }} />);
    expect(modulated).toContain("cs-knob__mod");
    expect(modulated).toContain("cs-knob__mod-dot");
    const automated = html(<Knob ctl="k" label="Cutoff" value={300} spec={CUTOFF} automated />);
    expect(automated).toContain("cs-auto-dot");
    expect(automated).toContain("A 300 Hz");
  });

  it("is disabled: dimmed, not focusable, the value is an em dash", () => {
    const m = html(<Knob ctl="k" label="Cutoff" value={300} spec={CUTOFF} disabled />);
    expect(m).toContain("is-disabled");
    expect(tagOf(m, "k")).toContain('aria-disabled="true"');
    expect(tagOf(m, "k")).toContain('tabindex="-1"');
    expect(tagOf(m, "k")).not.toContain("aria-valuenow");
    expect(m).toContain("—");
    expect(tagOf(m, "k.value")).toContain("disabled");
  });

  it("has the three sizes", () => {
    for (const [size, px] of [["sm", 44], ["md", 60], ["lg", 76]] as const) {
      const m = html(<Knob ctl="k" label="x" value={300} spec={CUTOFF} size={size} />);
      expect(m).toContain(`cs-knob--${size}`);
      expect(m).toContain(`width="${px}"`);
    }
  });

  it("puts the pointer where the value is: a log knob at the geometric middle points straight up", () => {
    const m = html(<Knob ctl="k" label="x" value={Math.sqrt(40 * 8000)} spec={CUTOFF} />);
    expect(m).toMatch(/rotate\(-?0(\.0+)? 32 32\)|rotate\(-?[0-9.e-]+ 32 32\)/);
    const at = m.indexOf("rotate(");
    expect(Math.abs(Number(m.slice(at + 7, m.indexOf(" ", at))))).toBeLessThan(0.5);
  });
});

describe("Fader", () => {
  it("vertical: a slider with dB text, a scale, a value tape, a stereo meter and a clip lamp", () => {
    const m = html(<Fader ctl="channel.bass.volume" label="Volume Bass" cap="yellow" value={-3} spec={DB} meter={() => [0.5, 0.4]} />);
    const slider = tagOf(m, "channel.bass.volume");
    expect(slider).toContain('role="slider"');
    expect(slider).toContain('aria-orientation="vertical"');
    expect(slider).toContain('aria-valuetext="−3.0 dB"');
    expect(slider).toContain('aria-valuemin="-96"');
    expect(slider).toContain('aria-valuemax="6"');
    expect(m).toContain("cs-fdr__scale");
    expect(m).toContain("+6");
    expect(m).toContain("−24");
    expect(m).toContain("cs-meter__bar");
    expect((m.match(/cs-meter__bar/g) ?? []).length).toBe(2);
    expect(tagOf(m, "channel.bass.volume.clip")).toContain("No clipping");
    expect(m).toContain(">OK<");
    expect(tagOf(m, "channel.bass.volume.value")).toContain("<button");
    expect(m).toContain("--cs-cap-yellow");
  });

  it("without a meter there is no meter and no clip lamp", () => {
    const m = html(<Fader ctl="f" label="Volume" cap="red" value={0} spec={DB} />);
    expect(m).not.toContain("cs-meter");
    expect(m).not.toContain("cs-fdr__clip");
    expect(m).not.toContain("cs-fdr__cliprow");
    expect(m).toContain("0.0 dB");
  });

  it("minus infinity, plus gain and the disabled state read as text", () => {
    expect(html(<Fader ctl="f" label="Volume" cap="red" value={-96} spec={DB} />)).toContain("−∞ dB");
    expect(html(<Fader ctl="f" label="Volume" cap="red" value={2.5} spec={DB} />)).toContain("+2.5 dB");
    const off = html(<Fader ctl="f" label="Volume" cap="red" value={0} spec={DB} disabled />);
    expect(off).toContain("is-disabled");
    expect(tagOf(off, "f")).toContain('aria-disabled="true"');
    expect(off).toContain("—");
  });

  it("horizontal: the Rack's mini fader with the dB value as a button", () => {
    const m = html(<Fader ctl="channel.kick.volume" label="Volume Kick" cap="red" orientation="horizontal" value={-1.5} spec={DB} />);
    expect(tagOf(m, "channel.kick.volume")).toContain('aria-orientation="horizontal"');
    expect(tagOf(m, "channel.kick.volume")).toContain('aria-valuetext="−1.5 dB"');
    const db = tagOf(m, "channel.kick.volume.value");
    expect(db).toContain("<button");
    expect(db).toContain("Tap to type a value");
    expect(m).toContain("cs-fdr__hcap");
    expect(m).toContain("−1.5 dB");
  });

  it("puts the cap at unity 80 % of the way up", () => {
    const m = html(<Fader ctl="f" label="Volume" cap="white" value={0} spec={DB} />);
    expect(m).toContain("calc(0.8 * (100% - 26px))");
  });
});
