// The Polish face (2026-10-13, `docs/synth/research/soundgoodizer-research-2026-10-13.md` 5): one big Amount knob, four
// character keys, an output section (auto gain, ceiling, a true-peak lamp, the reduction meter), a compact three-column band
// view with live gain reduction, and an Advanced tab with every other parameter. Real controls only: the band view and the
// lamp are drawn only when the module has the hidden meters that feed them, and nothing is drawn for a feature the DSP lacks.
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { ParamBridge } from "../bridge.ts";
import type { FaceProps } from "../faces.tsx";
import { Knob } from "../kit/Knob.tsx";
import { Latch } from "../kit/Latch.tsx";
import { Meter } from "../kit/Meter.tsx";
import { PresetStrip } from "../kit/PresetStrip.tsx";
import { Segments } from "../kit/Segments.tsx";
import { Tabs, type TabPanel } from "../kit/Tabs.tsx";
import { formatValue } from "../kit/values.ts";
import { POLISH_LAYOUT } from "../layouts/polish.ts";
import type { Item, PlateDef } from "../layouts/types.ts";
import { TINTS } from "../manifest.ts";
import { fmtGr, grFill, GR_ZERO } from "../promb/model.ts";
import { amountText, BAND_NAMES, characterNote, clamp, has, MAIN_PARAMS, meterReductionDb, reductionLevel } from "./model.ts";

const itemOf = (param: string): Item | undefined => POLISH_LAYOUT.plates.flatMap((p) => p.items ?? []).find((i) => i.param === param);
const plateOf = (id: string): PlateDef => POLISH_LAYOUT.plates.find((p) => p.id === id)!;

