import { parameterAttributes, sagIds } from "./sag.ts";
import { stateProps, type ForcedState } from "./state.ts";

/** One key of the Pro EQ band strip: the band number, a small shape icon, the frequency, the channel and an on lamp (a latch). */
export function BandKey({ address, band, shape, frequency, channel, on, selected, onSelect, onToggle, state, disabled = false }: {
  address?: string; band: number; shape: string; frequency: string; channel: string; on: boolean; selected: boolean;
  onSelect: () => void; onToggle: (on: boolean) => void; state?: ForcedState; disabled?: boolean;
}) {
  const sp = stateProps("pf-bandkey", state, disabled, false);
  return (
    <div {...sp} data-selected={selected ? "true" : "false"}>
      <button data-sag-id={address ? sagIds.face("band", address, band) : undefined} type="button" className="pf-bandkey-main" aria-pressed={selected} aria-label={`Band ${band}, ${shape}, ${frequency}, ${channel}`} onClick={disabled ? undefined : onSelect}>
        <span className="pf-bandkey-top"><b>{band}</b><span className="pf-bandkey-icon" data-shape={shape} aria-hidden="true" /></span>
        <span className="pf-value">{frequency}</span>
        <span className="pf-legend">{channel}</span>
      </button>
      <button {...(address ? parameterAttributes(address, `b${band}_on`) : {})} type="button" role="switch" className={`pf-bandkey-lamp${on ? " is-on" : ""}`} aria-checked={on} aria-label={`Band ${band} on`} onClick={disabled ? undefined : () => onToggle(!on)} />
    </div>
  );
}
