// The hits a chopped file made, inside the sample picker. Rows are grouped by type (the guess keeps its "?" until the user chooses a type), each with a
// play key, a waveform, a length, the type as an editable menu, and a key that puts that hit on the pad the sheet was opened for. A preview says what
// "Fill the kit" will put where BEFORE the press; the press is one command. HitsPanel is a plain function of its props, so it renders in a test.
import { Key } from "../controls/Key.tsx";
import { IconPause, IconPlay } from "../controls/icons.tsx";
import { Stepper } from "../controls/Stepper.tsx";
import { groupHits, HIT_TYPE_NAMES, HIT_TYPES, typeLabel, type FillItem, type HitRow, type HitType } from "../chopkit.ts";
import { lengthText } from "../picker.ts";
import { MiniWave } from "./SamplePicker.tsx";

/** The chop settings the steppers walk through (the silence threshold and the shortest gap that separates two hits). */
export const THRESHOLDS_DB = [-30, -35, -40, -45, -50, -55, -60] as const;
export const GAPS_MS = [30, 50, 80, 120, 200, 400] as const;
export type ChopSettings = { thresholdDb: number; minGapMs: number };
export const DEFAULT_CHOP: ChopSettings = { thresholdDb: -40, minGapMs: 80 };

export type HitsPanelProps = {
  pad: number;
  /** The chopped file's name. */
  source: string;
  rows: HitRow[];
  /** The hits were already there (the file had been chopped with these settings before). */
  reused: boolean;
  peaks: Record<string, number[] | undefined>;
  playing: string | undefined;
  onPlay: (row: HitRow) => void;
  onType: (row: HitRow, type: HitType) => void;
  onUse: (row: HitRow) => void;
  plan: FillItem[];
  onFill: () => void;
  onBack: () => void;
  busy: boolean;
  error?: string;
  settings: ChopSettings;
  onSettings: (s: ChopSettings) => void;
  onRechop: () => void;
  rechopping: boolean;
};

const stepIndex = (list: readonly number[], v: number) => Math.max(0, list.indexOf(v));

function HitItem({ row, pad, peaks, playing, onPlay, onType, onUse, busy }: { row: HitRow; pad: number; peaks: number[] | undefined; playing: boolean; onPlay: () => void; onType: (t: HitType) => void; onUse: () => void; busy: boolean }) {
  const n = row.index + 1;
  return (
    <li className="cs-srow cs-hit" data-ctl={`picker.hit.${n}`} data-type={row.type}>
      <Key ctl={`picker.hit.play.${n}`} square variant="ghost" icon={playing ? <IconPause /> : <IconPlay />} ariaLabel={`${playing ? "Stop" : "Play"} hit ${n}, ${typeLabel(row)}`} onClick={onPlay} />
      <div className="cs-srow__pick">
        <span className="cs-srow__name" data-ctl={`picker.hit.name.${n}`}>
          Hit {n} · {typeLabel(row)}
        </span>
        <span className="cs-srow__meta">{lengthText(row.seconds)}{row.corrected ? " · your choice" : ` · guess, ${Math.round(row.confidence * 100)}% sure`}</span>
        <MiniWave peaks={peaks} ctl={`picker.hit.wave.${n}`} />
      </div>
      <select className="cs-hit__type" data-ctl={`picker.hit.type.${n}`} aria-label={`Type of hit ${n}`} value={row.type} onChange={(e) => onType(e.target.value as HitType)}>
        {HIT_TYPES.map((t) => (
          <option key={t} value={t}>
            {HIT_TYPE_NAMES[t]}
            {t === row.type && !row.corrected ? "? (guess)" : ""}
          </option>
        ))}
      </select>
      <Key ctl={`picker.hit.use.${n}`} variant="ghost" label={row.type === "kick" ? `Use this kick on pad ${pad}` : `Use on pad ${pad}`} disabled={busy} ariaLabel={`Put hit ${n} on pad ${pad}`} onClick={onUse} />
    </li>
  );
}