/** Set values (a gesture's value while one is open) and what the engine applies now (meters and cables). */
function useValues(bridge: ParamBridge) {
  const names = useMemo(() => bridge.spec.params.map((p) => p.name), [bridge]);
  const read = () => {
    const base: Record<string, number> = {}, live: Record<string, number> = {};
    for (const n of names) { const v = bridge.get(n); base[n] = v.gesture ?? v.base; live[n] = v.applied ?? v.gesture ?? v.base; }
    // A meter is drawn when the module has it; it reads zero until the engine applies a value.
    return { base, live, reductionOn: names.includes("reduction"), bandsOn: BAND_NAMES.every((b) => names.includes(b.meter)), lampOn: names.includes("tp_over") };
  };
  const [state, setState] = useState(read);
  useEffect(() => { setState(read()); return bridge.subscribe(() => setState(read())); }, [bridge]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

/** One control for a layout item: a switch is a latch, a stepped item with words is segments, the rest is a knob. */
function control(bridge: ParamBridge, item: Item, size: "L" | "S" = "S"): ReactNode {
  const spec = bridge.spec.params.find((p) => p.name === item.param);
  if (!spec || !spec.caps.editable) return null;
  if (item.control === "switch" || (item.control === undefined && spec.min === 0 && spec.max === 1 && spec.step === 1)) return <Latch key={item.param} bridge={bridge} param={item.param} label={item.label} />;
  if (item.control === "steps" && item.choices?.length) return <Segments key={item.param} bridge={bridge} param={item.param} label={item.label} options={item.choices} />;
  return <Knob key={item.param} bridge={bridge} param={item.param} label={item.label} size={size} item={item} />;
}

/** A band's live gain column: a cut fills down from the zero line, a boost fills up. */
function GainColumn({ band, grDb }: { band: string; grDb: number }) {
  const f = grFill(grDb);
  return (
    <div className="pf-pol-gr" role="meter" aria-label={`${band} band gain change`} aria-valuemin={-24} aria-valuemax={18} aria-valuenow={clamp(-grDb, -24, 18)} aria-valuetext={fmtGr(grDb)}>
      <div className="pf-pol-gr-track">
        <i className={`pf-pol-gr-fill${grDb < -0.05 ? " is-boost" : ""}`} style={{ top: `${f.top * 100}%`, height: `${f.height * 100}%` }} />
        <i className="pf-pol-gr-zero" style={{ top: `${GR_ZERO * 100}%` }} />
      </div>
      <span className="pf-legend">{fmtGr(grDb)}</span>
    </div>
  );
}

export function PolishFace({ bridge, host, history }: FaceProps) {
  const { base, live, reductionOn, bandsOn, lampOn } = useValues(bridge);
  const names = bridge.spec.params.map((p) => p.name);
  const [tab, setTab] = useState<string | undefined>(undefined);
  const tint = TINTS.polish;
  const reduction = reductionOn ? meterReductionDb(live.reduction ?? 0) : 0;
  const over = lampOn && (live.tp_over ?? 0) >= 0.5;
  const gr = BAND_NAMES.map((b) => (bandsOn ? live[b.meter] ?? 0 : 0));
  const x1 = live.xover1 ?? base.xover1, x2 = live.xover2 ?? base.xover2;
  const fmtHz = (f: number) => formatValue(f, { unit: "Hz" });
  const bandHint = (i: number) => x1 === undefined || x2 === undefined ? "" : i === 0 ? `under ${fmtHz(x1)}` : i === 1 ? `${fmtHz(x1)} to ${fmtHz(x2)}` : `over ${fmtHz(x2)}`;

  // Everything the layout places beyond the main tab, then any writable parameter the layout does not know yet, so none is ever unreachable.
  const advancedPlates = ["input", "bands", "band1", "band2", "band3", "stereo", "glue", "quality"].map(plateOf);
  const placed = new Set<string>([...MAIN_PARAMS, ...POLISH_LAYOUT.plates.flatMap((p) => (p.items ?? []).map((i) => i.param))]);
  const strays = bridge.spec.params.filter((p) => p.caps.editable && !placed.has(p.name));
  const present = (p: PlateDef) => (p.items ?? []).filter((i) => names.includes(i.param));
  const advancedParams = [...advancedPlates.flatMap((p) => present(p).map((i) => i.param)), ...strays.map((p) => p.name)];

  const main = (
    <div className="pf-pol-main" data-view="main">
      <section className="pf-plate pf-pol-hero" aria-label="Amount" data-plate="amount">
        {control(bridge, itemOf("amount")!, "L")}
        <span className="pf-legend pf-pol-amount-note">{amountText(live.amount ?? base.amount ?? 0)}{(live.amount ?? base.amount ?? 0) <= 0 ? ", a clean bypass" : ""}</span>
      </section>
      <section className="pf-plate pf-pol-character" aria-label="Character" data-plate="character">
        {control(bridge, itemOf("character")!)}
        <span className="pf-legend pf-pol-character-note">{characterNote(base.character ?? 0)}</span>
      </section>
      <section className="pf-plate pf-pol-output" aria-label="Output" data-plate="output">
        {names.includes("auto_gain") && <div className="pf-pol-auto">{control(bridge, itemOf("auto_gain")!)}<span className="pf-legend">Matches the loudness of the input, so comparing is fair</span></div>}
        {control(bridge, itemOf("ceiling")!)}
        {names.includes("tp_over") && <div className="pf-pol-lamp" data-tp-lamp={over ? "over" : "clear"} role="img" aria-label={over ? "True peak at the ceiling" : "True peak clear"}><i aria-hidden="true" />True peak</div>}
        {reductionOn && <div className="pf-pol-reduction"><Meter label="Reduction" level={reductionLevel(reduction)} valueText={`${reduction.toFixed(1)} dB reduction`} /></div>}
      </section>
      {bandsOn && (
        <section className="pf-plate pf-pol-bands" aria-label="Band reduction" data-plate="bandview">
          {BAND_NAMES.map((b, i) => (
            <div key={b.n} className="pf-pol-band" data-band={b.n} style={{ "--pf-band": b.color } as CSSProperties}>
              <span className="pf-pol-band-name">{b.name}</span>
              <GainColumn band={b.name} grDb={gr[i]!} />
              <span className="pf-legend">{bandHint(i)}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );

  const advanced = (
    <div className="pf-pol-advanced" data-view="advanced">
      {advancedPlates.map((p) => {
        const items = present(p);
        if (!items.length) return null;
        return <section key={p.id} className="pf-plate" aria-label={p.title} data-plate={p.id}>
          {p.hint && <span className="pf-plate-hint">{p.hint}</span>}
          {items.map((i) => control(bridge, i))}
        </section>;
      })}
      {strays.length > 0 && <section className="pf-plate" aria-label="Other" data-plate="other">
        {strays.map((s) => control(bridge, { param: s.name, label: (s.label ?? s.name).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) }))}
      </section>}
    </div>
  );

  const panels: TabPanel[] = [
    { id: "main", label: "Main", params: MAIN_PARAMS.filter((p) => names.includes(p)), content: main },
    { id: "advanced", label: "Advanced", params: advancedParams, content: advanced },
  ];
  return (
    <div className="pf pf-polish" data-face="polish" data-host={host} style={{ "--pf-tint": tint } as CSSProperties}>
      <div className="pf-face-head">
        <span className="pf-wordmark">Polish</span>
        <PresetStrip bridge={bridge} {...(history ?? {})} />
      </div>
      <Tabs bridge={bridge} face="polish" panels={panels} height={330} value={tab} onChange={setTab} />
    </div>
  );
}
