import { stateProps, type ForcedState } from "./state.ts";

/** A thin level meter: the level in the dim legend colour, the peak hold in amber. Levels are 0..1. */
export function Meter({ label, level, peak, state, unit = "dB", valueText }: { label: string; level: number; peak?: number; state?: ForcedState; unit?: string; valueText?: string }) {
  const lv = Math.min(1, Math.max(0, level));
  const pk = peak === undefined ? undefined : Math.min(1, Math.max(0, peak));
  const sp = stateProps("pf-meter", state, false, false);
  return (
    <div {...sp} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={1} aria-valuenow={lv} aria-valuetext={valueText ?? `${Math.round(lv * 100)} percent ${unit === "dB" ? "of full scale" : ""}`.trim()}>
      <div className="pf-meter-track">
        <i className="pf-meter-level" style={{ height: `${lv * 100}%` }} />
        {pk !== undefined && <i className="pf-meter-peak" style={{ bottom: `${pk * 100}%` }} />}
      </div>
      <span className="pf-legend">{label}</span>
    </div>
  );
}