export function HitsPanel(p: HitsPanelProps) {
  const groups = groupHits(p.rows);
  const filled = p.plan.filter((i) => i.hit !== undefined).length;
  return (
    <div className="cs-picker cs-hits" data-ctl="picker.hits">
      <div className="cs-magic__head">
        <Key ctl="picker.hits.back" variant="ghost" label="Back" ariaLabel="Back to the list of sounds" onClick={p.onBack} />
        <span className="cs-entry__sub" data-ctl="picker.hits.title">
          {p.rows.length} hits in {p.source}
        </span>
      </div>
      {p.reused && (
        <p className="cs-fx__none" data-ctl="picker.hits.reused">
          This file was chopped before with these settings: here are the hits it already has.
        </p>
      )}
      {p.error !== undefined && (
        <div className="cs-banner cs-banner--error" role="alert" data-ctl="picker.hits.error">
          {p.error}
        </div>
      )}

      <section className="cs-hits__fill" aria-label="Fill the kit" data-ctl="picker.fill">
        <h3 className="cs-hits__head">Fill the kit</h3>
        <ul className="cs-hits__plan" data-ctl="picker.fill.plan">
          {p.plan.map((i) => (
            <li key={i.pad} data-ctl={`picker.fill.item.${i.pad}`} className={i.hit === undefined ? "is-none" : undefined}>
              <b>Pad {i.pad}</b> {i.slot}:{" "}
              {i.hit === undefined ? `no ${i.slot.toLowerCase()} found, the pad stays as it is` : `hit ${i.hit.index + 1} (${typeLabel(i.hit)})`}
            </li>
          ))}
        </ul>
        <p className="cs-fx__none">The two hats go in choke group 1. Kicks are not placed: the kick has its own synth track.</p>
        <Key ctl="picker.fill.go" label={p.busy ? "Working…" : `Fill the kit (${filled} ${filled === 1 ? "pad" : "pads"})`} disabled={filled === 0 || p.busy} onClick={p.onFill} />
      </section>

      {groups.map((g) => (
        <section key={g.type} aria-label={`${HIT_TYPE_NAMES[g.type]} hits`} data-ctl={`picker.hits.group.${g.type}`}>
          <h3 className="cs-hits__head">
            {HIT_TYPE_NAMES[g.type]}
            {g.rows.some((r) => !r.corrected) ? "?" : ""} ({g.rows.length})
          </h3>
          <ul className="cs-srows" aria-label={`${HIT_TYPE_NAMES[g.type]} hits`}>
            {g.rows.map((r) => (
              <HitItem key={r.id} row={r} pad={p.pad} peaks={p.peaks[r.id]} playing={p.playing === r.id} busy={p.busy} onPlay={() => p.onPlay(r)} onType={(t) => p.onType(r, t)} onUse={() => p.onUse(r)} />
            ))}
          </ul>
        </section>
      ))}

      <details className="cs-hits__again" data-ctl="picker.hits.settings">
        <summary>Too few or too many hits?</summary>
        <p className="cs-fx__none">A quieter threshold keeps soft tails and quiet hits; a shorter gap splits hits that follow each other closely. The hits you have stay in your library.</p>
        <div className="cs-picker__tools">
          <Stepper ctl="picker.chop.threshold" label="Silence is below" names={THRESHOLDS_DB.map((d) => `${d.toString().replace("-", "−")} dB`)} value={stepIndex(THRESHOLDS_DB, p.settings.thresholdDb)} onChange={(i) => p.onSettings({ ...p.settings, thresholdDb: THRESHOLDS_DB[i] ?? -40 })} />
          <Stepper ctl="picker.chop.gap" label="A gap is at least" names={GAPS_MS.map((g) => `${g} ms`)} value={stepIndex(GAPS_MS, p.settings.minGapMs)} onChange={(i) => p.onSettings({ ...p.settings, minGapMs: GAPS_MS[i] ?? 80 })} />
        </div>
        <Key ctl="picker.chop.again" label={p.rechopping ? "Chopping…" : "Chop again with these"} disabled={p.rechopping} onClick={p.onRechop} />
      </details>
    </div>
  );
}
